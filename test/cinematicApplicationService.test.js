import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CinematicApplicationService } from '../server/domain/cinematic/CinematicApplicationService.js';
import { CinematicProjectRepository } from '../server/repositories/cinematic/CinematicProjectRepository.js';

const alice = { userId: 'usr_alice', username: 'user_alice', role: 'user' };

async function fixture(overrides = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cinematic-service-'));
  const repository = new CinematicProjectRepository({ projectsFile: path.join(directory, 'projects.json') });
  const storyboardAssetService = {
    approveGenerationResult: async ({ jobId }) => ({
      assetId: `ast_${jobId}`,
      assetVersionId: `ast_${jobId}`,
      sourceJobId: jobId,
      imageUrl: `/outputs/${jobId}.jpg`,
      thumbnailUrl: `/outputs/${jobId}.jpg`,
      contentHash: `hash_${jobId}`,
      sourceFingerprint: `fingerprint_${jobId}`,
      approvedAt: new Date().toISOString()
    })
  };
  const characterAuthorizationService = {
    validateGenerationContext: async context => ({
      ...context,
      displayNameSnapshot: context.characterProfileId,
      authorizedCharacterFaceReferenceUrl: `/api/character-profiles/${context.characterProfileId}/face`,
      identityPack: {
        status: 'identity_pack_ready', ageRange: { min: 20, max: 29 },
        presentationGender: 'female', characterType: 'reusable_model',
        outfitBehavior: 'replaceable', identityPolicyVersion: 'character-identity-pack-v2'
      },
      attribution: { ownerUserId: 'usr_alice', ownerUsername: 'user_alice' }
    })
  };
  const backofficePolicy = {
    assertCanAccessBackoffice: actor => {
      if (!['admin', 'support'].includes(actor?.role)) {
        const error = new Error('Admin or support access is required.');
        error.code = 'admin_access_forbidden'; error.statusCode = 403;
        throw error;
      }
      return actor;
    }
  };
  const wardrobeAuthorityService = {
    authorizeLook: async input => ({
      mode: input.mode || 'character_default',
      assets: (input.assetIds || []).map(id => ({ id, assetType: 'generation_reference', contentHash: `hash_${id}` }))
    })
  };
  return { directory, service: new CinematicApplicationService({ repository, storyboardAssetService, characterAuthorizationService, wardrobeAuthorityService, backofficePolicy, ...overrides }) };
}

const setup = {
  projectName: 'Platform Letter', platform: 'tiktok', durationSeconds: 30,
  storyBrief: 'Two people meet at a station.', creativeDirection: '',
  genre: 'drama', audienceFeeling: 'moved', pacing: 'balanced',
  endingIntent: 'resolved', mode: 'simple'
};

test('scene completion persists and can be cleared with zero shots', async t => {
  const {directory,service} = await fixture();
  t.after(() => fs.rm(directory,{recursive:true,force:true}));
  const project = await service.createProject(setup,alice);
  const {scene,project:updated} = await service.createManualScene(project.id,{expectedVersion:project.version,idempotencyKey:'manual-completion'},alice);
  const mark = (version,value) => service.updateSceneOutline(project.id,scene.id,{expectedVersion:version,completedExternally:value},alice);
  const marked = await mark(updated.version,true);
  const saved = (await service.getProject(project.id,alice)).scenes.find(item=>item.id===scene.id);
  assert.equal(saved.completedExternally,true);
  assert.equal(saved.shots.length,0);
  assert.equal((await mark(marked.project.version,false)).scene.completedExternally,false);
});

test('Story shot arrangement reorders, transfers at adjacent boundaries and retains authored material and saved merge history', async t => {
  const {directory,service} = await fixture();
  t.after(() => fs.rm(directory,{recursive:true,force:true}));
  const root = await service.createProject({...setup,format:'mini-series'},alice);
  const info = await service.getSeriesWorkspace(root.id,alice);
  const {project:created} = await service.seriesService.addChapter(info.series.id,{
    expectedVersion:info.series.version,expectedProjectVersion:root.version,sourceProjectId:root.id,
    seasonId:root.seriesMembership.seasonId,title:'A new arrival',storyBrief:'',copyCast:false},alice);
  const makeShot = id => ({id,title:id,durationMs:3000,subjectAction:'Look up'});
  const planned = await service.saveStoryPlan(created.id,{expectedVersion:created.version,scenes:[
    {id:'s1',title:'Platform',shots:[makeShot('a'),makeShot('b')]},
    {id:'s2',title:'Concourse',shots:[makeShot('c')]},
    {id:'s3',title:'Exit',shots:[makeShot('d')]}
  ]},alice);
  await service.repository.mutateForActor(root.id,alice,project=>{
    project.castAssignments.push({id:'actor-wardrobe',displayName:'Traveller',active:true,looks:[{id:'red-coat'}]});
    return project;
  });
  const seeded = await service.repository.mutateForActor(created.id,alice,project => {
    const scene = project.scenes[0];
    const shot = scene.shots[1];
    project.chapterCharacterIds=['actor-wardrobe'];
    for (const parent of project.scenes.slice(0,2)) {
      parent.castMode='selected'; parent.castAssignmentIds=['actor-wardrobe'];
      for (const item of parent.shots) item.castMode='inherit';
    }
    scene.wardrobeLookIds=['red-coat'];
    shot.shotDocument = 'Preserve this dialogue and camera direction';
    shot.storyPromptVariants = {seedance:{text:'My edited text',sourceFingerprint:'existing'}};
    scene.mergedPrompts = [{template:'seedance',text:'Saved combined prompt',sourceFingerprint:'existing',references:[],
      shots:scene.shots.map(item => ({id:item.id,title:item.title,sourceFingerprint:'existing'}))}];
    project.version++;
    return project;
  });
  const arrange = (scene,expectedVersion,shotArrangement,actor=alice) =>
    service.updateSceneOutline(created.id,scene,{expectedVersion,shotArrangement},actor);
  const mark = (scene,expectedVersion,shotId,completed) =>
    service.updateSceneOutline(created.id,scene,{expectedVersion,shotCompletion:{shotId,completed}},alice);
  await assert.rejects(mark('s1',seeded.version,'b','true'), {code:'cinematic_shot_completion_invalid'});
  await assert.rejects(mark('s2',seeded.version,'b',true), {code:'cinematic_shot_not_found'});
  const marked = await mark('s1',seeded.version,'b',true);
  assert.deepEqual(marked.scene.shots[1], {...seeded.scenes[0].shots[1],completed:true});
  await assert.rejects(mark('s1',seeded.version,'b',false), {code:'cinematic_version_conflict'});
  assert.equal((await mark('s1',marked.project.version,'b',true)).project.version, marked.project.version);
  const reorder = await arrange('s1',marked.project.version,{shotIds:['b','a']});
  assert.deepEqual(reorder.scene.shotOrder,['b','a']);
  const move = {move:{shotId:'b',destinationSceneId:'s2'}};
  await assert.rejects(arrange('s1',planned.version,move),{code:'cinematic_version_conflict'});
  await assert.rejects(arrange('s1',reorder.project.version,{move:{shotId:'b',destinationSceneId:'s3'}}),{code:'cinematic_shot_order_invalid'});
  await assert.rejects(arrange('s1',reorder.project.version,move,{...alice,userId:'usr_bob'}),{statusCode:404});
  const moved = await arrange('s1',reorder.project.version,move);
  assert.deepEqual(moved.scene.shotOrder,['a']);
  assert.equal(moved.scene.durationMs,3000);
  assert.deepEqual(moved.scene.mergedPrompts[0].outdatedShotIds,['b']);
  assert.equal(moved.scene.mergedPrompts[0].text,'Saved combined prompt');
  const target = moved.project.scenes[1];
  assert.deepEqual(target.shotOrder,['b','c']);
  assert.deepEqual(target.shots.map(item => item.orderKey),[1,2]);
  assert.equal(target.durationMs,6000);
  assert.deepEqual(target.wardrobeLookIds,['red-coat']);
  assert.deepEqual(target.shots[0].wardrobeLookIds,['red-coat']);
  assert.deepEqual(target.shots[1].wardrobeLookIds,[]);
  assert.equal(target.shots[1].inheritSceneLooks,false);
  assert.equal(target.shots[0].shotDocument,'Preserve this dialogue and camera direction');
  assert.equal(target.shots[0].storyPromptVariants.seedance.text,'My edited text');
  assert.equal(target.shots[0].completed,true);
  await arrange('s2',moved.project.version,{move:{shotId:'b',destinationSceneId:'s1'}});
  const reloaded = await service.getProject(created.id,alice);
  assert.deepEqual(reloaded.scenes.map(item => item.shotOrder),[['a','b'],['c'],['d']]);
  assert.equal(reloaded.scenes[0].shots[1].completed,true);
  const reopened = await mark('s1',reloaded.version,'b',false);
  assert.equal(reopened.scene.shots[1].completed,false);
  const removed = await arrange('s1',reopened.project.version,{removeShotId:'b'});
  assert.deepEqual(removed.scene.shotOrder,['a']);
  assert.equal(removed.scene.durationMs,3000);
  const afterRemoval = await service.getProject(created.id,alice);
  assert.deepEqual(afterRemoval.scenes.map(scene => scene.shotOrder),[['a'],['c'],['d']]);
});

test('Story writing settings persist on the root, validate the catalog and respect ownership and revision', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const root = await service.createProject({ ...setup, format: 'mini-series' }, alice);
  const catalog = service.getAuthoringManifest().writingSettings;
  assert.deepEqual(root.writingSettings, { modelId: null, skillIds: [] });
  assert.deepEqual(catalog.models.map(m => m.id), ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gemini-3.8-flash']);
  assert.ok(catalog.skills.every(s => s.label.th && s.label.en && !('instruction' in s)));
  const params = { expectedVersion: root.version, modelId: 'gpt-6.2-astra', skillIds: catalog.skills.map(s => s.id) };
  for (const invalid of [{ skillIds: ['dialogue', 'dialogue'] }, { skillIds: ['unknown'] }, { modelId: 'unlisted' }]) {
    await assert.rejects(service.updateWritingSettings(root.id, { ...params, ...invalid }, alice), { code: 'cinematic_writing_settings_invalid' });
  }
  await assert.rejects(service.updateWritingSettings(root.id, params, { userId: 'usr_other', username: 'other' }), { code: 'cinematic_project_not_found' });
  const saved = await service.updateWritingSettings(root.id, params, alice);
  assert.deepEqual(saved.writingSettings, { modelId: params.modelId, skillIds: params.skillIds });
  await assert.rejects(service.updateWritingSettings(root.id, params, alice), { code: 'cinematic_version_conflict' });
  const info = await service.getSeriesWorkspace(root.id, alice);
  const childResult = await service.seriesService.addChapter(root.seriesMembership.seriesId, {
    expectedVersion: info.series.version, sourceProjectId: root.id, expectedProjectVersion: saved.version,
    seasonId: root.seriesMembership.seasonId, title: 'Second chapter', storyBrief: 'A new discovery.', copyCast: false
  }, alice);
  const child = await service.getProject(childResult.project.id, alice);
  assert.deepEqual(child.writingSettings, saved.writingSettings);
  await assert.rejects(service.updateWritingSettings(child.id, { ...params, expectedVersion: child.version }, alice), { code: 'cinematic_writing_settings_root_required' });
});

test('Shot document enables First Frame context and keeps stale production evidence after revision', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const created = await service.createProject(setup, alice);
  const sceneResult = await service.createManualScene(created.id, {
    expectedVersion: created.version, idempotencyKey: 'manual-scene-document'
  }, alice);
  const shotResult = await service.createManualShot(created.id, sceneResult.scene.id, {
    expectedVersion: sceneResult.project.version, idempotencyKey: 'manual-shot-document'
  }, alice);
  const firstDocument = `SHOT DURATION\n4 seconds\n\nSCENE\nAn empty workshop at night.\n\nOPENING\nA loose curtain hangs still beside the open window.\n\nCAMERA\nLocked medium-wide frame.\n\nPERFORMANCE AND TIMELINE\n0.0-4.0s: Wind moves the curtain once.\n\nAUDIO\nNight ambience.`;
  const saved = await service.updateShotDocument(created.id, sceneResult.scene.id, shotResult.shot.id, {
    expectedVersion: shotResult.project.version, expectedShotVersion: shotResult.shot.version,
    title: 'Curtain in the wind', durationMs: 4000, shotDocument: firstDocument, source: 'manual'
  }, alice);
  const context = await service.getStoryboardGenerationContext(created.id, sceneResult.scene.id, shotResult.shot.id, alice);
  assert.equal(context.generationEligible, true);
  assert.equal(context.blockingReason, null);
  assert.match(context.keyframeContract.providerIndependentPrompt, /loose curtain hangs still/i);
  assert.doesNotMatch(context.keyframeContract.providerIndependentPrompt, /Wind moves the curtain once/i);

  const seeded = await service.repository.mutateForActor(created.id, alice, project => {
    const shot = project.scenes[0].shots[0];
    shot.approvedStoryboardSource = { assetId: 'ast_frame', assetVersionId: 'astver_frame',
      imageUrl: '/outputs/frame.png', thumbnailUrl: '/outputs/frame.webp', sourceFingerprint: 'source_frame' };
    shot.storyboardStatus = 'approved';
    shot.approvedVideoAttemptId = 'take_document';
    shot.approvedVideoSourceFingerprint = 'source_frame';
    project.generationAttempts.push({ id: 'take_document', shotId: shot.id, operation: 'cinematic_draft_clip',
      status: 'approved', sourceFingerprint: 'source_frame', downstreamSourceStatus: 'current' });
    project.version += 1;
    return project;
  });
  const renamed = await service.updateShotDocument(created.id, sceneResult.scene.id, shotResult.shot.id, {
    expectedVersion: seeded.version, expectedShotVersion: seeded.scenes[0].shots[0].version,
    title: 'Curtain by the window', durationMs: 4000, shotDocument: firstDocument, source: 'manual'
  }, alice);
  const renamedShot = renamed.project.scenes[0].shots[0];
  assert.equal(renamedShot.storyboardStatus, 'approved');
  assert.equal(renamedShot.approvedVideoAttemptId, 'take_document');
  assert.equal(renamed.project.generationAttempts.find(item => item.id === 'take_document').downstreamSourceStatus, 'current');

  const revisedDocument = firstDocument.replace('hangs still', 'is tied beside the frame');
  const revised = await service.updateShotDocument(created.id, sceneResult.scene.id, shotResult.shot.id, {
    expectedVersion: renamed.project.version, expectedShotVersion: renamedShot.version,
    title: 'Curtain in the wind', durationMs: 4000, shotDocument: revisedDocument, source: 'manual'
  }, alice);
  const revisedShot = revised.project.scenes[0].shots[0];
  assert.equal(revisedShot.storyboardStatus, 'draft');
  assert.equal(revisedShot.approvedStoryboardSource.assetId, 'ast_frame');
  assert.equal(revisedShot.approvedVideoAttemptId, null);
  assert.equal(revised.project.generationAttempts.find(item => item.id === 'take_document').downstreamSourceStatus, 'packet_changed');
});

test('previous approved Take can supply the next Storyboard source without an Image Job', async t => {
  const frame = { assetId: 'frame_1', assetVersionId: 'frame_1', sourceJobId: null,
    imageUrl: '/outputs/frame_1.png', thumbnailUrl: '/outputs/frame_1.png', contentHash: 'framehash',
    sourceFingerprint: 'framefingerprint', sourceKind: 'previous_video_last_frame',
    sourceProjectId: null, sourceShotId: 'shot_1', sourceAttemptId: 'take_1', sourceVideoAssetId: 'video_1',
    timestampMs: 3960, approvedAt: '2026-09-13T00:00:00.000Z' };
  const calls = [];
  const lastFrameService = {
    prepare: async input => { calls.push(input); return { ...frame, sourceProjectId: input.projectId }; },
    resolve: async () => ({ ...frame, sourceProjectId: projectId })
  };
  let projectId;
  const assetRepository = { findByIdForOwner: async (id, owner) => id === 'video_1' && owner === alice.userId
    ? { id, status: 'active', assetType: 'cinematic_video_output', metadata: {
      projectId, sceneId: 'scene_1', shotId: 'shot_1', attemptId: 'take_1', technicalProbe: { status: 'passed' }
    } } : null };
  const { directory, service } = await fixture({ lastFrameService, assetRepository });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const created = await service.createProject(setup, alice);
  projectId = created.id;
  const planned = await service.saveStoryPlan(created.id, { expectedVersion: created.version,
    scenes: [{ id: 'scene_1', title: 'Street', castMode: 'none', shots: [
      { id: 'shot_1', title: 'First', durationMs: 4000, castMode: 'none', subjectAction: 'Open the door' },
      { id: 'shot_2', title: 'Second', durationMs: 4000, castMode: 'none', subjectAction: 'Step outside' }
    ] }] }, alice);
  const unavailable = await service.getStoryboardGenerationContext(created.id, 'scene_1', 'shot_2', alice);
  assert.equal(unavailable.previousVideoFrame.available, false);
  assert.equal(unavailable.previousVideoFrame.reason, 'cinematic_previous_video_not_approved');
  await assert.rejects(service.preparePreviousVideoFrame(created.id, 'scene_1', 'shot_2', {
    expectedVersion: planned.version, expectedShotVersion: planned.scenes[0].shots[1].version
  }, alice), { code: 'cinematic_previous_video_not_approved' });
  assert.equal(calls.length, 0);

  const seeded = await service.repository.mutateForActor(created.id, alice, draft => {
    const first = draft.scenes[0].shots[0];
    first.approvedVideoAttemptId = 'take_1';
    draft.generationAttempts.push({ id: 'take_1', operation: 'cinematic_draft_clip',
      sceneId: 'scene_1', shotId: 'shot_1', status: 'approved', settlementStatus: 'captured',
      outputAsset: { id: 'video_1', posterUrl: '/outputs/poster.webp', technicalProbe: { status: 'passed' } } });
    draft.version += 1;
    return draft;
  });
  const context = await service.getStoryboardGenerationContext(created.id, 'scene_1', 'shot_2', alice);
  assert.equal(context.previousVideoFrame.available, true);
  assert.equal(context.previousVideoFrame.approvedTakeId, 'take_1');
  const prepared = await service.preparePreviousVideoFrame(created.id, 'scene_1', 'shot_2', {
    expectedVersion: seeded.version, expectedShotVersion: seeded.scenes[0].shots[1].version
  }, alice);
  assert.equal(prepared.sourceShotId, 'shot_1');
  assert.equal(calls[0].videoAssetId, 'video_1');
  assert.equal((await service.getProject(created.id, alice)).scenes[0].shots[1].approvedStoryboardSource, undefined);
  const approved = await service.approveStoryboardSource(created.id, 'shot_2', {
    expectedVersion: seeded.version, expectedShotVersion: seeded.scenes[0].shots[1].version,
    sourceType: 'previous_video_last_frame', frameAssetId: prepared.assetId, idempotencyKey: 'frame-approval'
  }, alice);
  assert.equal(approved.approvedStoryboardSource.sourceKind, 'previous_video_last_frame');
  assert.equal((await service.getProject(created.id, alice)).generationAttempts.at(-1).generationJobId, null);
  await assert.rejects(service.approveStoryboardSource(created.id, 'shot_2', {
    expectedVersion: approved.projectVersion, expectedShotVersion: approved.shotVersion,
    sourceType: 'previous_video_last_frame', frameAssetId: 'frame_1', idempotencyKey: 'wrong-owner'
  }, { ...alice, userId: 'usr_bob' }), { statusCode: 404 });
  const reordered = await service.reorderSceneShots(created.id, 'scene_1', {
    expectedVersion: (await service.getProject(created.id, alice)).version, shotIds: ['shot_2', 'shot_1']
  }, alice);
  assert.equal(reordered.scenes[0].shots[0].approvedStoryboardSource, undefined);
  assert.equal(reordered.scenes[0].shots[0].storyboardStatus, 'draft');
});

test('replacing a parent source stales only Storyboard frames derived from its selected Take', async t => {
  let projectId;
  const frame = { assetId: 'frame_1', assetVersionId: 'frame_1', sourceJobId: null,
    imageUrl: '/outputs/frame.png', thumbnailUrl: '/outputs/frame.png', contentHash: 'framehash',
    sourceFingerprint: 'framefingerprint', sourceKind: 'previous_video_last_frame',
    sourceShotId: 'shot_1', sourceAttemptId: 'take_1', sourceVideoAssetId: 'video_1',
    approvedAt: '2026-09-13T00:00:00.000Z' };
  const assetRepository = { findByIdForOwner: async (id, owner) => id === 'video_1' && owner === alice.userId
    ? { id, status: 'active', assetType: 'cinematic_video_output', metadata: {
      projectId, sceneId: 'scene_1', shotId: 'shot_1', attemptId: 'take_1', technicalProbe: { status: 'passed' }
    } } : null };
  const { directory, service } = await fixture({ assetRepository,
    lastFrameService: { resolve: async () => ({ ...frame, sourceProjectId: projectId }) } });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const created = await service.createProject(setup, alice);
  projectId = created.id;
  const planned = await service.saveStoryPlan(created.id, { expectedVersion: created.version,
    scenes: [{ id: 'scene_1', title: 'Street', castMode: 'none', shots: [
      { id: 'shot_1', title: 'First', durationMs: 4000, castMode: 'none', subjectAction: 'Open' },
      { id: 'shot_2', title: 'Second', durationMs: 4000, castMode: 'none', subjectAction: 'Step' },
      { id: 'shot_3', title: 'Third', durationMs: 4000, castMode: 'none', subjectAction: 'Stop' }
    ] }] }, alice);
  const first = await service.approveStoryboardSource(created.id, 'shot_1', {
    expectedVersion: planned.version, expectedShotVersion: planned.scenes[0].shots[0].version,
    jobId: 'image_first', idempotencyKey: 'first-image'
  }, alice);
  const seeded = await service.repository.mutateForActor(created.id, alice, draft => {
    const parent = draft.scenes[0].shots[0];
    parent.approvedVideoAttemptId = 'take_1';
    parent.approvedVideoSourceFingerprint = parent.approvedStoryboardSource.sourceFingerprint;
    draft.generationAttempts.push({ id: 'take_1', operation: 'cinematic_draft_clip', sceneId: 'scene_1',
      shotId: 'shot_1', status: 'approved', settlementStatus: 'captured',
      outputAsset: { id: 'video_1', technicalProbe: { status: 'passed' } } });
    draft.version += 1; return draft;
  });
  await service.approveStoryboardSource(created.id, 'shot_2', {
    expectedVersion: seeded.version, expectedShotVersion: seeded.scenes[0].shots[1].version,
    sourceType: 'previous_video_last_frame', frameAssetId: 'frame_1', idempotencyKey: 'derived-image'
  }, alice);
  const before = await service.getProject(created.id, alice);
  const unrelated = await service.approveStoryboardSource(created.id, 'shot_3', {
    expectedVersion: before.version, expectedShotVersion: before.scenes[0].shots[2].version,
    jobId: 'image_unrelated', idempotencyKey: 'unrelated-image'
  }, alice);
  const changed = await service.approveStoryboardSource(created.id, 'shot_1', {
    expectedVersion: unrelated.projectVersion,
    expectedShotVersion: (await service.getProject(created.id, alice)).scenes[0].shots[0].version,
    jobId: 'image_new', idempotencyKey: 'new-parent-image'
  }, alice);
  const updated = await service.getProject(created.id, alice);
  assert.equal(updated.scenes[0].shots[0].approvedVideoAttemptId, null);
  assert.equal(updated.scenes[0].shots[1].approvedStoryboardSource, undefined);
  assert.equal(updated.scenes[0].shots[1].storyboardStatus, 'draft');
  assert.equal(updated.scenes[0].shots[2].approvedStoryboardSource.sourceJobId, 'image_unrelated');
  assert.equal(updated.generationAttempts.find(item => item.sourceKind === 'previous_video_last_frame').status, 'superseded');
  assert.ok(changed);
  assert.ok(first);
});

test('cross-Scene frame reuse requires declared continuing action and explicit approval confirmation', async t => {
  let projectId;
  const assetRepository = { findByIdForOwner: async (id, owner) => id === 'video_1' && owner === alice.userId
    ? { id, status: 'active', assetType: 'cinematic_video_output', metadata: {
      projectId, sceneId: 'scene_1', shotId: 'shot_1', attemptId: 'take_1', technicalProbe: { status: 'passed' }
    } } : null };
  const { directory, service } = await fixture({ assetRepository, lastFrameService: {
    resolve: async () => ({ assetId: 'frame_1', assetVersionId: 'frame_1', sourceJobId: null,
      imageUrl: '/outputs/frame.png', thumbnailUrl: '/outputs/frame.png', contentHash: 'hash',
      sourceFingerprint: 'framefingerprint', sourceKind: 'previous_video_last_frame',
      sourceProjectId: projectId, sourceShotId: 'shot_1', sourceAttemptId: 'take_1', sourceVideoAssetId: 'video_1',
      approvedAt: '2026-09-13T00:00:00.000Z' })
  } });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const created = await service.createProject(setup, alice);
  projectId = created.id;
  const scenes = [
    { id: 'scene_1', title: 'Outside', castMode: 'none', shots: [{ id: 'shot_1', title: 'Exit', durationMs: 4000, castMode: 'none', subjectAction: 'Walk' }] },
    { id: 'scene_2', title: 'Street', transitionIntent: 'cut', castMode: 'none', shots: [{ id: 'shot_2', title: 'Follow', durationMs: 4000, castMode: 'none', subjectAction: 'Follow' }] }
  ];
  const hardCut = await service.saveStoryPlan(created.id, { expectedVersion: created.version, scenes }, alice);
  assert.equal((await service.getStoryboardGenerationContext(created.id, 'scene_2', 'shot_2', alice))
    .previousVideoFrame.reason, 'cinematic_previous_scene_transition_required');
  scenes[1].transitionIntent = 'continuing_action';
  const planned = await service.saveStoryPlan(created.id, { expectedVersion: hardCut.version, scenes }, alice);
  const seeded = await service.repository.mutateForActor(created.id, alice, draft => {
    draft.scenes[0].shots[0].approvedVideoAttemptId = 'take_1';
    draft.generationAttempts.push({ id: 'take_1', operation: 'cinematic_draft_clip', sceneId: 'scene_1', shotId: 'shot_1',
      status: 'approved', settlementStatus: 'captured', outputAsset: { id: 'video_1', technicalProbe: { status: 'passed' } } });
    draft.version += 1; return draft;
  });
  const available = await service.getStoryboardGenerationContext(created.id, 'scene_2', 'shot_2', alice);
  assert.equal(available.previousVideoFrame.available, true);
  assert.equal(available.previousVideoFrame.crossScene, true);
  const input = { expectedVersion: seeded.version, expectedShotVersion: seeded.scenes[1].shots[0].version,
    sourceType: 'previous_video_last_frame', frameAssetId: 'frame_1', idempotencyKey: 'cross-scene' };
  await assert.rejects(service.approveStoryboardSource(created.id, 'shot_2', input, alice),
    { code: 'cinematic_previous_scene_confirmation_required' });
  const approved = await service.approveStoryboardSource(created.id, 'shot_2', { ...input, crossSceneConfirmed: true }, alice);
  assert.equal(approved.approvedStoryboardSource.sourceShotId, 'shot_1');
});

test('opening and multi-line audio round-trip; invalid edited cues and a displaced opening are rejected', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const cues = ['First line', 'Second line', 'Third line'].map((text, i) => ({ text, speakerCastAssignmentId: '', offscreenVoiceRole: 'Narrator', delivery: 'gentle', startOffsetMs: i * 1000, estimatedDurationMs: 1000, speakerVisible: false }));
  const scenes = [{ id: 'opening', title: 'Opening', cinematicOpening: true, castMode: 'none', shots: [{ id: 'first', title: 'Arrival', durationMs: 8000, castMode: 'none', audioDirectionVersion: 1, dialogueCues: cues, audioCues: [{ kind: 'ambience', description: 'Rain', source: 'scene', startOffsetMs: 0, durationMs: 8000 }] }] }];
  const saved = await service.saveStoryPlan(project.id, { expectedVersion: project.version, scenes }, alice);
  const reloaded = await service.getProject(project.id, alice);
  assert.equal(reloaded.scenes[0].cinematicOpening, true);
  assert.deepEqual(reloaded.scenes[0].shots[0].dialogueCues, cues);
  const invalid = structuredClone(scenes); invalid[0].shots[0].dialogueCues[1].text = '';
  await assert.rejects(service.saveStoryPlan(project.id, { expectedVersion: saved.version, scenes: invalid }, alice), { code: 'cinematic_audio_cue_invalid' });
  invalid[0].shots[0].dialogueCues = { text: 'Not an array' };
  await assert.rejects(service.saveStoryPlan(project.id, { expectedVersion: saved.version, scenes: invalid }, alice), { code: 'cinematic_audio_cue_invalid' });
  invalid[0].shots[0].dialogueCues = [null];
  await assert.rejects(service.saveStoryPlan(project.id, { expectedVersion: saved.version, scenes: invalid }, alice), { code: 'cinematic_audio_cue_invalid' });
  const moved = [{ id: 'new', title: 'New scene', shots: [{ id: 'new-shot', title: 'New shot', durationMs: 1000 }] }, ...scenes];
  await assert.rejects(service.saveStoryPlan(project.id, { expectedVersion: saved.version, scenes: moved }, alice), { code: 'cinematic_opening_scene_order' });
});

test('country style survives project save/reload without rewriting the supplied story', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject({ ...setup, storyCountryStyle: 'japan' }, alice);
  assert.equal((await service.getProject(project.id, alice)).setup.storyCountryStyle, 'japan');
  const updated = await service.updateSetup(project.id, { ...setup, storyCountryStyle: 'thailand', expectedVersion: project.version }, alice);
  assert.equal(updated.setup.storyCountryStyle, 'thailand');
  assert.equal(updated.setup.storyBrief, setup.storyBrief);
  assert.throws(() => service.updateSetup(project.id, { ...setup, storyCountryStyle: 'invalid', expectedVersion: updated.version }, alice), { code: 'cinematic_story_intent_invalid' });
});

test('CinematicApplicationService creates, updates and archives a Project with optimistic versioning', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  assert.equal(project.title, 'Platform Letter');
  const staged = await service.setActiveStage(project.id, 'cast', 1, alice);
  assert.equal(staged.version, 2);
  assert.equal(staged.activeStage, 'cast');
  await assert.rejects(
    service.updateSetup(project.id, { ...setup, expectedVersion: 1 }, alice),
    error => error.code === 'cinematic_version_conflict' && error.statusCode === 409
  );
  const archived = await service.archiveProject(project.id, 2, alice);
  assert.deepEqual(archived, { success: true, projectId: project.id });
  assert.equal((await service.listProjects(alice)).items.length, 0);
});

test('CinematicApplicationService exposes actor-owned read-only authoring manifest and lineage', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const manifest = service.getAuthoringManifest();
  const lineage = await service.getDataLineage(project.id, {}, alice);
  assert.equal(manifest.id, 'cinematic-authoring-field-manifest');
  assert.equal(lineage.project.id, project.id);
  assert.match(lineage.fingerprint, /^[a-f0-9]{16}$/);
  await assert.rejects(
    service.getDataLineage(project.id, {}, { userId: 'usr_bob', username: 'bob', role: 'user' }),
    error => error.code === 'cinematic_project_not_found'
  );
  const stored = await service.repository.findForActor(project.id, alice);
  assert.equal(stored.version, project.version);
});

test('prompt preflight is provisional, actor-owned and read-only with isolated Shot failures', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const saved = await service.saveStoryPlan(project.id, { expectedVersion: project.version,
    scenes: [{ id: 'scene_check', title: 'Check', castMode: 'none', shots: [
      { id: 'small', title: 'Small', durationMs: 4000, castMode: 'none', prompt: 'Rain falls onto the empty pavement.' },
      { id: 'large', title: 'Large', durationMs: 4000, castMode: 'none', prompt: 'A long description. '.repeat(100) }
    ] }] }, alice);
  const before = await service.getProject(saved.id, alice);
  const compiler = service.keyframeContractCompiler;
  service.keyframeContractCompiler = { compile(input) {
    if (input.shot.id === 'large') throw Object.assign(new Error('Isolated fixture'), { code: 'generation_prompt_too_long' });
    return compiler.compile(input);
  } };
  const result = await service.inspectStoryboardPrompts(saved.id, alice);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].scope, 'provisional');
  assert.equal(result.items[0].promptBudget.scope, 'provider_limit_unknown');
  assert.equal('prompt' in result.items[0], false);
  assert.equal(result.items[1].errorCode, 'generation_prompt_too_long');
  assert.deepEqual(await service.getProject(saved.id, alice), before);
  await assert.rejects(service.inspectStoryboardPrompts(saved.id, { userId: 'usr_bob', username: 'bob', role: 'user' }),
    { code: 'cinematic_project_not_found' });
});

test('CinematicApplicationService pins Cast versions and keeps one protagonist', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const first = await service.upsertCastAssignment(project.id, {
    expectedVersion: 1,
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Mira',
    storyImportance: 'protagonist',
    storyRoleSlotId: 'role_lead'
  }, alice);
  const second = await service.upsertCastAssignment(project.id, {
    expectedVersion: 2,
    characterProfileId: 'charprof_b',
    characterProfileVersionId: 'charver_b',
    displayName: 'Noah',
    storyImportance: 'protagonist'
  }, alice);
  assert.equal(second.castAssignments.length, 2);
  assert.equal(second.castAssignments.filter(item => item.storyImportance === 'protagonist').length, 1);
  assert.equal(second.castAssignments.find(item => item.displayName === 'Noah').storyImportance, 'protagonist');
  assert.equal(first.castAssignments[0].characterProfileVersionId, 'charver_a');
  assert.equal(first.castAssignments[0].storyRoleSlotId, 'role_lead');
  assert.equal(first.castAssignments[0].portraitUrl, '/api/character-profiles/charprof_a/face');
  assert.equal(first.castAssignments[0].identityReady, true);
});

test('CinematicApplicationService reuses one Cast Assignment when the same Character receives a renamed role', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const first = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version,
    assignmentId: 'cast_legacy_role',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Nara',
    storyRole: 'Young Woman',
    storyRoleSlotId: 'role_old'
  }, alice);
  const reassigned = await service.upsertCastAssignment(project.id, {
    expectedVersion: first.version,
    assignmentId: 'cast_new_role',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Nara',
    storyRole: 'Nara',
    storyRoleSlotId: 'role_lead'
  }, alice);

  assert.equal(reassigned.castAssignments.length, 1);
  assert.equal(reassigned.castAssignments[0].id, 'cast_legacy_role');
  assert.equal(reassigned.castAssignments[0].storyRole, 'Nara');
  assert.equal(reassigned.castAssignments[0].storyRoleSlotId, 'role_lead');
});

test('CinematicApplicationService reconciles legacy false readiness from its authorized identity snapshot', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version,
    assignmentId: 'cast_legacy_ready',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    storyRoleSlotId: 'role_lead'
  }, alice);
  await service.repository.mutateForActor(project.id, alice, draft => {
    draft.castAssignments[0].identityReady = false;
    return draft;
  });

  const reconciled = await service.getProject(project.id, alice);
  assert.equal(cast.castAssignments[0].identityReady, true);
  assert.equal(reconciled.castAssignments[0].identityReady, true);
});

test('CinematicApplicationService removes only an unused Project Cast Assignment', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject({
    ...setup,
    castPlanningMode: 'solo',
    storyRoleSlots: [{ id: 'role_lead', label: 'Lead', importance: 'required', storyFunction: '', relationshipHint: '' }]
  }, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version,
    assignmentId: 'cast_mira',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Mira',
    storyRole: 'Lead',
    storyRoleSlotId: 'role_lead'
  }, alice);
  const removed = await service.removeCastAssignment(project.id, 'cast_mira', { expectedVersion: cast.version }, alice);
  assert.equal(removed.castAssignments.length, 0);
  assert.equal(removed.setup.storyRoleSlots.length, 1);
  assert.equal(removed.setup.storyRoleSlots[0].id, 'role_lead');
});

test('CinematicApplicationService blocks Cast removal when Story Plan work references it', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version,
    assignmentId: 'cast_mira',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Mira'
  }, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: cast.version,
    approved: true,
    scenes: [{
      id: 'scene_station', title: 'Station', castAssignmentIds: ['cast_mira'],
      shots: [{ id: 'shot_arrival', title: 'Arrival', durationMs: 2000, castAssignmentIds: ['cast_mira'] }]
    }]
  }, alice);
  await assert.rejects(
    service.removeCastAssignment(project.id, 'cast_mira', { expectedVersion: planned.version }, alice),
    error => error.code === 'cinematic_cast_assignment_in_use'
      && error.statusCode === 409
      && error.details.sceneIds.includes('scene_station')
      && error.details.shotIds.includes('shot_arrival')
  );
});

test('CinematicApplicationService safely replaces referenced Cast while preserving role membership', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version,
    assignmentId: 'cast_lead',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Mira',
    storyRole: 'Young Woman',
    storyRoleSlotId: 'role_lead',
    objective: 'Leave the platform',
    personalityTraits: ['watchful']
  }, alice);
  const withLook = await service.upsertWardrobeLook(project.id, 'cast_lead', {
    expectedVersion: cast.version,
    lookId: 'look_station',
    name: 'Station Look',
    mode: 'uploaded',
    assetIds: ['asset_station']
  }, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: withLook.version,
    approved: true,
    scenes: [{
      id: 'scene_station', title: 'Station', castAssignmentIds: ['cast_lead'],
      wardrobeLookIds: ['look_station'],
      shots: [{
        id: 'shot_wait', title: 'Wait', durationMs: 2000,
        castAssignmentIds: ['cast_lead'], wardrobeLookIds: ['look_station']
      }]
    }]
  }, alice);
  const approval = await service.approveStoryboardSource(project.id, 'shot_wait', {
    expectedVersion: planned.version,
    expectedShotVersion: 1,
    jobId: 'job_old_character',
    idempotencyKey: 'approve-old-character'
  }, alice);

  const replaced = await service.upsertCastAssignment(project.id, {
    expectedVersion: approval.projectVersion,
    assignmentId: 'cast_lead',
    characterProfileId: 'charprof_b',
    characterProfileVersionId: 'charver_b',
    displayName: 'Nara',
    storyRole: 'Young Woman',
    storyRoleSlotId: 'role_lead'
  }, alice);

  assert.equal(replaced.castAssignments.length, 1);
  assert.equal(replaced.castAssignments[0].id, 'cast_lead');
  assert.equal(replaced.castAssignments[0].characterProfileId, 'charprof_b');
  assert.equal(replaced.castAssignments[0].portraitUrl, '/api/character-profiles/charprof_b/face');
  assert.equal(replaced.castAssignments[0].objective, 'Leave the platform');
  assert.deepEqual(replaced.castAssignments[0].personalityTraits, ['watchful']);
  assert.deepEqual(replaced.castAssignments[0].looks, []);
  assert.deepEqual(replaced.scenes[0].castAssignmentIds, ['cast_lead']);
  assert.deepEqual(replaced.scenes[0].wardrobeLookIds, []);
  assert.deepEqual(replaced.scenes[0].shots[0].castAssignmentIds, ['cast_lead']);
  assert.deepEqual(replaced.scenes[0].shots[0].wardrobeLookIds, []);
  assert.equal(replaced.scenes[0].shots[0].approvedStoryboardSource, undefined);
  assert.equal(replaced.scenes[0].shots[0].approvedStoryboardAttemptId, undefined);
  assert.equal(replaced.scenes[0].shots[0].storyboardStatus, 'draft');
  assert.equal(replaced.generationAttempts[0].downstreamSourceStatus, 'source_changed');
  assert.equal(replaced.status, 'planned');
});

test('Setup story edits create an immutable applied Story Source version', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const originalSourceId = project.activeStorySourceVersionId;
  const updated = await service.updateSetup(project.id, {
    ...setup,
    storyBrief: 'Two strangers find the same lost letter at a station.',
    expectedVersion: project.version
  }, alice);

  assert.notEqual(updated.activeStorySourceVersionId, originalSourceId);
  assert.equal(updated.storySourceVersions.length, 2);
  assert.equal(updated.storySourceVersions.find(item => item.id === originalSourceId).status, 'superseded');
  assert.equal(updated.storySourceVersions.at(-1).status, 'applied');
});

test('Setup persists bounded story role slots separately from Cast bindings', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject({
    ...setup,
    castPlanningMode: 'duo',
    storyRoleSlots: [
      {
        id: 'role_lead', label: 'Lead', importance: 'required', storyFunction: 'Makes the choice', relationshipHint: '',
        objective: 'Leave before the train arrives', emotionalArc: 'Guarded to hopeful',
        personalityTraits: ['restrained', 'observant'], performanceDirection: 'Show the decision through breath and gaze.'
      },
      { id: 'role_friend', label: 'Friend', importance: 'optional', storyFunction: 'Reveals the truth', relationshipHint: 'Old friend' }
    ]
  }, alice);
  assert.equal(project.setup.storyRoleSlots.length, 2);
  assert.equal(project.setup.storyRoleSlots[1].importance, 'optional');
  assert.equal(project.setup.storyRoleSlots[0].objective, 'Leave before the train arrives');
  assert.deepEqual(project.setup.storyRoleSlots[0].personalityTraits, ['restrained', 'observant']);
  assert.deepEqual(project.castAssignments, []);
});

test('Story enhancement delegates through billing and the Generation text boundary', async t => {
  const storyEnhancementService = { enhance: async input => ({ enhancementId: 'cineenh_1', enhancedStoryBrief: `${input.storyBrief} Enhanced` }) };
  const writingOperationService = { execute: async input => {
    assert.equal(input.id, 'writing_fixture');
    assert.equal(input.operation, 'brief');
    return input.run();
  } };
  const { directory, service } = await fixture({ storyEnhancementService, writingOperationService });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const result = await service.enhanceStory({ ...setup, writingQuoteId: 'writing_fixture' }, alice);
  assert.equal(result.enhancementId, 'cineenh_1');
  assert.match(result.enhancedStoryBrief, /Enhanced$/);
});

test('Wardrobe Looks remain owned by a Cast Assignment and preserve authority snapshots', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version,
    assignmentId: 'cast_mira',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Mira',
    storyImportance: 'protagonist'
  }, alice);
  const updated = await service.upsertWardrobeLook(project.id, 'cast_mira', {
    expectedVersion: cast.version,
    lookId: 'look_arrival',
    name: 'Arrival Look',
    mode: 'uploaded',
    assetIds: ['asset_front', 'asset_back'],
    coverage: 'front_back',
    locked: true
  }, alice);

  assert.equal(updated.castAssignments[0].looks.length, 1);
  assert.deepEqual(updated.castAssignments[0].looks[0].assetIds, ['asset_front', 'asset_back']);
  assert.equal(updated.castAssignments[0].looks[0].authoritySnapshot[1].contentHash, 'hash_asset_back');
  const dossierUpdated = await service.upsertCastAssignment(project.id, {
    expectedVersion: updated.version,
    assignmentId: 'cast_mira',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Mira',
    objective: 'Recover the letter'
  }, alice);
  assert.equal(dossierUpdated.castAssignments[0].objective, 'Recover the letter');
  assert.equal(dossierUpdated.castAssignments[0].looks.length, 1);
  assert.equal(dossierUpdated.castAssignments[0].portraitUrl, '/api/character-profiles/charprof_a/face');
});

test('Cinematic Cast binds an immutable approved Character Look version', async t => {
  const lookService = {
    resolveApprovedVersion: async () => ({
      look: { id: 'charlook_arrival', name: 'Arrival Look', sourceCharacterProfileVersionId: 'charver_a' },
      version: {
        id: 'charlookver_arrival_1',
        provenance: { kind: 'system_generated', generationResultId: 'job_look' },
        identityAssurance: {
          status: 'lineage_bound', characterProfileVersionId: 'charver_a',
          validationEvidenceId: null
        },
        approvedViewAssets: {
          front: { assetId: 'ast_front', contentHash: 'hash_front' },
          side: { assetId: 'ast_side', contentHash: 'hash_side' },
          back: { assetId: 'ast_back', contentHash: 'hash_back' }
        }
      }
    })
  };
  const { directory, service } = await fixture({ lookService });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version,
    assignmentId: 'cast_mira',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Mira'
  }, alice);
  const bound = await service.upsertWardrobeLook(project.id, 'cast_mira', {
    expectedVersion: cast.version,
    lookId: 'cinelook_arrival',
    name: 'Arrival Look',
    mode: 'character_look',
    characterLookId: 'charlook_arrival',
    characterLookVersionId: 'charlookver_arrival_1',
    coverage: 'multi_view'
  }, alice);
  const look = bound.castAssignments[0].looks[0];
  assert.equal(look.characterLookId, 'charlook_arrival');
  assert.equal(look.characterLookVersionId, 'charlookver_arrival_1');
  assert.equal(look.characterLookProvenance.kind, 'system_generated');
  assert.equal(look.characterLookIdentityAssurance.status, 'lineage_bound');
  assert.deepEqual(look.assetIds, ['ast_front', 'ast_side', 'ast_back']);
});

test('CinematicApplicationService validates Setup and pinned Character requirements', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  assert.throws(
    () => service.createProject({ ...setup, storyBrief: '' }, alice),
    error => error.code === 'cinematic_story_brief_invalid'
  );
  const project = await service.createProject(setup, alice);
  await assert.rejects(
    service.upsertCastAssignment(project.id, { expectedVersion: 1, characterProfileId: 'charprof_a' }, alice),
    error => error.code === 'cinematic_character_version_required'
  );
});

test('CinematicApplicationService saves stable Scene and Shot structure with reconciled durations', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: 1,
    objective: 'Reach the train before the doors close.',
    logline: 'A missed connection becomes a human connection.',
    approved: true,
    scenes: [{
      id: 'scene_station',
      title: 'Last Train',
      shots: [
        { id: 'shot_clock', title: 'Clock', durationMs: 1250 },
        { id: 'shot_run', title: 'Run', durationSeconds: 2.75 }
      ]
    }]
  }, alice);
  assert.equal(planned.scenes[0].durationMs, 4000);
  assert.deepEqual(planned.scenes[0].shotOrder, ['shot_clock', 'shot_run']);
  assert.equal(planned.scenes[0].shots[0].coverageRole, 'establishing');
  assert.equal(planned.scenes[0].shots[1].coverageRole, 'action');
  assert.equal(planned.storyPlanVersions[0].estimatedShotCount, 2);
  assert.equal(planned.activeStoryPlanVersionId, planned.storyPlanVersions[0].id);
});

test('Simple Story Plan save completes missing Advanced authority on the server and records its source', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const saved = await service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v3', authoringMode: 'simple', expectedVersion: project.version,
    approved: false,
    beats: [{ id: 'beat_choice', title: 'Choice', storyChange: 'Nara chooses to reopen.' }],
    scenes: [{
      id: 'scene_cafe', beatId: 'beat_choice', title: 'The light returns',
      location: 'Family cafe', time: 'Rainy blue hour',
      storyChange: 'Nara chooses to reopen.', exitState: 'Warm light fills the cafe.',
      emotionalEnd: 'quiet resolve', purpose: '', lighting: 'Existing AI blue practical',
      castAssignmentIds: [], wardrobeLookIds: [],
      shots: [{
        id: 'shot_sign', title: 'Turn the sign', durationMs: 30_000,
        visibleMoment: 'Nara holds the CLOSED sign.', subjectAction: 'She turns it toward OPEN.',
        emotionalTarget: 'quiet resolve', purpose: '', continuityEntry: '', continuityExit: ''
      }]
    }]
  }, alice);
  const planVersion = saved.storyPlanVersions.at(-1);
  assert.equal(saved.scenes[0].purpose, 'Nara chooses to reopen.');
  assert.equal(saved.scenes[0].lighting, 'Existing AI blue practical');
  assert.equal(saved.scenes[0].shots[0].continuityExit, 'Warm light fills the cafe.');
  assertAuthoringSource(saved.authoringState.fieldStates[`scene:scene_cafe.purpose`], 'default', planVersion.id);
  assertAuthoringSource(saved.authoringState.fieldStates[`scene:scene_cafe.lighting`], 'user', planVersion.id);
});

function assertAuthoringSource(state, source, sourceRevision) {
  assert.equal(state.source, source);
  assert.equal(state.locked, false);
  assert.equal(state.status, 'current');
  assert.equal(state.sourceRevision, sourceRevision);
  assert.equal(state.recipe, null);
  assert.match(state.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(state.updatedByActorId, alice.userId);
}

test('Story Plan v2 keeps draft separate from approval and validates target duration', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject({ ...setup, durationSeconds: 20 }, alice);
  const beat = {
    id: 'beat_choice', title: 'Choice', type: 'decision',
    purpose: 'Force the protagonist to decide', storyChange: 'She chooses to leave the platform'
  };
  const scene = {
    id: 'scene_choice', beatId: 'beat_choice', title: 'Choice',
    purpose: 'Show the final decision', storyChange: 'Waiting becomes forward motion',
    shots: [{ id: 'shot_choice', title: 'Walk away', purpose: 'Reveal the choice through action', durationMs: 20_000 }]
  };
  const draft = await service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v2', expectedVersion: project.version,
    approved: false, beats: [beat], scenes: [scene]
  }, alice);
  assert.equal(draft.activeStoryPlanVersionId, null);
  assert.equal(draft.storyPlanVersions.at(-1).status, 'draft');
  const approved = await service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v2', expectedVersion: draft.version,
    approved: true, beats: [beat], scenes: [scene]
  }, alice);
  assert.equal(approved.storyPlanVersions.at(-1).status, 'approved');
  assert.equal(approved.activeStoryPlanVersionId, approved.storyPlanVersions.at(-1).id);

  await assert.rejects(service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v2', expectedVersion: approved.version,
    approved: true, beats: [{ ...beat, purpose: '' }], scenes: [scene]
  }, alice), error => error.code === 'cinematic_story_plan_details_incomplete');

  await assert.rejects(service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v2', expectedVersion: approved.version,
    approved: true, beats: [beat],
    scenes: [{ ...scene, shots: [{ id: 'shot_short', title: 'Too short', purpose: 'Hold the decision', durationMs: 4_000 }] }]
  }, alice), error => error.code === 'cinematic_story_plan_duration_mismatch');
});

test('Story Plan v3 keeps corrected drafts inactive and gates approval on Film Readiness', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const beat = {
    id: 'beat_choice', title: 'Choice', type: 'decision', purpose: 'Force a visible decision',
    storyChange: 'Waiting becomes movement', cause: 'The last train arrives.',
    consequence: 'She walks toward the exit.', emotionalStart: 'uncertain', emotionalTurn: 'she exhales',
    emotionalEnd: 'resolved', requiredElements: ['black phone']
  };
  const incompleteScene = {
    id: 'scene_choice', beatId: beat.id, title: 'Choice', purpose: 'Show the decision',
    storyChange: 'She leaves the platform.', entryState: 'She faces the tracks.',
    exitState: 'She moves toward the exit.', objective: 'Choose a direction.', pressure: 'The train is arriving.',
    transitionIntent: 'end', shots: [{
      id: 'shot_choice', title: 'Walk away', purpose: 'Reveal the choice', durationMs: 30_000,
      subjectAction: 'She pockets the phone and walks right.', emotionalTarget: 'quiet resolve',
      performanceCue: 'One exhale.', continuityEntry: 'Phone in right hand.',
      continuityExit: 'Phone in right pocket.', transitionToNext: 'end'
    }]
  };
  const draft = await service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v3', expectedVersion: project.version,
    approved: false, directorOperation: 'manual', beats: [beat], scenes: [incompleteScene]
  }, alice);
  assert.equal(draft.activeStoryPlanVersionId, null);
  assert.equal(draft.status, 'planning');
  assert.equal(draft.storyPlanVersions.at(-1).filmReadiness.status, 'not_ready');

  await assert.rejects(service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v3', expectedVersion: draft.version,
    approved: true, directorOperation: 'manual', beats: [beat], scenes: [incompleteScene]
  }, alice), error => error.code === 'cinematic_story_plan_film_not_ready');

  const readyScene = structuredClone(incompleteScene);
  readyScene.shots[0].visibleMoment = 'She lowers the phone and turns toward the warm exit.';
  const approved = await service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v3', expectedVersion: draft.version,
    approved: true, directorOperation: 'manual', warningsAcknowledged: true,
    beats: [beat], scenes: [readyScene]
  }, alice);
  assert.equal(approved.storyPlanVersions.at(-1).filmReadiness.status, 'ready_with_warnings');
  assert.equal(approved.storyPlanVersions.at(-1).scriptPreview[0].visual, readyScene.shots[0].visibleMoment);
  assert.equal(approved.activeStoryPlanVersionId, approved.storyPlanVersions.at(-1).id);
});

test('dialogueReview persistence opts new plans into advisory timing without changing legacy approval', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject({ ...setup, durationSeconds: 20 }, alice);
  const input = {
    contractVersion: 'story-plan-v3', source: 'generated', spokenLanguage: 'en',
    beats: [{ id: 'beat', title: 'Choice', purpose: 'Show a decision', storyChange: 'She leaves.',
      cause: 'The train arrives.', consequence: 'She leaves the platform.' }],
    scenes: [{ id: 'scene', beatId: 'beat', title: 'Choice', purpose: 'Show a decision',
      storyChange: 'She leaves.', entryState: 'Waiting.', exitState: 'Leaving.',
      shots: Array.from({ length: 5 }, (_, index) => ({
        id: `shot_${index}`, title: 'Choice', purpose: 'Show the choice', durationMs: 4000,
        visibleMoment: 'A hand holds the ticket.', subjectAction: 'The hand folds the ticket.',
        emotionalTarget: 'resolve', continuityEntry: 'Unfolded ticket.', continuityExit: 'Folded ticket.',
        dialogueCues: index ? [] : [{ text: 'I have waited here every day hoping that you would return and tell me why you left.',
          offscreenVoiceRole: 'Narrator', speakerVisible: false, startOffsetMs: 2000, estimatedDurationMs: 7000 }]
      })) }]
  };
  const legacy = await service.saveStoryPlan(project.id, {
    ...input, approved: false, expectedVersion: project.version
  }, alice);
  const oldVersion = structuredClone(legacy.storyPlanVersions[0]);
  assert.equal(oldVersion.dialogueReview, undefined);
  assert.equal(oldVersion.filmReadiness.status, 'ready_with_warnings');
  await assert.rejects(service.saveStoryPlan(project.id, {
    ...input, approved: true, expectedVersion: legacy.version
  }, alice), error => error.code === 'cinematic_story_plan_warnings_acknowledgement_required');
  const review = { contractVersion: 'cinematic-dialogue-timing-v1',
    proposal: { status: 'needs_review' }, rounds: [{ round: 1, status: 'no_progress' }],
    final: { status: 'forged_ready', measured: true }, unexpected: 'discard' };
  const approved = await service.saveStoryPlan(project.id, {
    ...input, dialogueReview: review, approved: true, expectedVersion: legacy.version
  }, alice);
  const saved = approved.storyPlanVersions.at(-1);
  assert.equal(saved.status, 'approved');
  assert.equal(saved.warningsAcknowledged, false);
  assert.equal(saved.filmReadiness.status, 'ready');
  assert.equal(saved.dialogueReview.final.status, 'needs_review');
  assert.equal(saved.dialogueReview.final.measured, false);
  assert.equal(saved.dialogueReview.historySource, 'submitted_review');
  assert.equal(saved.dialogueReview.unexpected, undefined);
  assert.deepEqual(saved.dialogueReview.rounds, review.rounds);
  assert.deepEqual(saved.dialogueReview.final, saved.filmReadiness.dialogueAssessment);
  assert.deepEqual(approved.storyPlanVersions[0].filmReadiness, oldVersion.filmReadiness);
  assert.deepEqual((await service.getProject(project.id, alice)).storyPlanVersions.at(-1), saved);
  assert.equal(approved.scenes[0].shots[0].dialogueCues[0].text, input.scenes[0].shots[0].dialogueCues[0].text);

  const edited = structuredClone(input);
  Object.assign(edited.scenes[0].shots[0].dialogueCues[0], { text: 'Yes.', startOffsetMs: 0, estimatedDurationMs: 300 });
  const revised = await service.saveStoryPlan(project.id, {
    ...edited, dialogueReview: saved.dialogueReview, approved: false, expectedVersion: approved.version
  }, alice);
  const revisedAssessment = revised.storyPlanVersions.at(-1).dialogueReview.final;
  assert.ok(!revisedAssessment.findings.some(item => item.code === 'film_dialogue_estimated_overload'));
  assert.ok(revisedAssessment.shots[0].estimates[0].maximumMs < saved.dialogueReview.final.shots[0].estimates[0].maximumMs);
  assert.equal(revised.storyPlanVersions[1].dialogueReview.final.status, 'needs_review');
  edited.scenes[0].shots[0].dialogueCues[0].startOffsetMs = 4000;
  await assert.rejects(service.saveStoryPlan(project.id, {
    ...edited, dialogueReview: saved.dialogueReview, approved: true, expectedVersion: revised.version
  }, alice), error => ['cinematic_audio_cue_invalid', 'cinematic_story_plan_film_not_ready'].includes(error.code));
  await assert.rejects(service.saveStoryPlan(project.id, {
    ...input, dialogueReview: saved.dialogueReview, approved: true, expectedVersion: revised.version,
    directorFindings: [{ code: 'author_continuity_review', dimension: 'continuity', severity: 'warning',
      summary: 'Check the ticket handoff.', recommendation: 'Confirm continuity.' }]
  }, alice), error => error.code === 'cinematic_story_plan_warnings_acknowledgement_required');
});

test('Story Plan v2 rejects Cast and Look references outside Scene authority', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject({ ...setup, durationSeconds: 20 }, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version,
    assignmentId: 'cast_mira',
    characterProfileId: 'charprof_a',
    characterProfileVersionId: 'charver_a',
    displayName: 'Mira'
  }, alice);
  const withLook = await service.upsertWardrobeLook(project.id, 'cast_mira', {
    expectedVersion: cast.version,
    lookId: 'look_arrival',
    name: 'Arrival Look',
    mode: 'uploaded',
    assetIds: ['asset_front']
  }, alice);
  const beat = {
    id: 'beat_choice', title: 'Choice', type: 'decision',
    purpose: 'Force a decision', storyChange: 'Waiting becomes forward motion',
    sceneIds: ['scene_choice']
  };
  const scene = {
    id: 'scene_choice', beatId: beat.id, title: 'Choice',
    purpose: 'Show the decision', storyChange: 'Mira walks away', durationMs: 20_000,
    castAssignmentIds: ['cast_mira'], wardrobeLookIds: ['look_arrival'],
    shots: [{
      id: 'shot_choice', title: 'Walk away', purpose: 'Reveal the choice', durationMs: 20_000,
      castAssignmentIds: ['cast_mira'], wardrobeLookIds: ['look_unknown']
    }]
  };

  await assert.rejects(service.saveStoryPlan(withLook.id, {
    contractVersion: 'story-plan-v2', expectedVersion: withLook.version,
    approved: true, beats: [beat], scenes: [scene]
  }, alice), error => error.code === 'cinematic_story_plan_cast_authority_invalid');
});

test('Story Plan generation and v2 approval require an approved multi-view Look for required Cast', async t => {
  const storyPlanService = { generatePlan: async () => ({ proposalId: 'proposal_ready' }) };
  const lookService = {
    resolveApprovedVersion: async () => ({
      look: { id: 'charlook_station', name: 'Station Look', sourceCharacterProfileVersionId: 'charver_a' },
      version: {
        id: 'charlookver_station_1',
        approvedViewAssets: {
          front: { assetId: 'ast_front', contentHash: 'hash_front' },
          side: { assetId: 'ast_side', contentHash: 'hash_side' },
          back: { assetId: 'ast_back', contentHash: 'hash_back' }
        }
      }
    })
  };
  const { directory, service } = await fixture({ storyPlanService, lookService });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject({
    ...setup,
    castPlanningMode: 'solo',
    storyRoleSlots: [{ id: 'role_lead', label: 'Lead', importance: 'required', storyFunction: 'Makes the choice', relationshipHint: '' }]
  }, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version, assignmentId: 'cast_mira',
    characterProfileId: 'charprof_a', characterProfileVersionId: 'charver_a',
    displayName: 'Mira', storyRole: 'Lead', storyRoleSlotId: 'role_lead'
  }, alice);

  await assert.rejects(
    service.generateStoryPlan(project.id, {}, alice),
    error => error.code === 'cinematic_required_cast_look_incomplete'
      && error.details.unreadyRoleIds.includes('role_lead')
  );
  await assert.rejects(service.saveStoryPlan(project.id, {
    contractVersion: 'story-plan-v2', expectedVersion: cast.version, approved: true,
    beats: [{ id: 'beat_choice', title: 'Choice', purpose: 'Force a choice', storyChange: 'Waiting becomes action', sceneIds: ['scene_choice'] }],
    scenes: [{
      id: 'scene_choice', beatId: 'beat_choice', title: 'Choice', purpose: 'Show the choice',
      storyChange: 'Mira leaves', castAssignmentIds: ['cast_mira'], durationMs: 30_000,
      shots: [{ id: 'shot_choice', title: 'Leave', purpose: 'Reveal the choice', durationMs: 30_000, castAssignmentIds: ['cast_mira'] }]
    }]
  }, alice), error => error.code === 'cinematic_required_cast_look_incomplete');

  await service.upsertWardrobeLook(project.id, 'cast_mira', {
    expectedVersion: cast.version, lookId: 'cinelook_station', name: 'Station Look',
    mode: 'character_look', characterLookId: 'charlook_station',
    characterLookVersionId: 'charlookver_station_1', coverage: 'multi_view', locked: true
  }, alice);
  assert.deepEqual(await service.generateStoryPlan(project.id, {}, alice), { proposalId: 'proposal_ready' });
});

test('Storyboard generation context resolves only actor-owned Look and prior approved Shot references', async t => {
  const assetRepository = {
    findByIdForOwner: async (assetId, ownerUserId) => ownerUserId === alice.userId
      ? { id: assetId, ownerUserId, status: 'active', publicUrl: `/outputs/${assetId}.webp` }
      : null
  };
  const { directory, service } = await fixture({ assetRepository });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const cast = await service.upsertCastAssignment(project.id, {
    expectedVersion: project.version, assignmentId: 'cast_mira',
    characterProfileId: 'charprof_a', characterProfileVersionId: 'charver_a', displayName: 'Mira'
  }, alice);
  const withLook = await service.upsertWardrobeLook(project.id, 'cast_mira', {
    expectedVersion: cast.version, lookId: 'look_arrival', name: 'Arrival Look',
    mode: 'uploaded', assetIds: ['asset_front'], locked: true
  }, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: withLook.version,
    scenes: [{
      id: 'scene_a', title: 'Scene A', castAssignmentIds: ['cast_mira'], wardrobeLookIds: ['look_arrival'],
      shots: [
        {
          id: 'shot_a', title: 'A', durationMs: 2000,
          visibleMoment: 'Mira waits beneath the clock.', subjectAction: 'She checks the platform.',
          emotionalTarget: 'watchful', castAssignmentIds: ['cast_mira'], wardrobeLookIds: ['look_arrival']
        },
        {
          id: 'shot_b', title: 'B', durationMs: 2000,
          visibleMoment: 'Mira turns away from the tracks.', subjectAction: 'She pockets the phone.',
          emotionalTarget: 'resolved', castAssignmentIds: ['cast_mira'], wardrobeLookIds: ['look_arrival']
        }
      ]
    }]
  }, alice);
  await service.approveStoryboardSource(project.id, 'shot_a', {
    expectedVersion: planned.version, expectedShotVersion: 1,
    jobId: 'job_storyboard_a1', idempotencyKey: 'approve-context-a1'
  }, alice);
  const current = await service.getProject(project.id, alice);
  const context = await service.getStoryboardGenerationContext(project.id, 'scene_a', 'shot_b', alice);
  assert.equal(context.projectVersion, current.version);
  assert.equal(context.characterProfileContext.characterProfileId, 'charprof_a');
  assert.equal(context.references.outfit_front, '/outputs/asset_front.webp');
  assert.equal(context.references.style_reference, '/outputs/job_storyboard_a1.jpg');
  assert.equal(context.continuitySource.shotId, 'shot_a');
  assert.equal(context.keyframeContract.shotId, 'shot_b');
  assert.match(context.keyframeContract.providerIndependentPrompt, /Mira turns away from the tracks/i);
  assert.equal(context.generationEligible, true);
});

test('Storyboard batch registers resumable Shot attempts before approval and reuses the attempt on approval', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: project.version,
    approved: true,
    scenes: [{
      id: 'scene_batch', title: 'Batch Scene', shots: [
        {
          id: 'shot_batch_a', title: 'A', durationMs: 2000,
          visibleMoment: 'Nara stands at the counter.', subjectAction: 'Nara holds the CLOSED sign.',
          emotionalTarget: 'restrained uncertainty'
        },
        {
          id: 'shot_batch_b', title: 'B', durationMs: 2000,
          visibleMoment: 'Nara looks toward the switch.', subjectAction: 'Nara steadies one hand.',
          emotionalTarget: 'quiet resolve'
        }
      ]
    }]
  }, alice);
  const batchContextA = await service.getStoryboardGenerationContext(
    project.id, 'scene_batch', 'shot_batch_a', alice
  );
  const batchContextB = await service.getStoryboardGenerationContext(
    project.id, 'scene_batch', 'shot_batch_b', alice
  );
  const registered = await service.registerStoryboardBatchAttempts(project.id, {
    batchId: 'ggrp_storyboard_batch',
    expectedVersion: planned.version,
    children: [
      { jobId: 'job_batch_a', sceneId: 'scene_batch', shotId: 'shot_batch_a', expectedShotVersion: 1, estimateId: 'est_a', metadata: { keyframeContractFingerprint: batchContextA.keyframeContract.sourceFingerprint } },
      { jobId: 'job_batch_b', sceneId: 'scene_batch', shotId: 'shot_batch_b', expectedShotVersion: 1, estimateId: 'est_b', metadata: { keyframeContractFingerprint: batchContextB.keyframeContract.sourceFingerprint } }
    ]
  }, alice);
  assert.equal(registered.generationAttempts.length, 2);
  assert.deepEqual(registered.generationAttempts.map(item => item.generationJobId), ['job_batch_a', 'job_batch_b']);
  assert.equal(registered.scenes[0].shots[0].storyboardStatus, 'generating');
  assert.equal(registered.status, 'planned');

  const replay = await service.registerStoryboardBatchAttempts(project.id, {
    batchId: 'ggrp_storyboard_batch',
    expectedVersion: planned.version,
    children: [
      { jobId: 'job_batch_a', sceneId: 'scene_batch', shotId: 'shot_batch_a', expectedShotVersion: 1 },
      { jobId: 'job_batch_b', sceneId: 'scene_batch', shotId: 'shot_batch_b', expectedShotVersion: 1 }
    ]
  }, alice);
  assert.equal(replay.generationAttempts.length, 2);

  const firstApproval = await service.approveStoryboardSource(project.id, 'shot_batch_a', {
    expectedVersion: registered.version,
    expectedShotVersion: 1,
    jobId: 'job_batch_a',
    idempotencyKey: 'approve-batch-a'
  }, alice);
  assert.equal(firstApproval.generationEligible, true);
  const approved = await service.getProject(project.id, alice);
  assert.equal(approved.generationAttempts.length, 2);
  assert.equal(approved.generationAttempts.find(item => item.generationJobId === 'job_batch_a').status, 'approved');
  assert.equal(approved.status, 'planned');

  const secondApproval = await service.approveStoryboardSource(project.id, 'shot_batch_b', {
    expectedVersion: firstApproval.projectVersion, expectedShotVersion: 1,
    jobId: 'job_batch_b', idempotencyKey: 'approve-batch-b'
  }, alice);
  assert.equal(secondApproval.generationEligible, true);
  const ready = await service.getProject(project.id, alice);
  assert.equal(ready.status, 'storyboard_ready');

  const replacementQueued = await service.registerStoryboardBatchAttempts(project.id, {
    batchId: 'ggrp_storyboard_replacement',
    expectedVersion: ready.version,
    children: [{
      jobId: 'job_batch_a_replacement', sceneId: 'scene_batch', shotId: 'shot_batch_a',
      expectedShotVersion: ready.scenes[0].shots[0].version
    }]
  }, alice);
  const replacementAttempt = replacementQueued.generationAttempts.find(item => (
    item.generationJobId === 'job_batch_a_replacement'
  ));
  assert.equal(replacementQueued.status, 'storyboard_ready');
  assert.equal(
    replacementQueued.scenes[0].shots[0].approvedStoryboardSource.sourceFingerprint,
    ready.scenes[0].shots[0].approvedStoryboardSource.sourceFingerprint
  );
  assert.equal(
    replacementAttempt.replacementOfSourceFingerprint,
    ready.scenes[0].shots[0].approvedStoryboardSource.sourceFingerprint
  );
});

test('Cinematic repository maps legacy storyboarding status to planned', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const projectsFile = path.join(directory, 'projects.json');
  const data = JSON.parse(await fs.readFile(projectsFile, 'utf8'));
  data.projects[0].status = 'storyboarding';
  await fs.writeFile(projectsFile, JSON.stringify(data, null, 2));

  const recovered = await service.getProject(project.id, alice);
  assert.equal(recovered.status, 'planned');
});

test('uploaded opening frames are approved by asset ID and replacements retain separate attempts', async t => {
  const {directory, service} = await fixture({storyboardAssetService: {
    async approveSceneUpload(assetId, actor) {
      assert.equal(actor.userId, alice.userId);
      return {assetId, assetVersionId:assetId, sourceFingerprint:'hash_'+assetId, sourceJobId:null,
        imageUrl:'/outputs/'+assetId+'.jpg', thumbnailUrl:'/outputs/'+assetId+'.jpg'};
    }
  }});
  t.after(() => fs.rm(directory, {recursive:true, force:true}));
  const project = await service.createProject(setup, alice);
  await service.saveStoryPlan(project.id, {expectedVersion:project.version, approved:true, scenes:[
    {id:'scene', title:'Scene', shots:[{id:'shot', title:'Shot', durationMs:2000, subjectAction:'Look up'}]}
  ]}, alice);
  for (const assetId of ['opening-first', 'opening-next']) {
    const current = await service.getProject(project.id, alice);
    await service.approveStoryboardSource(project.id, 'shot', {expectedVersion:current.version,
      expectedShotVersion:current.scenes[0].shots[0].version || 1, sourceType:'uploaded_reference',
      assetId, idempotencyKey:'approve-'+assetId}, alice);
  }
  const current = await service.getProject(project.id, alice);
  assert.equal(current.scenes[0].shots[0].approvedStoryboardSource.assetId, 'opening-next');
  assert.deepEqual(current.generationAttempts.map(item=>[item.sourceKind,item.status]),
    [['uploaded_reference','superseded'],['uploaded_reference','approved']]);
});

test('Storyboard source approval is idempotent and replacement stales only dependent work', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: 1,
    approved: true,
    scenes: [{
      id: 'scene_a', title: 'Scene A', shots: [
        {
          id: 'shot_a', title: 'A', durationMs: 2000,
          visibleMoment: 'Nara holds at the doorway.', subjectAction: 'Nara takes one restrained step.',
          emotionalTarget: 'hesitant'
        },
        {
          id: 'shot_b', title: 'B', durationMs: 2000,
          visibleMoment: 'Nara looks back into the cafe.', subjectAction: 'Nara turns her gaze.',
          emotionalTarget: 'quietly resolved'
        }
      ]
    }]
  }, alice);
  const first = await service.approveStoryboardSource(project.id, 'shot_a', {
    expectedVersion: planned.version,
    expectedShotVersion: 1,
    jobId: 'job_storyboard_a1',
    idempotencyKey: 'approve-a1'
  }, alice);
  assert.equal(first.generationEligible, true);
  const replay = await service.approveStoryboardSource(project.id, 'shot_a', {
    expectedVersion: 1,
    expectedShotVersion: 1,
    jobId: 'job_storyboard_a1',
    idempotencyKey: 'approve-a1'
  }, alice);
  assert.deepEqual(replay, first);

  await service.repository.mutateForActor(project.id, alice, draft => {
    draft.generationAttempts.push({
      id: 'video_a1', shotId: 'shot_a', operation: 'cinematic_draft_clip',
      status: 'approved', sourceFingerprint: 'fingerprint_job_storyboard_a1'
    }, {
      id: 'video_b1', shotId: 'shot_b', operation: 'cinematic_draft_clip',
      status: 'approved', sourceFingerprint: 'fingerprint_job_storyboard_b1'
    });
    draft.timelineVersions.push({
      id: 'timeline_1', status: 'approved', entries: [
        { shotId: 'shot_a', sourceFingerprint: 'fingerprint_job_storyboard_a1' },
        { shotId: 'shot_b', sourceFingerprint: 'fingerprint_job_storyboard_b1' }
      ]
    });
    return draft;
  });
  const current = await service.getProject(project.id, alice);
  const replaced = await service.approveStoryboardSource(project.id, 'shot_a', {
    expectedVersion: current.version,
    expectedShotVersion: 2,
    jobId: 'job_storyboard_a2',
    idempotencyKey: 'approve-a2'
  }, alice);
  assert.equal(replaced.videoAttempts[0].downstreamSourceStatus, 'source_changed');
  const stored = await service.getProject(project.id, alice);
  assert.equal(stored.generationAttempts.find(item => item.id === 'video_a1').downstreamSourceStatus, 'source_changed');
  assert.equal(stored.generationAttempts.find(item => item.id === 'video_b1').downstreamSourceStatus, undefined);
  assert.equal(stored.generationAttempts.find(item => item.generationJobId === 'job_storyboard_a1').status, 'superseded');
  assert.equal(stored.generationAttempts.find(item => item.generationJobId === 'job_storyboard_a2').status, 'approved');
  assert.equal(stored.timelineVersions[0].entries[0].downstreamSourceStatus, 'source_changed');
  assert.equal(stored.timelineVersions[0].entries[1].downstreamSourceStatus, undefined);
});

test('action duration estimate overflow allows Produce context without rewriting the Project', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const created = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(created.id, {
    expectedVersion: created.version,
    scenes: [{ id: 'scene_a', title: 'A', shots: [{
      id: 'shot_a', title: 'A', durationMs: 4000, estimatedActionDurationMs: 5000,
      visibleMoment: 'The visitor stands at the door.', subjectAction: 'The visitor takes one step.',
      emotionalTarget: 'hesitant'
    }] }]
  }, alice);
  await service.approveStoryboardSource(created.id, 'shot_a', {
    expectedVersion: planned.version, expectedShotVersion: 1,
    jobId: 'job_timing_source', idempotencyKey: 'approve-timing-source'
  }, alice);
  const before = await service.getProject(created.id, alice);
  const context = await service.getProduceShotContext(created.id, 'scene_a', 'shot_a', alice);
  assert.equal(context.generationEligible, true);
  assert.equal(context.blockingReason, null);
  assert.equal(context.videoPacket.findings.find(item => item.code === 'cinematic_video_action_overflow')?.severity, 'warning');
  assert.deepEqual(context.videoPacket.timing, { plannedDurationMs: 4000, estimatedActionDurationMs: 5000 });
  assert.deepEqual(await service.getProject(created.id, alice), before);
});

test('Produce context blocks a Shot without an approved immutable Storyboard source', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: 1,
    scenes: [{ id: 'scene_a', title: 'A', transitionIntent: 'cut on movement', shots: [{
      id: 'shot_a', title: 'A', durationMs: 1000,
      visibleMoment: 'Nara looks toward the door.', subjectAction: 'She takes one step.',
      emotionalTarget: 'resolved', performanceCue: 'A quiet exhale.',
      continuityEntry: 'Feet planted.', continuityExit: 'Right foot forward.',
      transitionToNext: 'cut on the step', dialogueCues: [{
        speakerCastAssignmentId: '', offscreenVoiceRole: 'father', text: 'Tomorrow.', delivery: 'memory',
        startOffsetMs: 0, estimatedDurationMs: 500, speakerVisible: false
      }], audioCues: [{ kind: 'ambience', source: 'rain', description: 'Soft rain', startOffsetMs: 0, durationMs: 1000 }]
    }] }]
  }, alice);
  const context = await service.getProduceShotContext(planned.id, 'scene_a', 'shot_a', alice);
  assert.equal(context.generationEligible, false);
  assert.equal(context.blockingReason, 'cinematic_storyboard_source_required');
  assert.equal(context.directingContract.visibleMoment, 'Nara looks toward the door.');
  assert.equal(context.directingContract.dialogueCues[0].text, 'Tomorrow.');
  assert.equal(context.directingContract.audioCues[0].description, 'Soft rain');
});

test('Produce context refreshes a stale Seedream Pro compatibility snapshot from the current catalog', async t => {
  const generatedAt = new Date().toISOString();
  const storyboardAssetService = {
    approveGenerationResult: async ({ jobId }) => ({
      assetId: `ast_${jobId}`,
      assetVersionId: `astver_${jobId}`,
      sourceJobId: jobId,
      imageUrl: `/outputs/${jobId}.png`,
      thumbnailUrl: `/outputs/${jobId}.webp`,
      contentHash: `hash_${jobId}`,
      sourceFingerprint: `fingerprint_${jobId}`,
      providerOutputProvenance: {
        kind: 'provider_generated_image', providerId: 'modelark',
        requestedModelId: 'dola-seedream-5-0-pro-260628',
        resolvedModelId: 'dola-seedream-5-0-pro-260628',
        providerRequestId: 'request_pro', credentialScope: 'modelark:test:shared',
        generatedAt, responseFormat: 'b64_json', originalBytesPreserved: true
      },
      videoCompatibility: {
        targetId: 'modelark-seedance-2', status: 'not_qualified',
        reasonCode: 'source_model_not_qualified', sourceProviderId: 'modelark',
        sourceModelId: 'dola-seedream-5-0-pro-260628', generatedAt,
        validUntil: null, originalBytesPreserved: true
      },
      approvedAt: generatedAt
    })
  };
  const { directory, service } = await fixture({ storyboardAssetService });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: project.version,
    scenes: [{ id: 'scene_a', title: 'A', shots: [{
      id: 'shot_a', title: 'A', durationMs: 4000, subjectAction: 'Nara stands still.'
    }] }]
  }, alice);
  await service.approveStoryboardSource(project.id, 'shot_a', {
    expectedVersion: planned.version,
    expectedShotVersion: planned.scenes[0].shots[0].version,
    jobId: 'job_seedream_pro',
    idempotencyKey: 'approve-seedream-pro'
  }, alice);

  const stored = await service.getProject(project.id, alice);
  const context = await service.getProduceShotContext(project.id, 'scene_a', 'shot_a', alice);

  assert.equal(stored.scenes[0].shots[0].approvedStoryboardSource.videoCompatibility.status, 'not_qualified');
  assert.equal(context.approvedStoryboardSource.videoCompatibility.status, 'eligible_internal_testing');
  assert.equal(context.approvedStoryboardSource.videoCompatibility.reasonCode, null);
});

test('Cinematic video attempt uses the approved Storyboard source and can be approved only after capture', async t => {
  const calls = [];
  let billingStatus = 'captured';
  const outputAsset = {
    id: 'video_asset_1', publicUrl: '/outputs/cinematic/clip.mp4', posterUrl: null,
    technicalProbe: { status: 'passed', durationSeconds: 4, width: 720, height: 1280, fps: 24 }
  };
  const videoGenerationService = {
    async quote(request, actor, workflow) {
      calls.push(['quote', request, actor, workflow]);
      return { estimate: { estimateId: 'vest_cinematic', estimatedCredits: 40 }, account: { availableCredits: 100, canAfford: true } };
    },
    async submit(request, actor, workflow) {
      calls.push(['submit', request, actor, workflow]);
      return {
        id: 'videotask_cinematic', status: 'provider_queued', providerId: request.providerId,
        modelId: request.modelId, providerTaskId: 'provider_task_1', reservationId: 'rsv_cinematic',
        qualificationAuthorizationId: 'vqual_cinematic', billingStatus: 'qualification_no_charge',
        developmentPocUnverified: true, developmentPocCredits: 1,
        developmentPocWarningCode: 'video_model_unverified_development_poc',
        estimateId: request.estimateId
      };
    },
    async getAndPoll() {
      return { id: 'videotask_cinematic', status: 'completed', billingStatus, outputAsset };
    }
  };
  const { directory, service } = await fixture({ videoGenerationService });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const created = await service.createProject(setup, alice);
  const casted = await service.upsertCastAssignment(created.id, {
    expectedVersion: created.version,
    assignmentId: 'cast_video_nara',
    characterProfileId: 'charprof_nara',
    characterProfileVersionId: 'charver_nara',
    displayName: 'Nara',
    storyRole: 'Nara',
    storyImportance: 'protagonist'
  }, alice);
  const planned = await service.saveStoryPlan(created.id, {
    expectedVersion: casted.version,
    scenes: [{ id: 'scene_a', title: 'A', shots: [{
      id: 'shot_a', title: 'A', durationMs: 4000, prompt: 'Slow push in.',
      visibleMoment: 'Nara holds at the doorway.', subjectAction: 'Nara takes one restrained step.',
      emotionalTarget: 'quietly resolved', continuityExit: 'Nara settles beyond the threshold.',
      castAssignmentIds: ['cast_video_nara']
    }] }]
  }, alice);
  await service.approveStoryboardSource(created.id, 'shot_a', {
    expectedVersion: planned.version, expectedShotVersion: 1,
    jobId: 'job_storyboard_video', idempotencyKey: 'approve-video-source'
  }, alice);
  const approved = await service.getProject(created.id, alice);
  const shot = approved.scenes[0].shots[0];
  const produceContext = await service.getProduceShotContext(created.id, 'scene_a', 'shot_a', alice);
  const replayedProduceContext = await service.getProduceShotContext(created.id, 'scene_a', 'shot_a', alice);
  assert.equal(produceContext.videoPacket.providerIndependentPrompt, replayedProduceContext.videoPacket.providerIndependentPrompt);
  const input = {
    expectedVersion: approved.version, expectedShotVersion: shot.version,
    sourceFingerprint: shot.approvedStoryboardSource.sourceFingerprint,
    videoPacketFingerprint: produceContext.videoPacket.packetFingerprint,
    providerId: 'modelark', modelId: 'seedance-test', prompt: produceContext.videoPacket.providerIndependentPrompt,
    aspectRatio: '9:16', resolution: '720p', durationSeconds: 4, audioMode: 'none'
  };
  const quote = await service.quoteVideoAttempt(created.id, 'scene_a', 'shot_a', input, alice);
  assert.equal(quote.sourceFingerprint, shot.approvedStoryboardSource.sourceFingerprint);
  assert.equal(calls[0][1].operation, 'image_to_video');
  assert.equal(calls[0][1].commercialOperation, 'cinematic_draft_clip');
  assert.equal(calls[0][1].inputMode, 'image_to_video');
  assert.equal(calls[0][1].referenceContainsPerson, true);
  assert.equal(calls[0][1].plannedDurationSeconds, 4);
  assert.equal(calls[0][1].referenceImageUrl, shot.approvedStoryboardSource.imageUrl);
  assert.deepEqual(calls[0][1].references, [{
    role: 'first_frame',
    assetId: shot.approvedStoryboardSource.assetId,
    assetVersionId: shot.approvedStoryboardSource.assetVersionId,
    sourceFingerprint: shot.approvedStoryboardSource.sourceFingerprint,
    referenceImageUrl: shot.approvedStoryboardSource.imageUrl
  }]);
  const submitted = await service.createVideoAttempt(created.id, 'scene_a', 'shot_a', {
    ...input, estimateId: quote.estimate.estimateId, idempotencyKey: 'cinematic-attempt-one'
  }, alice);
  assert.equal(submitted.task.id, 'videotask_cinematic');
  assert.equal(calls[1][3].generationMode, 'cinematic_video');
  assert.equal(calls[1][3].shotId, 'shot_a');
  const afterSubmit = await service.getProject(created.id, alice);
  const storedAttempt = afterSubmit.generationAttempts.find(item => item.id === submitted.attemptId);
  assert.equal(storedAttempt.qualificationAuthorizationId, 'vqual_cinematic');
  assert.equal(storedAttempt.settlementStatus, 'qualification_no_charge');
  assert.equal(storedAttempt.developmentPocUnverified, true);
  assert.equal(storedAttempt.developmentPocCredits, 1);
  const passingProbe = outputAsset.technicalProbe;
  delete outputAsset.technicalProbe;
  await assert.rejects(
    service.approveVideoAttempt(
      created.id, 'scene_a', 'shot_a', submitted.attemptId,
      { expectedVersion: afterSubmit.version }, alice
    ),
    error => error.code === 'cinematic_video_probe_required' && error.statusCode === 409
  );
  outputAsset.technicalProbe = passingProbe;
  const context = await service.approveVideoAttempt(
    created.id, 'scene_a', 'shot_a', submitted.attemptId,
    { expectedVersion: afterSubmit.version }, alice
  );
  assert.equal(context.videoAttempts[0].status, 'approved');
  const stored = await service.getProject(created.id, alice);
  assert.equal(stored.scenes[0].shots[0].approvedVideoAttemptId, submitted.attemptId);
  assert.equal(stored.generationAttempts.find(item => item.id === submitted.attemptId).outputAsset.publicUrl, outputAsset.publicUrl);
  assert.equal(stored.generationAttempts.find(item => item.id === submitted.attemptId).downstreamSourceStatus, 'current');
  assert.equal(stored.generationAttempts.find(item => item.id === submitted.attemptId).downstreamSourceStatus, 'current');
  billingStatus = 'qualification_no_charge';
  const qualificationContext = await service.approveVideoAttempt(
    created.id, 'scene_a', 'shot_a', submitted.attemptId,
    { expectedVersion: stored.version }, alice
  );
  assert.equal(qualificationContext.videoAttempts[0].settlementStatus, 'qualification_no_charge');
  const withSecondTake = await service.repository.mutateForActor(created.id, alice, draft => {
    const first = draft.generationAttempts.find(item => item.id === submitted.attemptId);
    draft.generationAttempts.push({ ...structuredClone(first), id: 'second_take', status: 'completed', reviewDecision: null });
    draft.timelineVersions = [{ id: 'timeline', status: 'approved', exportEligible: true, entries: [{ shotId: 'shot_a', videoAttemptId: first.id }] }];
    draft.version += 1; return draft;
  });
  await service.approveVideoAttempt(created.id, 'scene_a', 'shot_a', 'second_take', { expectedVersion: withSecondTake.version }, alice);
  const selectedSecond = await service.getProject(created.id, alice);
  assert.equal(selectedSecond.scenes[0].shots[0].approvedVideoAttemptId, 'second_take');
  assert.equal(selectedSecond.timelineVersions[0].exportEligible, false);
  assert.equal(selectedSecond.generationAttempts.find(item => item.id === submitted.attemptId).status, 'superseded');
  await service.approveVideoAttempt(created.id, 'scene_a', 'shot_a', submitted.attemptId, { expectedVersion: selectedSecond.version }, alice);
  const restoredFirst = await service.getProject(created.id, alice);
  assert.equal(restoredFirst.scenes[0].shots[0].approvedVideoAttemptId, submitted.attemptId);
  assert.equal(restoredFirst.generationAttempts.find(item => item.id === 'second_take').status, 'superseded');
  for (const seconds of [2, 8]) {
    const takeQuote = await service.quoteVideoAttempt(created.id, 'scene_a', 'shot_a', {
      ...input, expectedVersion: restoredFirst.version, durationSeconds: seconds
    }, alice);
    assert.equal(calls.at(-1)[1].plannedDurationSeconds, seconds);
    assert.equal(calls.at(-1)[1].durationSeconds, seconds);
    assert.equal(takeQuote.usableRange.usableDurationMs, seconds * 1000);
    assert.equal(takeQuote.usableRange.trimOutMs, seconds * 1000);
    assert.match(takeQuote.renderedPrompt, new RegExp(`Duration: ${seconds}\\.000s`));
  }
  assert.equal((await service.getProject(created.id, alice)).scenes[0].shots[0].durationMs, 4000);
});

test('duration-only Take override requires explicit matching confirmation and records the decision', async t => {
  const task = { id: 'videotask_duration_override', status: 'completed', billingStatus: 'captured',
    durationSeconds: 4, outputAsset: { id: 'asset_duration_override', publicUrl: '/clip.mp4',
      technicalProbe: { status: 'passed' } } };
  const { directory, service } = await fixture({
    providerTaskRepository: { findManyForActor: async () => [task] },
    videoGenerationService: { getAndPoll: async () => task }
  });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const created = await service.createProject(setup, alice);
  const casted = await service.upsertCastAssignment(created.id, {
    expectedVersion: created.version, assignmentId: 'cast_video_nara', characterProfileId: 'charprof_nara',
    characterProfileVersionId: 'charver_nara', displayName: 'Nara', storyRole: 'Nara', storyImportance: 'protagonist'
  }, alice);
  const planned = await service.saveStoryPlan(created.id, { expectedVersion: casted.version,
    scenes: [{ id: 'scene_a', title: 'A', shots: [{ id: 'shot_a', title: 'A', durationMs: 4000,
      prompt: 'Slow push in.', visibleMoment: 'Nara holds at the doorway.',
      subjectAction: 'Nara takes one restrained step.', emotionalTarget: 'quietly resolved',
      castAssignmentIds: ['cast_video_nara'] }] }]
  }, alice);
  await service.approveStoryboardSource(created.id, 'shot_a', {
    expectedVersion: planned.version, expectedShotVersion: 1,
    jobId: 'job_duration_source', idempotencyKey: 'approve-duration-source'
  }, alice);
  const approved = await service.getProject(created.id, alice);
  const shot = approved.scenes[0].shots[0];
  const original = await service.getProduceShotContext(created.id, 'scene_a', 'shot_a', alice);
  const sourceAttempt = approved.generationAttempts.find(item => item.id === shot.approvedStoryboardAttemptId);
  const withTake = await service.repository.mutateForActor(created.id, alice, draft => {
    draft.generationAttempts.push({ id: 'take_duration', sceneId: 'scene_a', shotId: 'shot_a',
      operation: 'cinematic_draft_clip', status: 'provider_queued', generationJobId: task.id,
      referenceMode: original.referenceMode,
      sourceFingerprint: shot.approvedStoryboardSource.sourceFingerprint,
      keyframeContractFingerprint: sourceAttempt.keyframeContractFingerprint,
      videoPacketFingerprint: original.videoPacket.packetFingerprint,
      createdAt: new Date(Date.now() + 1000).toISOString(), downstreamSourceStatus: 'packet_changed' });
    draft.scenes[0].shots[0].durationMs = 8000;
    draft.scenes[0].shots[0].estimatedActionDurationMs = 4000;
    draft.scenes[0].shots[0].videoReferenceMode = original.referenceMode;
    draft.version += 1;
    return draft;
  });
  const context = await service.getProduceShotContext(created.id, 'scene_a', 'shot_a', alice);
  assert.equal(context.videoAttempts.find(item => item.id === 'take_duration').approvalReason, 'duration_override_available');
  await assert.rejects(service.approveVideoAttempt(created.id, 'scene_a', 'shot_a', 'take_duration',
    { expectedVersion: withTake.version }, alice), { code: 'cinematic_video_manual_override_required' });
  await assert.rejects(service.approveVideoAttempt(created.id, 'scene_a', 'shot_a', 'take_duration',
    { expectedVersion: withTake.version, manualOverride: { kind: 'planned_duration', submittedDurationMs: 4000, currentDurationMs: 6000 } }, alice),
    { code: 'cinematic_video_manual_override_required' });
  await assert.rejects(service.approveVideoAttempt(created.id, 'scene_a', 'shot_a', 'take_duration',
    { expectedVersion: withTake.version - 1, manualOverride: { kind: 'planned_duration', submittedDurationMs: 4000, currentDurationMs: 8000 } }, alice),
    { code: 'cinematic_version_conflict' });
  await assert.rejects(service.approveVideoAttempt(created.id, 'scene_a', 'shot_a', 'take_duration',
    { expectedVersion: withTake.version - 1, manualOverride: { kind: 'planned_duration', submittedDurationMs: 4000, currentDurationMs: 8000 } }, alice),
    { code: 'cinematic_version_conflict' });
  await service.approveVideoAttempt(created.id, 'scene_a', 'shot_a', 'take_duration', {
    expectedVersion: withTake.version,
    manualOverride: { kind: 'planned_duration', submittedDurationMs: 4000, currentDurationMs: 8000 }
  }, alice);
  const selected = await service.getProject(created.id, alice);
  assert.equal(selected.scenes[0].shots[0].approvedVideoAttemptId, 'take_duration');
  const take = selected.generationAttempts.find(item => item.id === 'take_duration');
  assert.equal(take.downstreamSourceStatus, 'current');
  assert.equal(take.approvalOverride.approvedByUserId, alice.userId);
  assert.equal(take.approvalOverride.submittedDurationMs, 4000);
  assert.equal(take.approvalOverride.currentDurationMs, 8000);
  const selectedContext = await service.getProduceShotContext(created.id, 'scene_a', 'shot_a', alice);
  assert.equal(selectedContext.videoAttempts.find(item => item.id === 'take_duration').approvalReason, 'ready');
});

test('Cinematic video quote rejects stale Storyboard and video-packet lineage before pricing', async t => {
  let quoteCalls = 0;
  const { directory, service } = await fixture({
    videoGenerationService: {
      getCatalog: () => ({ models: [] }),
      async quote() { quoteCalls += 1; throw new Error('must not price stale source'); }
    }
  });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const created = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(created.id, {
    expectedVersion: created.version,
    scenes: [{ id: 'scene_a', title: 'A', shots: [{
      id: 'shot_a', title: 'A', durationMs: 4000, prompt: 'Hold.',
      visibleMoment: 'Nara pauses at the doorway.', subjectAction: 'Nara steadies her hand.',
      emotionalTarget: 'hesitant'
    }] }]
  }, alice);
  await service.approveStoryboardSource(created.id, 'shot_a', {
    expectedVersion: planned.version, expectedShotVersion: 1,
    jobId: 'job_storyboard_stale', idempotencyKey: 'approve-stale-source'
  }, alice);
  const approved = await service.getProject(created.id, alice);
  const shot = approved.scenes[0].shots[0];
  const context = await service.getProduceShotContext(created.id, 'scene_a', 'shot_a', alice);
  await assert.rejects(
    service.quoteVideoAttempt(created.id, 'scene_a', 'shot_a', {
      expectedVersion: approved.version,
      expectedShotVersion: shot.version,
      sourceFingerprint: shot.approvedStoryboardSource.sourceFingerprint,
      videoPacketFingerprint: 'stale_video_packet',
      providerId: 'modelark', modelId: 'seedance-test', prompt: context.videoPacket.providerIndependentPrompt,
      aspectRatio: '9:16', resolution: '720p', durationSeconds: 4, audioMode: 'none'
    }, alice),
    error => error.code === 'cinematic_video_packet_changed' && error.statusCode === 409
  );
  await assert.rejects(
    service.quoteVideoAttempt(created.id, 'scene_a', 'shot_a', {
      expectedVersion: approved.version,
      expectedShotVersion: shot.version,
      sourceFingerprint: shot.approvedStoryboardSource.sourceFingerprint,
      videoPacketFingerprint: context.videoPacket.packetFingerprint,
      providerId: 'modelark', modelId: 'seedance-test', prompt: 'browser override',
      aspectRatio: '9:16', resolution: '720p', durationSeconds: 4, audioMode: 'none'
    }, alice),
    error => error.code === 'cinematic_video_prompt_authority_mismatch' && error.statusCode === 409
  );
  await assert.rejects(
    service.quoteVideoAttempt(created.id, 'scene_a', 'shot_a', {
      expectedVersion: approved.version,
      expectedShotVersion: shot.version,
      sourceFingerprint: 'fingerprint_old',
      videoPacketFingerprint: context.videoPacket.packetFingerprint,
      providerId: 'modelark', modelId: 'seedance-test', prompt: 'Hold.',
      aspectRatio: '9:16', resolution: '720p', durationSeconds: 4, audioMode: 'none'
    }, alice),
    error => error.code === 'cinematic_storyboard_source_changed' && error.statusCode === 409
  );
  assert.equal(quoteCalls, 0);
});

test('Shot direction edits retain media and stale only that Shot while reorder preserves identity', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: 1,
    scenes: [{ id: 'scene_a', title: 'A', shots: [
      { id: 'shot_a', title: 'A', durationMs: 1000, prompt: 'First direction' },
      { id: 'shot_b', title: 'B', durationMs: 2000, prompt: 'Second direction' }
    ] }]
  }, alice);
  await service.approveStoryboardSource(project.id, 'shot_a', {
    expectedVersion: planned.version, expectedShotVersion: 1,
    jobId: 'job_storyboard_edit', idempotencyKey: 'approve-edit-source'
  }, alice);
  const approved = await service.getProject(project.id, alice);
  const edited = await service.updateShotDirection(project.id, 'scene_a', 'shot_a', {
    expectedVersion: approved.version,
    expectedShotVersion: approved.scenes[0].shots[0].version,
    prompt: '', visibleMoment: 'Hands above the pot',
    subjectAction: 'Grip and try to lift', continuityExit: 'Hands remain on the rim'
  }, alice);
  assert.equal(edited.scenes[0].shots[0].prompt, '');
  assert.deepEqual(edited.scenes[0].shots[0].approvedStoryboardSource, approved.scenes[0].shots[0].approvedStoryboardSource);
  assert.equal(edited.scenes[0].shots[0].approvedStoryboardAttemptId, approved.scenes[0].shots[0].approvedStoryboardAttemptId);
  assert.equal(edited.scenes[0].shots[0].storyboardStatus, 'draft');
  assert.equal(edited.scenes[0].shots[0].visibleMoment, 'Hands above the pot');
  assert.equal(edited.scenes[0].shots[0].subjectAction, 'Grip and try to lift');
  assert.equal(edited.scenes[0].shots[0].continuityExit, 'Hands remain on the rim');
  assert.equal(edited.generationAttempts.length, approved.generationAttempts.length);
  await assert.rejects(service.updateShotDirection(project.id, 'scene_a', 'shot_a', {
    expectedVersion: approved.version, expectedShotVersion: 1, prompt: 'Stale edit'
  }, alice), error => error.code === 'cinematic_version_conflict');
  assert.equal(edited.scenes[0].shots[1].prompt, 'Second direction');
  const reordered = await service.reorderSceneShots(project.id, 'scene_a', {
    expectedVersion: edited.version,
    shotIds: ['shot_b', 'shot_a']
  }, alice);
  assert.deepEqual(reordered.scenes[0].shotOrder, ['shot_b', 'shot_a']);
  assert.deepEqual(reordered.scenes[0].shots.map(shot => shot.id), ['shot_b', 'shot_a']);
  assert.equal(reordered.scenes[0].durationMs, 3000);
});

test('Produce motion direction preserves the keyframe and stales only video packet consumers', async t => {
  const videoGenerationService = {
    getAndPoll: async () => ({
      id: 'job_video_old', status: 'completed', billingStatus: 'captured', durationSeconds: 4,
      outputAsset: { id: 'asset_video_old', publicUrl: '/outputs/video-old.mp4' }
    })
  };
  const { directory, service } = await fixture({ videoGenerationService });
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: project.version,
    scenes: [{ id: 'scene_a', title: 'A', shots: [
      { id: 'shot_a', title: 'A', durationMs: 4000, subjectAction: 'Raise one hand', prompt: 'Approved still direction' }
    ] }]
  }, alice);
  await service.approveStoryboardSource(project.id, 'shot_a', {
    expectedVersion: planned.version,
    expectedShotVersion: planned.scenes[0].shots[0].version,
    jobId: 'job_storyboard_motion',
    idempotencyKey: 'approve-motion-source'
  }, alice);
  const approved = await service.getProject(project.id, alice);
  const before = await service.getProduceShotContext(project.id, 'scene_a', 'shot_a', alice);
  await service.repository.mutateForActor(project.id, alice, draft => {
    const shot = draft.scenes[0].shots[0];
    draft.generationAttempts.push({
      id: 'video_old', operation: 'cinematic_draft_clip', sceneId: 'scene_a', shotId: 'shot_a',
      generationJobId: 'job_video_old', status: 'completed', reviewDecision: 'approved',
      sourceFingerprint: shot.approvedStoryboardSource.sourceFingerprint,
      videoPacketFingerprint: before.videoPacket.packetFingerprint,
      downstreamSourceStatus: 'current'
    });
    shot.approvedVideoAttemptId = 'video_old';
    shot.approvedVideoSourceFingerprint = shot.approvedStoryboardSource.sourceFingerprint;
    draft.timelineVersions = [{ id: 'timeline_old', status: 'active', exportEligible: true, entries: [{
      shotId: 'shot_a', downstreamSourceStatus: 'current'
    }] }];
    draft.version += 1;
    return draft;
  });
  const seeded = await service.getProject(project.id, alice);
  const sourceBefore = seeded.scenes[0].shots[0].approvedStoryboardSource;
  const updated = await service.updateShotMotionDirection(project.id, 'scene_a', 'shot_a', {
    expectedVersion: seeded.version,
    expectedShotVersion: seeded.scenes[0].shots[0].version,
    additionalMotionDirection: '  Slow   the push-in.  '
  }, alice);

  assert.equal(updated.scenes[0].shots[0].additionalMotionDirection, 'Slow the push-in.');
  assert.deepEqual(updated.scenes[0].shots[0].approvedStoryboardSource, sourceBefore);
  assert.equal(updated.scenes[0].shots[0].approvedVideoAttemptId, null);
  assert.equal(updated.generationAttempts.find(item => item.id === 'video_old').downstreamSourceStatus, 'packet_changed');
  assert.equal(updated.timelineVersions[0].entries[0].downstreamSourceStatus, 'packet_changed');
  const after = await service.getProduceShotContext(project.id, 'scene_a', 'shot_a', alice);
  assert.notEqual(after.videoPacket.packetFingerprint, before.videoPacket.packetFingerprint);
  await assert.rejects(
    service.approveVideoAttempt(project.id, 'scene_a', 'shot_a', 'video_old', { expectedVersion: updated.version }, alice),
    error => error.code === 'cinematic_video_packet_stale' && error.statusCode === 409
  );
  await assert.rejects(
    service.updateShotMotionDirection(project.id, 'scene_a', 'shot_a', {
      expectedVersion: updated.version,
      expectedShotVersion: updated.scenes[0].shots[0].version,
      additionalMotionDirection: 'ก'.repeat(301)
    }, alice),
    error => error.code === 'cinematic_motion_direction_too_long'
  );
});

test('Timeline export requires current approved video attempts and returns a gated assembly manifest', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  const planned = await service.saveStoryPlan(project.id, {
    expectedVersion: 1,
    scenes: [{ id: 'scene_a', title: 'A', shots: [{ id: 'shot_a', title: 'A', durationMs: 4000 }] }]
  }, alice);
  await service.approveStoryboardSource(project.id, 'shot_a', {
    expectedVersion: planned.version, expectedShotVersion: 1,
    jobId: 'job_storyboard_a1', idempotencyKey: 'approve-timeline-source'
  }, alice);
  await service.repository.mutateForActor(project.id, alice, draft => {
    const shot = draft.scenes[0].shots[0];
    shot.approvedVideoAttemptId = 'video_a1';
    shot.approvedVideoSourceFingerprint = shot.approvedStoryboardSource.sourceFingerprint;
    draft.generationAttempts.push({
      id: 'video_a1', shotId: 'shot_a', sceneId: 'scene_a',
      operation: 'cinematic_draft_clip', status: 'approved',
      sourceFingerprint: shot.approvedStoryboardSource.sourceFingerprint
    });
    return draft;
  });
  const current = await service.getProject(project.id, alice);
  const saved = await service.saveTimeline(project.id, {
    expectedVersion: current.version,
    entries: [{ shotId: 'shot_a', trimInMs: 250, trimOutMs: 3750, transition: 'cut' }]
  }, alice);
  assert.equal(saved.timelineVersions[0].exportEligible, true);
  assert.equal(saved.timelineVersions[0].durationMs, 3500);
  const manifest = await service.getExportManifest(project.id, alice);
  assert.equal(manifest.assemblyStatus, 'qualification_blocked');
  assert.equal(manifest.entries[0].approvedVideoAttemptId, 'video_a1');
  assert.equal(typeof manifest.timelineFingerprint, 'string');
  await service.repository.mutateForActor(project.id, alice, draft => {
    draft.generationAttempts.find(item => item.id === 'video_a1').downstreamSourceStatus = 'source_changed';
    return draft;
  });
  await assert.rejects(
    service.getExportManifest(project.id, alice),
    error => error.code === 'cinematic_export_sources_incomplete'
      && error.details.blockingEntries[0] === 'shot_a'
  );
});

test('Admin and Support can search sanitized Cinematic lineage while a user cannot', async t => {
  const { directory, service } = await fixture();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = await service.createProject(setup, alice);
  assert.throws(
    () => service.listOperationalProjects({ search: project.id }, alice),
    error => error.code === 'admin_access_forbidden'
  );
  const support = { userId: 'usr_support', username: 'support', role: 'support' };
  const page = await service.listOperationalProjects({ search: project.id }, support);
  assert.equal(page.items[0].projectId, project.id);
  const detail = await service.getOperationalProject(project.id, support);
  assert.equal(detail.ownerUserId, alice.userId);
  assert.equal('setup' in detail, false);
});
