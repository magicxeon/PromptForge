import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import express from 'express';
import { requestOwnedHttp } from '../scripts/authentication/fixtures.mjs';
import { SubtitleCleanupService } from '../server/domain/subtitle-cleanup/SubtitleCleanupService.js';
import { registerSubtitleCleanupRoutes } from '../server/app/routes/subtitleCleanupRoutes.js';

test('subtitle cleanup isolates status, preview, downloads and cancellation and bounds uploaded media', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mpf-subtitle-'));
  let worker, outputPath;
  const service = new SubtitleCleanupService({ root, launch(_exe, args) {
    outputPath = args[3];
    worker = Object.assign(new EventEmitter(), {stdout: new PassThrough(), stderr: new PassThrough()});
    return worker;
  } });
  const app = express();
  app.use((req, res, next) => {
    const id = req.headers.cookie;
    if (id === 'owner' || id === 'other') req.actorContext = {userId: id};
    req.reauthorizeIdentity = async () => req.actorContext;
    next();
  });
  registerSubtitleCleanupRoutes(app, service);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    clearInterval(service.sweepTimer);
    await fs.rm(root, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/utilities/subtitle-cleanup/jobs';
  const plan = '?plan=' + encodeURIComponent(JSON.stringify({region:{x:0,y:0.7,width:1,height:0.2}, startSeconds:0,endSeconds:1}));
  const video = Buffer.from('0000ftypisom0010');
  const ranges = pairs => '?plan=' + encodeURIComponent(JSON.stringify({
    segments: pairs.map(([startSeconds,endSeconds]) => ({startSeconds,endSeconds,region:{x:0,y:0.7,width:1,height:0.2}})),
  }));
  const send = (method, suffix, owner = 'owner', body, headers = {}) => requestOwnedHttp(base + suffix, {
    method, headers:{cookie:owner, 'content-type':'video/mp4', ...headers}, body,
  });
  assert.equal((await send('POST', plan, 'guest', video)).status, 401);
  assert.equal((await send('POST', '?plan=null', 'owner', video)).status, 400);
  assert.equal((await send('POST', ranges([[1,3],[2,4]]), 'owner', video)).status, 400);
  assert.equal((await send('POST', plan, 'owner', Buffer.alloc(20))).status, 415);
  assert.equal((await send('POST', plan, 'owner', video, {'content-type':'text/plain'})).status, 415);
  const accepted = await send('POST', plan, 'owner', video);
  assert.equal(accepted.status, 202);
  const { id } = await accepted.json();
  assert.equal((await send('POST', plan, 'owner', video)).status, 429);
  for (const [method, suffix] of [['GET', ''], ['DELETE', ''], ['GET', '/output']]) {
    assert.equal((await send(method, '/' + id + suffix, 'other')).status, 404);
  }
  assert.equal((await send('GET', '/' + id + '/output')).status, 409);
  worker.stdout.write('{"stage":"repairing","progress":38}\n');
  assert.equal((await (await send('GET', '/' + id)).json()).progress, 38);
  await fs.writeFile(outputPath, video);
  await worker.listeners('close')[0](0);
  const preview = await send('GET', '/' + id + '/output', 'owner', undefined, {Range:'bytes=4-7'});
  assert.equal(preview.status, 206);
  assert.equal(await preview.text(), 'ftyp');
  assert.match(preview.headers.get('cache-control'), /no-store/);
  const download = await send('GET', '/' + id + '/output?download=1');
  assert.match(download.headers.get('content-disposition'), /attachment/);
  const done = await (await send('GET', '/' + id)).json();
  assert.equal(done.status, 'completed');
  assert.equal(done.progress, 100);
  const batch = await send('POST', ranges([[2,3],[1,2]]), 'owner', video);
  assert.equal(batch.status, 202);
  const another = await batch.json();
  assert.equal((await (await send('DELETE', '/' + another.id)).json()).status, 'cancelled');
  worker.emit('close', 1);
  assert.equal((await send('GET', '/' + another.id + '/output')).status, 409);
});
