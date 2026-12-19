import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { promises as fs, createReadStream } from 'node:fs';
import os from 'node:os';
import { createServer } from 'node:http';
import path from 'node:path';
import express from 'express';
import { DubProjectRepository } from '../server/repositories/dub-sub/DubProjectRepository.js';
import { DubProjectService } from '../server/domain/dub-sub/DubProjectService.js';
import { registerDubSubRoutes } from '../server/app/routes/dubSubRoutes.js';
import { DubLanguageService } from '../server/domain/dub-sub/DubLanguageService.js';
import { boundedCopy, prepareMedia } from '../server/domain/dub-sub/DubMediaService.js';
import { measureSpeech, levelSpeech, shouldLevel } from '../server/domain/voice-studio/speechLoudness.js';
import { renderExport, renderPreview } from '../server/domain/dub-sub/DubExportService.js';
import { tracksFor } from '../server/domain/dub-sub/projectFields.js';
import { VoiceStudioApplicationService } from '../server/domain/voice-studio/VoiceStudioApplicationService.js';
import { VoiceStudioRepository } from '../server/repositories/voice-studio/VoiceStudioRepository.js';

test('series ordering, scoped voice defaults and timeline usage are independent of editing', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'dub-series-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const repo = new DubProjectRepository(root);
  const actor = {userId:'a'}, other={userId:'b'};
  const voices = new VoiceStudioRepository({files:{customVoices:path.join(root,'voices.json'),takes:path.join(root,'takes.json')}});
  const service = new DubProjectService({repo,voiceStudio:new VoiceStudioApplicationService({repository:voices})});
  await voices.insert('customVoices','a',{id:'v',savedAt:'today',language:'th'});
  await voices.insert('takes','a',{id:'used',inputSnapshot:{voiceId:'v'}});
  const cue={speaker:'s',takes:{th:{id:'used'}},voiceBindings:{th:{voiceId:'other'}}};
  const p=await repo.create(actor,{name:'A',cues:[cue,cue],speakerProfiles:{s:{name:'N'}}});
  const b=await repo.create(actor,{name:'B'});
  const c=await repo.create(actor,{name:'C'});
  const state={version:0,groups:[{name:'series',voices:['v'],cast:[{name:'N',defaults:[{id:'v',language:'th'}]}],
    projects:[b,p].map(({id},i)=>({id,episode:i+1,links:[]}))}]};
  await assert.rejects(service.series(other,state));
  const saved=await service.series(actor,state);
  await assert.rejects(service.series(actor,state),{code:'dub_revision_conflict'});
  saved.groups[0].cast[0].defaults[0].language='zh';
  await assert.rejects(service.series(actor,saved),{code:'dub_invalid_input'});
  assert.equal((await repo.list(actor,{series:'series',limit:1})).nextCursor,b.id);
  assert.equal((await repo.list(actor,{series:'series',cursor:b.id})).items[0].id,p.id);
  assert.equal((await repo.list(actor,{series:'-'})).items[0].id,c.id);
  assert.deepEqual(await service.voiceHistory(other),[]);
  assert.deepEqual(await service.voiceHistory(actor),[{project:p.id,title:'A',speaker:'s',name:'N',language:'th',voice:'v',count:2}]);
  await repo.mutate(actor,p.id,1,project=>{project.cues=[];});
  assert.deepEqual(await service.voiceHistory(actor),[]);
});

test('oversized media uploads return 413 for declared and streamed sizes', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dub-limit-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const server = createServer(async (req, res) => {
    try {
      await boundedCopy(req, path.join(dir, 'media'), 4);
      res.end('ok');
    } catch (error) {
      res.writeHead(error.statusCode || 500).end(error.code);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  for (const body of ['abcde', (async function* () { yield 'abc'; yield 'de'; })()]) {
    const response = await fetch(url, { method: 'PUT', body, duplex: 'half' });
    assert.equal(response.status, 413);
    assert.equal(await response.text(), 'dub_file_too_large');
  }
});

async function compareFrame(t,root,video,png) {
  const frame=path.join(root,'check.png');
  await fs.writeFile(frame,png);
  const {stdout}=await promisify(execFile)('ffmpeg',['-nostdin','-v','error','-ss','0.5','-i',video,'-i',frame,
    '-filter_complex','[0:v]format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]ssim=stats_file=-','-frames:v','1','-f','null','-']);
  const score=Number(stdout.match(/All:([\d.]+)/)?.[1]);
  assert.ok(score>=0.95,'Subtitle frame SSIM '+score);
  t.diagnostic('same-time preview vs encoded video SSIM '+score);
}

test('scene-only WAV exports the cached stem intact without cues or takes', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'dub-scene-only-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const stem = path.join(dir,'scene-bandit-v2.wav');
  const output = path.join(dir,'export.wav');
  await promisify(execFile)('ffmpeg',['-v','error','-f','lavfi','-i','sine=duration=0.2',stem]);
  await renderExport({project:{media:{hasAudio:true},cues:[]},format:'wav',sceneOnly:true,
    source:path.join(dir,'media'),dir,output,openTake:()=>assert.fail('unexpected take lookup')});
  assert.deepEqual(await fs.readFile(output),await fs.readFile(stem));
});

test('speech leveling preserves silence and duration, respects bypass, caps overlapping WAV peaks', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'dub-level-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const tone = path.join(dir,'tone.wav'), output = path.join(dir,'export.wav');
  await promisify(execFile)('ffmpeg',['-v','error','-f','lavfi','-i',
    'sine=frequency=440:sample_rate=24000:duration=0.6','-af','adelay=200,apad=pad_dur=0.2',tone]);
  const original=await fs.readFile(tone);
  const {start,end}=measureSpeech(original);
  assert.ok(start && end);
  for (const factor of [0.6,1,3,0.001,0]) {
    const input=Buffer.from(original);
    for(let i=start;i<end;i+=2) input.writeInt16LE(Math.round(input.readInt16LE(i)*factor),i);
    const saved=Buffer.from(input);
    const leveled=levelSpeech(input);
    assert.deepEqual(input,saved);
    assert.equal(leveled.length,input.length);
    assert.equal(levelSpeech(input,1,true),input);
    if(factor<0.01) {
      assert.equal(measureSpeech(input).review,true);
      assert.equal(leveled,input);
    } else {
      assert.ok(Math.abs(measureSpeech(leveled).lufs+20)<2);
      assert.ok(leveled.subarray(start,start+9600).every(x=>!x));
      assert.ok(Math.abs(measureSpeech(levelSpeech(input,0.5)).lufs+26)<0.1);
    }
  }
  assert.equal(shouldLevel(undefined,'tone'),false);
  assert.equal(shouldLevel({enabled:true,skipped:['tone']},'tone'),false);
  const cues=Array.from({length:5},()=>({startMs:0,endMs:1000,gain:4,takes:{th:{id:'tone'}}}));
  await renderExport({project:{durationMs:1000,cues,media:{hasAudio:false},loudness:{enabled:true,skipped:[]}},language:'th',
    format:'wav',sourceGain:0,dubGain:1,dir,output,
    openTake:async()=>({handle:await fs.open(tone),durationMs:1000,reauthorize:async()=>{}})});
  const {stdout}=await promisify(execFile)('ffmpeg',['-v','error','-i',output,'-af','pan=mono|c0=c0','-f','f32le','-'],{encoding:'buffer'});
  assert.equal(stdout.length,48000*4);
  let max=0;
  for(let i=0;i<stdout.length;i+=4) max=Math.max(max,Math.abs(stdout.readFloatLE(i)));
  assert.ok(max>0.85 && max<0.96,String(max));
  const source=path.join(dir,'source.mp4');
  await promisify(execFile)('ffmpeg',['-v','error','-f','lavfi','-i','color=s=160x120:d=1','-f','lavfi','-i','anullsrc=d=1','-c:v','libx264','-c:a','aac',source]);
  const video=path.join(dir,'dub.mp4');
  const videoDir=path.join(dir,'render');
  await fs.mkdir(videoDir);
  await renderExport({project:{durationMs:1000,cues:[{...cues[0],gain:1}],media:{hasAudio:true},loudness:{enabled:true,skipped:[]}},language:'th',
    format:'mp4',captionLanguages:[],includeDubbing:true,sourceGain:1,dubGain:1,source,dir:videoDir,output:video,
    openTake:async()=>({handle:await fs.open(tone),durationMs:1000,reauthorize:async()=>{}})});
  const decoded=path.join(dir,'decoded.wav');
  await promisify(execFile)('ffmpeg',['-v','error','-i',video,'-af','pan=mono|c0=c0','-ar','24000',decoded]);
  assert.ok(Math.abs(measureSpeech(await fs.readFile(decoded)).lufs-measureSpeech(levelSpeech(original)).lufs)<1);
});

test('WAV export keeps both audible takes where two mixer groups overlap', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'dub-overlap-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const tone = path.join(dir,'tone.wav'), output = path.join(dir,'export.wav');
  await promisify(execFile)('ffmpeg',['-v','error','-f','lavfi','-i',
    'sine=frequency=400:sample_rate=48000:duration=0.2',tone]);
  const cues = Array.from({length:17},(_,i)=>{
    const startMs = i < 15 ? i : (i-14)*100;
    return {startMs:startMs+10,offsetMs:-10,endMs:startMs+100,gain:i<15?0:1,takes:{th:{id:'tone'}}};
  });
  await renderExport({project:{durationMs:500,cues,media:{hasAudio:false}},language:'th',
    format:'wav',sourceGain:0,dubGain:1,dir,output,
    openTake:async()=>({handle:await fs.open(tone),durationMs:200,reauthorize:async()=>{}})});
  const {stdout} = await promisify(execFile)('ffmpeg',['-v','error','-i',output,'-ac','1','-f','f32le','-'],{encoding:'buffer'});
  const peak = ms => {
    let max=0;
    for(let i=ms*48;i<(ms+20)*48;i++) max=Math.max(max,Math.abs(stdout.readFloatLE(i*4)));
    return max;
  };
  assert.equal(stdout.length,500*48*4);
  assert.ok(peak(150)>0.05 && peak(350)>0.05);
  assert.ok(Math.abs(peak(250)/peak(150)-2)<0.01);
});

test('confirmed project deletion reauthorizes its owner and removes only private files and its take pins', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dub-delete-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const repo = new DubProjectRepository(path.join(root, 'projects'));
  const takes = new VoiceStudioRepository({files:{takes:path.join(root, 'takes.json')}});
  const voiceStudio = new VoiceStudioApplicationService({repository:takes});
  const service = new DubProjectService({repo, voiceStudio});
  const actor = {userId:'owner'}, other = {userId:'other'};
  const project = await service.create(actor, {name:'Feature'});
  const sibling = await service.create(actor, {name:'Trailer'});
  await repo.create(other, {...project, id:project.id});
  const privateDir = repo.directory(actor, project.id);
  const siblingDir = repo.directory(actor, sibling.id);
  const otherDir = repo.directory(other, project.id);
  for (const directory of [privateDir, siblingDir, otherDir]) {
    await fs.mkdir(path.join(directory, 'source'), {recursive:true});
    await fs.writeFile(path.join(directory, 'source', 'media'), 'media');
  }
  await fs.writeFile(path.join(privateDir, 'render.srt'), 'export');
  const sharedDir = path.join(root, 'originals');
  await fs.mkdir(sharedDir);
  await fs.writeFile(path.join(sharedDir, 'library-video'), 'library video');
  await fs.symlink(sharedDir, path.join(privateDir, 'link'), 'junction');
  await takes.insert('takes', actor.userId, {id:'take', dubProjectIds:[project.id, sibling.id]});
  await takes.insert('takes', other.userId, {id:'other-take', dubProjectIds:[project.id]});

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.actorContext = {userId:req.headers['x-owner'] || actor.userId};
    req.reauthorizeIdentity = async () => req.headers['x-revoked'] ? null : req.actorContext;
    next();
  });
  registerDubSubRoutes(app, {projects:service});
  const server = await new Promise(resolve => {const s = app.listen(0, '127.0.0.1', () => resolve(s));});
  t.after(() => {server.closeAllConnections(); return new Promise(resolve => server.close(resolve));});
  const url = 'http://127.0.0.1:' + server.address().port + '/api/dub-sub/projects/' + project.id;
  const remove = (body, headers = {}) => fetch(url, {method:'DELETE', headers:{'content-type':'application/json', ...headers}, body:JSON.stringify(body)});
  const confirmed = {confirmed:true, revision:project.revision};
  for (const [body, headers, status, code] of [
    [{revision:1}, {}, 400, 'dub_confirm_delete'],
    [{confirmed:true}, {}, 400, 'dub_invalid_input'],
    [{...confirmed, revision:2}, {}, 409, 'dub_revision_conflict'],
    [{...confirmed, userId:actor.userId}, {'x-owner':'foreign'}, 404, 'dub_project_missing'],
    [confirmed, {'x-revoked':'true'}, 401, 'auth_session_expired'],
  ]) {
    const response = await remove(body, headers);
    assert.equal(response.status, status);
    assert.equal((await response.json()).code, code);
  }
  assert.equal(await fs.readFile(path.join(privateDir, 'render.srt'), 'utf8'), 'export');
  const response = await remove(confirmed);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {id:project.id, deleted:true});
  assert.equal((await remove(confirmed)).status, 404);
  assert.equal((await fetch(url + '/media')).status, 404);
  await assert.rejects(fs.stat(privateDir), {code:'ENOENT'});
  assert.deepEqual((await service.list(actor, {archived:'true'})).items.map(p => p.id), [sibling.id]);
  assert.equal((await service.get(other, project.id)).id, project.id);
  for (const directory of [siblingDir, otherDir])
    assert.equal(await fs.readFile(path.join(directory, 'source', 'media'), 'utf8'), 'media');
  assert.equal(await fs.readFile(path.join(sharedDir, 'library-video'), 'utf8'), 'library video');
  assert.deepEqual((await takes.get('takes', 'take', actor.userId)).dubProjectIds, [sibling.id]);
  assert.deepEqual((await takes.get('takes', 'other-take', other.userId)).dubProjectIds, [project.id]);
});

test('deletion refuses active work and resumes confirmed cleanup after a restart', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dub-delete-retry-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const repo = new DubProjectRepository(root);
  const actor = {userId:'owner'};
  let release;
  const paused = new Promise(resolve => { release = resolve; });
  let reached;
  const processing = new Promise(resolve => { reached = resolve; });
  const service = new DubProjectService({repo, languageService:{
    scan:async () => { reached(); await paused; return []; },
  }, voiceStudio:{withDubTakePins:async (owner, id, pins, commit) => {
    await commit();
    throw Error('fixture pin write failed');
  }}});
  const created = await service.create(actor, {name:'Review'});
  const p = await repo.mutate(actor, created.id, created.revision, record => {
    record.media = {folder:'source'};
  });
  const body = {revision:p.revision, confirmed:true};
  const review = service.review(actor, p.id, 'ocr', body);
  await processing;
  await assert.rejects(service.remove(actor, p.id, body, async () => actor), {code:'dub_operation_busy'});
  release();
  await review;
  await assert.rejects(service.remove(actor, p.id, body, async () => actor), /fixture pin write failed/);
  const restarted = new DubProjectService({repo:new DubProjectRepository(root),
    voiceStudio:{withDubTakePins:async (owner, id, pins, commit) => { assert.deepEqual(pins, []); return commit(); }}});
  assert.equal((await restarted.list(actor, {})).items[0].deletionPending, true);
  await assert.rejects(restarted.get(actor, p.id), {code:'dub_deletion_pending'});
  await assert.rejects(restarted.update(actor, p.id, {...body, name:'Stale edit'}), {code:'dub_deletion_pending'});
  assert.deepEqual(await restarted.remove(actor, p.id, body, async () => actor), {id:p.id, deleted:true});
  await assert.rejects(restarted.get(actor, p.id), {code:'dub_project_missing'});
});

test('private local video, peaks, revision, subtitle export and byte ranges', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'dub-test-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const filename = path.join(root,'fixture.mp4');
  await promisify(execFile)('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=s=160x96:d=1',
    '-f','lavfi','-i','sine=frequency=400:duration=1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',filename]);
  const actor = {userId:'one'}, other = {userId:'two'};
  const service = new DubProjectService({repo:new DubProjectRepository(root),voiceStudio:{
    withDubTakePins:async(actor,id,takes,commit)=>commit()
  }});
  const project = await service.create(actor,{name:'บทพากย์',targetLanguages:['th','zh']});
  await assert.rejects(service.get(other,project.id),{code:'dub_project_missing'});
  await assert.rejects(service.create(actor,{name:'clip',targetLanguages:['th','zh','en']}),{code:'dub_invalid_input'});
  const uploaded = await service.upload(actor,project.id,createReadStream(filename));
  assert.equal(uploaded.width,160);
  const peaks = JSON.parse(await fs.readFile((await service.file(actor,project.id,'peaks')).path));
  assert.ok(peaks.peaks.some(v => v > 0));
  await assert.rejects(service.update(actor,project.id,{revision:1,name:'stale'}),{code:'dub_revision_conflict'});
  assert.deepEqual(uploaded.loudness,{enabled:true,skipped:[]});
  await assert.rejects(service.update(actor,project.id,{revision:uploaded.revision,loudness:{enabled:1,skipped:[]}}),{code:'dub_invalid_input'});
  const edited = await service.update(actor,project.id,{revision:uploaded.revision,loudness:{enabled:false,skipped:['a']},cues:[
    {id:'cue',startMs:50,endMs:900,text:'你好',translations:{th:'สวัสดี'}}]});
  const input = {revision:edited.revision,language:'th',format:'srt'};
  assert.deepEqual(edited.loudness,{enabled:false,skipped:['a']});
  const record = await service.perform(actor,project.id,'exports',input);
  assert.equal((await service.perform(actor,project.id,'exports',input)).id,record.id);
  const output = await service.file(actor,project.id,'export',record.id);
  assert.equal(output.filename,project.name + '-ซับ-th.srt');
  assert.match(await fs.readFile(output.path,'utf8'),/00:00:00,050 --> 00:00:00,900\nสวัสดี/);
  await assert.rejects(service.file(other,project.id,'export',record.id),{code:'dub_project_missing'});
  const mp4 = await service.perform(actor,project.id,'exports',{...input,format:'mp4'});
  const rendered = (await service.file(actor,project.id,'export',mp4.id)).path;
  const probe = await promisify(execFile)('ffprobe',['-v','error','-show_entries','stream=codec_name','-of','csv=p=0',rendered]);
  assert.match(probe.stdout,/mov_text/);
  const both = { ...input, language:'th', languages:['source','th'], format:'mp4' };
  const bilingual = await service.perform(actor,project.id,'exports',both);
  const streams = await promisify(execFile)('ffprobe',['-v','error','-show_entries','stream=codec_name','-of','csv=p=0',
    (await service.file(actor,project.id,'export',bilingual.id)).path]);
  assert.equal(streams.stdout.match(/mov_text/g)?.length,2);
  const burned = await service.perform(actor,project.id,'exports',{...both,burnIn:true});
  assert.ok((await fs.stat((await service.file(actor,project.id,'export',burned.id)).path)).size > 0);
  const frame = await service.review(actor,project.id,'preview',{...both,timeMs:500});
  assert.equal(frame.toString('hex',0,8),'89504e470d0a1a0a');
  await compareFrame(t,root,(await service.file(actor,project.id,'export',burned.id)).path,frame);
  await assert.rejects(service.perform(actor,project.id,'transcribe',input),{code:'dub_invalid_input'});
  await assert.rejects(service.perform(actor,project.id,'exports',{...input,format:'wav'}),{code:'dub_take_missing'});
  assert.equal((await service.get(actor,project.id)).operations.at(-1).status,'failed');
  const app = express();
  app.use((req,res,next) => {req.actorContext = req.headers['x-owner'] === 'two' ? other : actor;
    req.reauthorizeIdentity = async() => req.actorContext; next();});
  registerDubSubRoutes(app,{projects:service});
  const server = await new Promise(resolve => { const s = app.listen(0,'127.0.0.1',()=>resolve(s)); });
  t.after(() => {server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  const url = 'http://127.0.0.1:'+server.address().port+uploaded.mediaUrl;
  const downloaded = await fetch(new URL(record.url,url),{method:'HEAD'});
  assert.equal(downloaded.status,200);
  assert.ok(decodeURIComponent(downloaded.headers.get('content-disposition')).includes(output.filename));
  const response = await fetch(url,{headers:{Range:'bytes=0-15'}});
  assert.equal(response.status,206); assert.equal((await response.arrayBuffer()).byteLength,16);
  assert.equal((await fetch(url,{headers:{Range:'bytes=99999999999-'}})).status,416);
  assert.equal((await fetch(url,{headers:{'x-owner':'two'}})).status,404);
  const voice = path.join(root,'private.wav');
  await promisify(execFile)('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','sine=frequency=600:duration=0.5',voice]);
  service.voiceStudio = {...service.voiceStudio,getDubTake:async (owner,id) => {
    assert.equal(owner,actor); assert.equal(id,'take1'); return {id,audioUrl:'/outputs/private.wav',durationMs:500};
  }};
  service.assets = {openOwnedOutput:async ({actor:owner,outputUrl}) => {
    assert.equal(owner,actor); assert.equal(outputUrl,'/outputs/private.wav');
    return {handle:await fs.open(voice),reauthorize:async()=>actor};
  }};
  const dubbed = await service.update(actor,project.id,{revision:edited.revision,cues:[
    {...edited.cues[0],takes:{th:{id:'take1',audioUrl:'untrusted',durationMs:1}}}]});
  assert.deepEqual(dubbed.cues[0].takes.th,{id:'take1',audioUrl:'/outputs/private.wav',durationMs:500});
  const withTail = await service.repo.mutate(actor,project.id,dubbed.revision,p=>{
    p.cues[0].endMs=400;
    p.cues[0].takes.th.confirmedOverrunMs=150;
  });
  const wav = await service.perform(actor,project.id,'exports',{format:'wav',language:'th',revision:withTail.revision,sourceGain:0});
  const mixed = (await service.file(actor,project.id,'export',wav.id)).path;
  const duration = await promisify(execFile)('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',mixed]);
  assert.ok(Math.abs(Number(duration.stdout)-1) < 0.02);
  const {stdout: samples} = await promisify(execFile)('ffmpeg',['-v','error','-ss','0.46','-i',mixed,
    '-t','0.04','-f','s16le','pipe:1'],{encoding:'buffer'});
  assert.ok(samples.some(byte=>byte!==0),'the exported dub still has audible samples beyond the cue end');
  const locked = await service.update(actor,project.id,{revision:withTail.revision,tracks:{...withTail.tracks,th:{...withTail.tracks.th,locked:true}}});
  await assert.rejects(service.update(actor,project.id,{revision:locked.revision,cues:[]}),{code:'dub_track_locked'});
  const archived = await service.update(actor,project.id,{revision:locked.revision,archived:true});
  assert.equal(archived.archived,true); assert.equal((await service.list(actor,{})).items.length,0);
  assert.equal((await service.list(actor,{archived:'true'})).items.length,1);
  let checked=false;
  service.voiceStudio.getDubCharacter=async(owner,id,language)=>{checked=true;assert.equal(owner,actor);assert.equal(id,'char-1');assert.equal(language,'th');};
  const grouped = await service.update(actor,project.id,{revision:archived.revision,characterMappings:{th:{actor:'char-1'}},
    mixer:{th:{actor:{gain:0.25,mute:false,solo:true}}}});
  assert.equal(checked,true);assert.equal(grouped.characterMappings.th.actor,'char-1');assert.equal(grouped.mixer.th.actor.gain,0.25);
  await assert.rejects(service.update(actor,project.id,{revision:grouped.revision,mixer:JSON.parse('{"th":{"__proto__":{}}}')}),
    {code:'dub_invalid_input'});
  await assert.rejects(service.review(actor,project.id,'transcribe',{revision:grouped.revision,preview:true}),{code:'dub_invalid_input'});
});

test('portrait bilingual subtitle render preserves geometry and matches final-frame preview',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dub-portrait-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const original=path.join(root,'portrait.mp4'),inputDir=path.join(root,'private');
  await promisify(execFile)('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=s=320x568:d=1','-c:v','libx264',original]);
  const media=await prepareMedia(createReadStream(original),inputDir);
  const project={media,sourceLanguage:'zh',targetLanguages:['th'],durationMs:1000,tracks:tracksFor({},['th']),
    cues:[{startMs:0,endMs:1000,text:'你好世界',translations:{th:'ฟังเสียงนี้'}}]};
  const source=path.join(inputDir,'media'),dir=await fs.mkdtemp(path.join(root,'export')),output=path.join(root,'burned.mp4');
  const languages=['source','th'];
  await renderExport({project,language:'th',captionLanguages:languages,format:'mp4',burnIn:true,includeDubbing:false,sourceGain:1,dubGain:1,source,dir,output});
  const png=await renderPreview(project,languages,500,source,await fs.mkdtemp(path.join(root,'preview')));
  assert.equal(png.readUInt32BE(16),320);assert.equal(png.readUInt32BE(20),568);
  const pngPath=path.join(root,'portrait-caption.png');
  await fs.writeFile(pngPath,png);
  const pixels=(await promisify(execFile)('ffmpeg',['-nostdin','-v','error','-i',pngPath,'-f','rawvideo','-pix_fmt','gray','-'],
    {encoding:'buffer'})).stdout;
  for (const anchor of [project.tracks.source.y,project.tracks.th.y]) {
    const row=Math.round(568*anchor/100),visible=pixels.subarray((row-35)*320,(row+2)*320);
    assert.ok(visible.filter(value=>value>140).length>10,'Visible subtitle at anchor '+anchor);
  }
  const {stdout}=await promisify(execFile)('ffprobe',['-v','error','-show_entries','stream=width,height,duration','-of','json',output]);
  assert.deepEqual(JSON.parse(stdout).streams[0],{width:320,height:568,duration:'1.000000'});
  await compareFrame(t,root,output,png);
});

test('Gemini text requests include missing or selected originals and omit other languages',async()=>{
  const p = {sourceLanguage:'zh',cues:[{id:'first',text:'甲',translations:{th:'เดิม'}},{id:'second',text:'乙',translations:{en:'Existing'}}]};
  const service = new DubLanguageService();
  assert.deepEqual(service.translationContext(p,'th',false).cues, [{id:'second',text:'乙'}]);
  assert.deepEqual(service.translationContext(p,'th',true,['first']).cues, [{id:'first',text:'甲'}]);
  assert.deepEqual(service.translationContext(p,'th',true).cues, [{id:'first',text:'甲'},{id:'second',text:'乙'}]);
  assert.equal(p.cues[1].translations.th,undefined);
});

test('library import reserves bounded work before either lookup and releases on failure',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dub-source-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  let release;
  const hold = new Promise(resolve=>{release=resolve;});
  let calls=0;
  async function unavailable(){calls++;await hold;throw new Error('missing');}
  const service=new DubProjectService({repo:new DubProjectRepository(root),
    videoGeneration:{getStoredTaskSummaries:unavailable},assets:{openOwnedOutput:unavailable}});
  const create=(i)=>service.create({userId:'actor'},{name:'video',...(i%2 ? {sourceJobId:'id'} : {sourceUrl:'/outputs/existing.mp4'})});
  const requests=[0,1,2,3].map(i=>assert.rejects(create(i),/missing/));
  await assert.rejects(create(4),{code:'dub_upload_busy'}); assert.equal(calls,4);
  release();await Promise.all(requests);
  await assert.rejects(create(5),/missing/); assert.equal(calls,5);
});

test('each HTTP waiter reauthorizes its own session before receiving shared transcript or preview bytes',async t=>{
  for (const kind of ['transcribe','preview']) {
    let finish, signalJoined;
    const joined = new Promise(resolve=>{ signalJoined=resolve; });
    const work = new Promise(resolve=>{ finish=resolve; });
    let callers=0;
    const wait = async()=>{ if (++callers===2) signalJoined(); return work; };
    const app = express();
    app.use(express.json());
    let expired=false;
    app.use((req,res,next)=>{
      req.actorContext={userId:'shared-actor'};
      req.reauthorizeIdentity=async()=> expired && req.headers['x-session']==='revoked' ? null : req.actorContext;
      next();
    });
    registerDubSubRoutes(app,{projects:{perform:wait,review:wait}});
    const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
    t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
    const url='http://127.0.0.1:'+server.address().port+'/api/dub-sub/projects/id/'+kind;
    const request=id=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','x-session':id},body:'{}'});
    const good=request('active'), bad=request('revoked');
    await joined; expired=true; finish(kind==='preview'?Buffer.from('secret pixels'):{text:'secret dialogue'});
    assert.equal((await good).status,200);
    const denied=await bad; assert.equal(denied.status,401); assert.doesNotMatch(await denied.text(),/secret/);
  }
});
