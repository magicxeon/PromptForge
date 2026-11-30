import assert from 'node:assert/strict';
import test from 'node:test';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { CinematicApplicationService } from '../server/domain/cinematic/CinematicApplicationService.js';
import { CinematicProjectRepository } from '../server/repositories/cinematic/CinematicProjectRepository.js';
import { normalizeCinematicSceneReference } from '../server/domain/cinematic/CinematicSceneEnvironment.js';
import { CinematicStoryboardAssetService } from '../server/domain/assets/CinematicStoryboardAssetService.js';
import { ReferenceProcessingService } from '../server/domain/reference-processing/ReferenceProcessingService.js';
import { ReferencePolicyRegistry } from '../server/domain/reference-processing/ReferencePolicyRegistry.js';
import { normalizeGenerationContext, createQueueOptions } from '../server/domain/generation/generationRequestService.js';
import { prepareGenerationReferences } from '../server/domain/generation/prepareGenerationReferences.js';
import { registerCinematicRoutes } from '../server/app/routes/cinematicRoutes.js';
import { createSingleCharacterCinematicProject } from './fixtures/cinematic/cinematicProjectFixtures.js';

const actor = { userId: 'scene_owner', username: 'alice', role: 'user' };
const source = { ...createSingleCharacterCinematicProject().scenes[0].shots[0].approvedStoryboardSource,
  assetId: 'asset_environment', contentHash: 'a'.repeat(64), sourceJobId: 'job_environment' };

async function fixture(t, overrides = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cinematic-environment-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const repository = new CinematicProjectRepository({ projectsFile: path.join(directory, 'projects.json') });
  let approvals = 0;
  const service = new CinematicApplicationService({ repository, videoGenerationService: { getStoredTaskSummaries: async () => [] },
    ...overrides,
    storyboardAssetService: {
      approveGenerationResult: async ({ jobId }) => { approvals++; return { ...structuredClone(source), sourceJobId: jobId }; },
      resolveSceneReference: async value => normalizeCinematicSceneReference(value),
      getGenerationPreview: async jobId => jobId.startsWith('pending') ? null : ({ jobId, imageUrl: '/outputs/environment.jpg', thumbnailUrl: '/outputs/environment.jpg' })
    } });
  const created = await service.createProject({ title: 'Location test', storyBrief: 'A rainy street.', durationSeconds: 30, platform: 'reels', mode: 'simple' }, actor);
  const project = await service.createSimpleScene(created.id, { expectedVersion: created.version, idempotencyKey: 'scene-create' }, actor);
  return { service, repository, project, approvals: () => approvals };
}

test('Scene description proposal uses current story context without mutating the Project', async t => {
  let received = null;
  const fullStoryService = { proposeSceneEnvironment: async input => {
    received = input;
    return { proposalId: 'cineenvironment_test', environmentPrompt: 'Empty wet pavement outside a flower shop.',
      warnings: [], provenance: { provider: 'fixture', model: 'fixture', responseId: null }, billingStatus: 'qualification_no_charge' };
  } };
  const { service, project } = await fixture(t, { fullStoryService });
  const scene = project.scenes[0];
  const before = await service.getProject(project.id, actor);
  const proposal = await service.proposeSceneEnvironment(project.id, scene.id, {
    expectedVersion: before.version, expectedSceneVersion: scene.version, currentDirection: 'Keep the curb visible.'
  }, actor);
  assert.equal(proposal.environmentPrompt, 'Empty wet pavement outside a flower shop.');
  assert.equal(received.scene.id, scene.id);
  assert.equal(received.currentDirection, 'Keep the curb visible.');
  assert.deepEqual(await service.getProject(project.id, actor), before);
  const handlers = new Map();
  registerCinematicRoutes(Object.fromEntries(['get', 'post', 'patch', 'put', 'delete']
    .map(method => [method, (route, handler) => handlers.set(`${method}:${route}`, handler)])), {
    cinematicService: service, generationApplicationService: {}
  });
  const response = { statusCode: 200, set() { return this; }, status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; } };
  await handlers.get('post:/api/cinematic/projects/:projectId/scenes/:sceneId/environment/proposals')({
    params: { projectId: project.id, sceneId: scene.id },
    body: { expectedVersion: before.version, expectedSceneVersion: scene.version }, actorContext: actor
  }, response);
  assert.equal(response.statusCode, 409);
  assert.equal(response.body.error.code, 'cinematic_writing_quote_required');
  await assert.rejects(service.proposeSceneEnvironment(project.id, scene.id, {
    expectedVersion: before.version, expectedSceneVersion: scene.version + 1
  }, actor), { code: 'cinematic_scene_version_conflict' });
});

test('Scene image context/save/approve preserve all Shot media and feed only future still references', async t => {
  const { service, repository, project } = await fixture(t);
  const sceneId = project.scenes[0].id, shotId = project.scenes[0].shots[0].id;
  await repository.mutateForActor(project.id, actor, draft => {
    draft.scenes[0].location = 'Flower shop beside a curb'; draft.scenes[0].time = 'Rainy night';
    draft.scenes[0].shots[0].approvedStoryboardSource = { ...source, assetId: 'old_frame', sourceJobId: 'old_image' };
    draft.generationAttempts.push({ id: 'old_take', shotId, operation: 'cinematic_draft_clip', status: 'approved', outputAssetIds: ['video_old'] });
  });
  const before = await service.getProject(project.id, actor);
  const videoBefore = service.videoPacketCompiler.compile({ project: before, scene: before.scenes[0], shot: before.scenes[0].shots[0] });
  const baseline = await service.getStoryboardGenerationContext(project.id, sceneId, shotId, actor);
  const context = await service.getSceneEnvironmentContext(project.id, sceneId, actor);
  assert.match(context.compiledPrompt, /No people/);
  assert.match(context.compiledPrompt, /Flower shop.*\nRainy night/);
  assert.match(context.looksheetPrompt, /production environment looksheet.*clean 2 × 2 grid/);
  assert.match(context.looksheetPrompt, /Flower shop.*\nRainy night/);
  assert.doesNotMatch(context.looksheetPrompt, /empty-location reference plate/);
  const saved = await service.saveSceneEnvironment(project.id, sceneId, { expectedVersion: before.version,
    expectedSceneVersion: context.sceneVersion, environmentPrompt: 'A wet flower shop and amber practical lights.' }, actor);
  const next = await service.getSceneEnvironmentContext(project.id, sceneId, actor);
  assert.notEqual(context.promptFingerprint, next.promptFingerprint);
  const registered = await service.registerStoryboardBatchAttempts(project.id, { expectedVersion: saved.version, batchId: 'environment_batch',
    children: [{ sceneId, jobId: source.sourceJobId, estimateId: 'quote_env', metadata: { purpose: 'scene_environment',
      expectedSceneVersion: next.sceneVersion, promptFingerprint: next.promptFingerprint } }] }, actor);
  const approved = await service.approveSceneEnvironment(project.id, sceneId, { expectedVersion: registered.version, jobId: source.sourceJobId }, actor);
  assert.deepEqual(approved.scenes[0].shots, before.scenes[0].shots);
  assert.deepEqual(approved.generationAttempts[0], before.generationAttempts[0]);
  assert.equal(service.videoPacketCompiler.compile({ project: approved, scene: approved.scenes[0], shot: approved.scenes[0].shots[0] }).packetFingerprint, videoBefore.packetFingerprint);
  assert.equal(approved.scenes[0].approvedEnvironmentSource.assetId, source.assetId);
  const after = await service.getStoryboardGenerationContext(project.id, sceneId, shotId, actor);
  assert.deepEqual(after.cinematicSceneReference, { assetId: source.assetId, contentHash: source.contentHash });
  assert.equal(after.keyframeContract.sourceFingerprint, baseline.keyframeContract.sourceFingerprint);
  const replay = await service.approveSceneEnvironment(project.id, sceneId, { expectedVersion: registered.version, jobId: source.sourceJobId }, actor);
  assert.equal(replay.version, approved.version);
  const planSaved = await service.saveStoryPlan(project.id, { expectedVersion: approved.version, approved: false,
    scenes: approved.scenes.map(scene => ({ ...scene, approvedEnvironmentSource: { assetId: 'untrusted' }, environmentPrompt: 'untrusted' })) }, actor);
  assert.deepEqual(planSaved.scenes[0].approvedEnvironmentSource, approved.scenes[0].approvedEnvironmentSource);
  assert.equal(planSaved.scenes[0].environmentPrompt, approved.scenes[0].environmentPrompt);
});

test('Setting choices retain legacy and uploaded images, verify alternate reuse and isolate selection and metadata', async t => {
  const {service, repository, project} = await fixture(t);
  const [first] = project.scenes;
  const secondId = 'other-scene';
  await repository.mutateForActor(project.id, actor, draft => {
    const second = structuredClone(first);
    second.shots[0].id = 'other-shot';
    draft.scenes.push({...second, id:secondId, shotOrder:['other-shot'], environmentReferenceEnabled:false});
    Object.assign(draft.scenes[0], {location:'Main hall', approvedEnvironmentSource:source});
  });
  const resolved = [];
  service.storyboardAssetService.approveSceneUpload = async (assetId, owner) => {
    assert.equal(owner, actor);
    return {...source, assetId, imageUrl:'/uploads/second.jpg', sourceJobId:null};
  };
  service.storyboardAssetService.resolveSceneReference = async (asset, owner) => {
    assert.equal(owner, actor);
    resolved.push(asset.assetId);
  };
  let record = await service.getProject(project.id, actor);
  assert.equal(record.scenes[0].environmentSources[0].location, 'Main hall');
  const apply = async (sceneId, input) => {
    record = await service.approveSceneEnvironment(project.id, sceneId, {expectedVersion:record.version,...input}, actor);
  };
  const packet = async () => (await service.prepareShotWriter(project.id, first.id, first.shots[0].id,
    actor, {storyPrompt:true,template:'still'})).storyPacket;
  await apply(first.id, {referenceAssetId:'annex',location:'Annex',description:'Brick floor'});
  const activeAnnex = await packet();
  assert.deepEqual(activeAnnex.references.filter(ref=>ref.role==='location').map(ref=>ref.assetId), ['annex']);
  assert.match(activeAnnex.text, /Annex: [^\n]*Brick floor/);
  await apply(first.id, {editAssetId:source.assetId,location:'Hall entrance'});
  assert.equal((await packet()).sourceFingerprint, activeAnnex.sourceFingerprint);
  await apply(first.id, {editAssetId:'annex',description:'Blue tiles'});
  assert.notEqual((await packet()).sourceFingerprint, activeAnnex.sourceFingerprint);
  await apply(secondId, {reuseSceneId:first.id,reuseAssetId:source.assetId,preserveReferenceSetting:true});
  assert.equal(record.scenes[1].approvedEnvironmentSource.location, 'Hall entrance');
  assert.equal(record.scenes[1].environmentReferenceEnabled, false);
  assert.equal(record.scenes[0].approvedEnvironmentSource.assetId, 'annex');
  assert.deepEqual(resolved, [source.assetId]);
  await assert.rejects(apply(first.id,{reuseSceneId:secondId,reuseAssetId:'annex'}),{code:'cinematic_scene_source_unavailable'});
  await assert.rejects(apply(first.id,{selectedAssetId:'missing'}),{code:'cinematic_scene_source_unavailable'});
  await assert.rejects(apply(first.id,{editAssetId:'annex',description:42}),{code:'cinematic_scene_environment_invalid'});
  await assert.rejects(apply(first.id,{selectedAssetId:source.assetId,expectedVersion:record.version-1}),{code:'cinematic_version_conflict'});
  await assert.rejects(service.approveSceneEnvironment(project.id,first.id,{expectedVersion:record.version,
    selectedAssetId:source.assetId},{...actor,userId:'another'}),{code:'cinematic_project_not_found'});
  await apply(first.id,{selectedAssetId:source.assetId});
  const version = record.version;
  await apply(first.id,{selectedAssetId:source.assetId});
  assert.equal(record.version, version);
  const reopened = await service.getProject(project.id, actor);
  assert.deepEqual(reopened.scenes[0].environmentSources.map(item=>item.assetId), [source.assetId,'annex']);
  assert.equal(reopened.scenes[0].approvedEnvironmentSource.assetId,source.assetId);
  const plan = await service.saveStoryPlan(project.id,{expectedVersion:version,approved:false,
    scenes:reopened.scenes.map(scene=>({...scene,environmentSources:[{assetId:'forged'}]}))},actor);
  assert.deepEqual(plan.scenes[0].environmentSources,reopened.scenes[0].environmentSources);
  record = plan;
  await apply(first.id,{removeAssetId:source.assetId});
  assert.equal(record.scenes[0].approvedEnvironmentSource.assetId,'annex');
  await apply(first.id,{removeAssetId:'annex'});
  const cleared = await service.getProject(project.id, actor);
  assert.deepEqual(cleared.scenes[0].environmentSources ?? [], []);
  assert.ok(!cleared.scenes[0].approvedEnvironmentSource);
  assert.equal(cleared.scenes[1].approvedEnvironmentSource.assetId,source.assetId);
});

test('Scene operations reject foreign actors, stale versions and unrelated candidate Jobs', async t => {
  const f = await fixture(t), sceneId = f.project.scenes[0].id;
  await assert.rejects(f.service.getSceneEnvironmentContext(f.project.id, sceneId, { ...actor, userId: 'other' }));
  await assert.rejects(f.service.approveSceneEnvironment(f.project.id, sceneId, { expectedVersion: f.project.version, jobId: 'unbound' }, actor), { code: 'cinematic_scene_source_unavailable' });
  assert.equal(f.approvals(), 0);
  await assert.rejects(f.service.saveSceneEnvironment(f.project.id, sceneId, { expectedVersion: 1, expectedSceneVersion: 1, environmentPrompt: 'Changed' }, actor), { code: 'cinematic_version_conflict' });
  const before = await f.service.getProject(f.project.id, actor);
  await assert.rejects(f.service.registerStoryboardBatchAttempts(f.project.id, { expectedVersion: before.version, batchId: 'bad',
    children: [{ sceneId, jobId: 'job_other', metadata: { purpose: 'scene_environment', expectedSceneVersion: 999 } }] }, actor), { code: 'cinematic_scene_environment_changed' });
  assert.deepEqual(await f.service.getProject(f.project.id, actor), before);
});

test('Scene binding is bounded, strips supplied URLs and remains in queued options', () => {
  const binding = { assetId: source.assetId, contentHash: source.contentHash };
  assert.deepEqual(normalizeCinematicSceneReference({ ...binding, referenceValue: 'https://untrusted.invalid' }), binding);
  assert.throws(() => normalizeCinematicSceneReference({ assetId: 'test', contentHash: 'bad' }), { code: 'cinematic_scene_reference_invalid' });
  const context = normalizeGenerationContext({ generationSurface: 'cinematic', generationMode: 'scene', cinematicSceneReference: binding });
  assert.deepEqual(createQueueOptions(context, { modelConfig: { defaults: {} } }).cinematicSceneReference, binding);
});

test('Project gallery includes only registered environments, paginates and permits explicit older cross-Scene reuse', async t => {
  const { service, repository, project } = await fixture(t);
  const sceneId = project.scenes[0].id;
  await repository.mutateForActor(project.id, actor, draft => {
    draft.generationAttempts.push(
      { id: 'image_a', sceneId: 'other_scene', operation: 'cinematic_scene_environment', generationJobId: 'job_old', promptFingerprint: 'older' },
      { id: 'image_b', sceneId, operation: 'cinematic_scene_environment', generationJobId: 'job_new', promptFingerprint: 'newer' },
      { id: 'image_c', sceneId, operation: 'cinematic_scene_environment', generationJobId: 'pending_job' },
      { id: 'look', sceneId, operation: 'cinematic_storyboard_still', generationJobId: 'job_look' }
    );
  });
  const page = await service.listSceneEnvironmentImages(project.id, sceneId, actor, { limit: 2 });
  assert.deepEqual(page.items.map(item => item.jobId), ['job_new']);
  assert.equal(page.nextCursor, 'job_new');
  const older = await service.listSceneEnvironmentImages(project.id, sceneId, actor, { cursor: page.nextCursor });
  assert.deepEqual(older.items.map(item => item.jobId), ['job_old']);
  assert.equal(older.nextCursor, null);
  await assert.rejects(service.listSceneEnvironmentImages(project.id, sceneId, { ...actor, userId: 'foreign' }));
  await assert.rejects(service.listSceneEnvironmentImages(project.id, sceneId, actor, { cursor: 'missing' }), { code: 'cinematic_scene_cursor_invalid' });
  await assert.rejects(service.approveSceneEnvironment(project.id, sceneId, { expectedVersion: project.version, jobId: 'job_old' }, actor), { code: 'cinematic_scene_source_unavailable' });
  await assert.rejects(service.approveSceneEnvironment(project.id, sceneId, { expectedVersion: project.version, jobId: 'job_look', reuse: true }, actor), { code: 'cinematic_scene_source_unavailable' });
  const selected = await service.approveSceneEnvironment(project.id, sceneId, { expectedVersion: project.version, jobId: 'job_old', reuse: true }, actor);
  assert.equal(selected.scenes[0].approvedEnvironmentSource.sourceJobId, 'job_old');
  assert.equal(selected.scenes[0].environmentReferenceEnabled, true);
  assert.deepEqual(selected.scenes[0].shots, project.scenes[0].shots);
  const before = await service.getStoryboardGenerationContext(project.id, sceneId, project.scenes[0].shots[0].id, actor);
  const disabled = await service.saveSceneEnvironment(project.id, sceneId, { expectedVersion: selected.version,
    expectedSceneVersion: selected.scenes[0].version, referenceEnabled: false }, actor);
  assert.equal(disabled.scenes[0].version, project.scenes[0].version);
  assert.deepEqual(disabled.scenes[0].approvedEnvironmentSource, selected.scenes[0].approvedEnvironmentSource);
  const after = await service.getStoryboardGenerationContext(project.id, sceneId, project.scenes[0].shots[0].id, actor);
  assert.equal(after.cinematicSceneReference, null);
  assert.equal(before.keyframeContract.sourceFingerprint, after.keyframeContract.sourceFingerprint);
  const roundTrip = await service.saveStoryPlan(project.id, { expectedVersion: disabled.version, approved: false,
    scenes: disabled.scenes.map(scene => ({ ...scene, environmentReferenceEnabled: true })) }, actor);
  assert.equal(roundTrip.scenes[0].environmentReferenceEnabled, false);
  const enabled = await service.saveSceneEnvironment(project.id, sceneId, { expectedVersion: roundTrip.version,
    expectedSceneVersion: roundTrip.scenes[0].version, referenceEnabled: true }, actor);
  assert.deepEqual(enabled.scenes[0].shots, roundTrip.scenes[0].shots);
  assert.deepEqual((await service.getStoryboardGenerationContext(project.id, sceneId, project.scenes[0].shots[0].id, actor)).cinematicSceneReference, before.cinematicSceneReference);
  assert.throws(() => service.saveSceneEnvironment(project.id, sceneId, { referenceEnabled: 'false' }, actor), { code: 'cinematic_scene_environment_invalid' });
});

test('Scene reference processing preserves Casts plus environment count and refuses silent removal', async () => {
  const service = new ReferenceProcessingService({ policyRegistry: new ReferencePolicyRegistry({ knownProcessorIds: ['image_probe', 'orientation_normalize'] }),
    processorRegistry: { process: () => { throw new Error('Verified original references must not be reprocessed'); } } });
  const context = { generationSurface: 'cinematic', selections: {}, imageReferences: {},
    cinematicCastReferences: [{ displayName: 'Lalin', contentHash: 'b'.repeat(64), referenceValue: '/outputs/look.jpg' }],
    cinematicSceneReference: { assetId: source.assetId, contentHash: source.contentHash, referenceValue: '/outputs/environment.jpg' } };
  const options = { actorContext: actor, providerId: 'gemini', modelId: 'fixture', modelConfig: { capabilities: { maxReferenceImages: 3 } } };
  const result = await service.processContext(structuredClone(context), options);
  assert.equal(result.providerPlan.referenceCount, 2);
  assert.deepEqual(result.providerPlan.orderedReferences.map(item => item.roles), [['character_reference'], ['environment_reference']]);
  await assert.rejects(service.processContext(structuredClone(context), { ...options, modelConfig: { capabilities: { maxReferenceImages: 1 } } }), { code: 'reference_capacity_exceeded' });
  let resolved = false;
  await prepareGenerationReferences({ ...context, cinematicCastReferences: [] }, { ...options,
    characterService: { validateGenerationContext: async () => null },
    sceneAssetService: { resolveSceneReference: async (binding, passedActor) => { assert.equal(passedActor, actor); resolved = true; return binding; } },
    processingService: { processContext: async () => { assert.equal(resolved, true); return {}; } } });
});

test('Owned immutable environment bytes are verified before use', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'scene-asset-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const assets = [];
  const assetRepository = { findBySourceJobIdForOwner: async () => null,
    create: async (value, owner) => { const asset = { ...value, id: 'asset_scene', ownerUserId: owner.userId }; assets.push(asset); return asset; },
    findByIdForOwner: async (id, userId) => assets.find(value => value.id === id && value.ownerUserId === userId) };
  await sharp({create:{width:1600,height:800,channels:3,background:'#452105'}})
    .jpeg().toFile(path.join(directory, 'job_scene.jpg'));
  const service = new CinematicStoryboardAssetService({ assetRepository, outputsDirectory: directory,
    generationHistory: { getById: async () => ({ username: actor.username, imageUrl: '/outputs/job_scene.jpg' }) } });
  const approved = await service.approveGenerationResult({ jobId: 'job_scene' }, actor);
  assert.equal((await service.resolveSceneReference(approved, actor)).referenceValue, '/outputs/job_scene.jpg');
  const visual = await service.sceneImageForShotPlanning({...approved,imageUrl:'https://ignored.invalid/'},actor);
  const meta = await sharp(Buffer.from(visual.data, 'base64')).metadata();
  assert.deepEqual([visual.mimeType,meta.width,meta.height],['image/jpeg',1280,640]);
  const compact = await service.sceneImageForShotPlanning(approved, actor, 327680);
  const bytes = Buffer.from(compact.data, 'base64');
  const compactMeta = await sharp(bytes).metadata();
  assert.ok(bytes.length <= 327680);
  assert.deepEqual([compactMeta.width, compactMeta.height], [1152, 576]);
  await assert.rejects(service.sceneImageForShotPlanning(approved, actor, 1));
  await assert.rejects(service.sceneImageForShotPlanning(approved,{...actor,userId:'other'}),{code:'cinematic_scene_source_unavailable'});
  await assert.rejects(service.resolveSceneReference(approved, { ...actor, userId: 'other' }), { code: 'cinematic_scene_source_unavailable' });
  await fs.writeFile(path.join(directory, 'job_scene.jpg'), 'changed');
  await assert.rejects(service.sceneImageForShotPlanning(approved,actor),{code:'cinematic_storyboard_source_content_changed'});
  await assert.rejects(service.resolveSceneReference(approved, actor), { code: 'cinematic_storyboard_source_content_changed' });
});

test('Scene generation uses the existing batch owner and validates before submission', async t => {
  const f = await fixture(t), sceneId = f.project.scenes[0].id;
  const handlers = new Map(); let submits = 0;
  registerCinematicRoutes(Object.fromEntries(['get', 'post', 'patch', 'put', 'delete'].map(method => [method, (route, handler) => handlers.set(`${method}:${route}`, handler)])), {
    cinematicService: f.service, generationApplicationService: { submitBatch: async input => { submits++; assert.equal(input.operations[0].metadata.purpose, 'scene_environment'); return {}; } }
  });
  const context = await f.service.getSceneEnvironmentContext(f.project.id, sceneId, actor);
  const request = { generationSurface: 'cinematic', generationMode: 'scene', aspectRatio: f.project.aspectRatio, outputCount: 1,
    cinematicContainsPeople: false, cinematicFaceless: false, sceneBuilder: { manualPromptText: context.compiledPrompt } };
  const body = { expectedVersion: f.project.version, idempotencyKey: 'scene-test', operations: [{ purpose: 'scene_environment', sceneId,
    expectedSceneVersion: context.sceneVersion, promptFingerprint: context.promptFingerprint, generationRequest: request }] };
  const handler = handlers.get('post:/api/cinematic/projects/:projectId/storyboard-generation-batches');
  const res = { statusCode: 200, set() { return this; }, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ params: { projectId: f.project.id }, body, actorContext: actor }, res);
  assert.equal(res.statusCode, 202); assert.equal(submits, 1);
  request.faceReferenceImageA = '/outputs/unrelated.jpg';
  await handler({ params: { projectId: f.project.id }, body, actorContext: actor }, res);
  assert.equal(res.statusCode, 409); assert.equal(submits, 1);
});
