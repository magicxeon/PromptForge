import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SubtitleCleanupOmniGeneration } from '../server/domain/generation/SubtitleCleanupOmniGeneration.js';
import { VideoGenerationApplicationService } from '../server/domain/generation/VideoGenerationApplicationService.js';
import { CinematicVideoAssetService } from '../server/domain/assets/CinematicVideoAssetService.js';
import { buildGeminiOmniRequest, GeminiOmniProvider } from '../server/providers/GeminiOmniProvider.js';
import { CreditReservationService } from '../server/domain/credits/CreditReservationService.js';
import { developmentAdminFixtureId, initializeAuthRuntime } from '../server/config/authPolicy.js';
import { setupDevelopmentAdminFixture } from '../scripts/authentication/setup-development.mjs';

const actorContext = { userId: 'tester' };
const jobId = '09b3abe3-f4f2-4c49-bc36-a8f3c744c54b';
const region = { x: 0.2, y: 0.3, width: 0.45, height: 0.2 };
const options = { actorContext, jobId, segmentIndex: 0, durationSeconds: 3, aspectRatio: '16:9',
  region, sourceDigest: 'a'.repeat(64) };
const taskId = 'videotask_' + 'a'.repeat(20);

test('Omni cleanup quotes bind actor, ROI, source and segment without uploading video', async () => {
  const requests = [];
  const generation = new VideoGenerationApplicationService({
    testingEnabled: true, providerTaskService: { preflightTask: async request => assert.equal(request.referenceVideo, undefined) },
    creditService: { getAccount: async () => ({ availableCredits: 8 }), estimateVideo: async details => {
      requests.push(details);
      return { estimateId: 'quote', estimatedCredits: 1, expiresAt: 'example', breakdown: { providerCostUsd: 0.208512 } };
    } }
  });
  const bridge = new SubtitleCleanupOmniGeneration({ generation });
  assert.deepEqual(await bridge.quote(options), { quoteId: 'quote', estimatedCredits: 1, availableCredits: 8,
    estimatedOutputUsd: 0.208512, expiresAt: 'example' });
  await bridge.quote({ ...options, segmentIndex: 1 });
  await bridge.quote({ ...options, region: { ...region, x: 0.21 } });
  await bridge.quote({ ...options, sourceDigest: 'b'.repeat(64) });
  assert.equal(requests[0].userId, actorContext.userId);
  assert.equal(new Set(requests.map(r => r.request.referencePlanFingerprint)).size, 4);
  assert.equal(requests[0].generationMode, 'subtitle_cleanup');
  assert.equal(await bridge.availableCredits(actorContext), 8);
  await assert.rejects(generation.quote(requests[0].request, actorContext), { code: 'video_workflow_context_invalid' });
  assert.ok(!generation.capabilityRegistry.getPublicCatalog({ includeTesting: true }).models
    .some(model => model.modelId === requests[0].model.modelId));
});

test('only server-prepared private MP4 is dispatched, and completed output has no public asset', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-edit-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, jobId);
  await fs.mkdir(dir);
  const clipPath = path.join(dir, 'clip-0.mp4');
  const destination = path.join(dir, 'edited-0.mp4');
  const clip = Buffer.from('0000ftyp test media');
  await fs.writeFile(clipPath, clip);
  const persister = new CinematicVideoAssetService({ subtitleCleanupDirectory: root,
    assetRepository: { create: () => assert.fail('private edit must never be published') } });
  let submitCount = 0;
  const generation = { submit: async (input, actor, workflow) => {
    assert.equal(actor.userId, actorContext.userId);
    await workflow.assertDispatchAllowed();
    const payload = buildGeminiOmniRequest({ ...input, referenceVideo: await workflow.readClip() });
    assert.equal(payload.input[0].content[0].data, clip.toString('base64'));
    assert.equal(payload.response_format.duration, '3s');
    assert.match(payload.input[0].content[1].text, /20.000%, 30.000%, 65.000%, 50.000%/);
    assert.equal(input.idempotencyKey, 'cleanup:' + jobId + ':0');
    const task = { id: taskId, projectId: jobId, commercialOperation: input.commercialOperation, status: 'completed' };
    task.outputAsset = await persister.persistVideoOutput({ task, output: { filePath: clipPath, mimeType: 'video/mp4' } });
    assert.deepEqual(task.outputAsset, { id: taskId, mimeType: 'video/mp4' });
    submitCount++;
    return task;
  } };
  const bridge = new SubtitleCleanupOmniGeneration({ root, generation });
  const request = { ...options, clipPath, destination, quoteId: 'estimate', reauthorizeIdentity: async () => actorContext };
  await assert.rejects(bridge.run({ ...request, clipPath: destination }), { code: 'cleanup_invalid_plan' });
  await assert.rejects(bridge.run({ ...request, reauthorizeIdentity: async () => ({userId:'other'}) }), { code: 'auth_session_expired' });
  await bridge.run(request);
  assert.deepEqual(await fs.readFile(destination), clip);
  assert.equal(submitCount, 1);
});

test('oversized private edit response is rejected before materialization', async () => {
  const provider = new GeminiOmniProvider({ apiKey: 'fixture', environment: {}, fetchImpl: async () =>
    new Response('{}', { headers: { 'content-length': '67108864' } }) });
  await assert.rejects(provider.poll('example', { task: { commercialOperation: 'subtitle_cleanup' } }),
    { code: 'video_provider_output_too_large' });
  const input = { modelId: 'gemini-omni-1.2-flash', inputMode: 'video_edit', durationSeconds: 3, prompt: 'Remove captions.',
    referenceVideo: Buffer.from('0000ftyp'), aspectRatio: '16:9', resolution: '720p' };
  await assert.rejects(provider.submit(input), { code: 'video_provider_output_too_large', providerBillableState: 'unknown' });
  const malformed = new GeminiOmniProvider({ apiKey: 'fixture', environment: {}, fetchImpl: async () => new Response('secret input') });
  await assert.rejects(malformed.submit(input), error => error.code === 'video_provider_response_invalid' && !error.message.includes('secret'));
});

test('cleanup pricing admits only the qualified live local administrator and binds the expected 720p output rate', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-credit-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const credit = new CreditReservationService({ accountRepo: { saveEstimate: async estimate => estimate } });
  const generation = new VideoGenerationApplicationService({ testingEnabled: true, providerTaskService: {},
    creditService: { estimateVideo: details => credit.estimateVideo(details), getAccount: async () => ({ availableCredits: 10 }) } });
  const bridge = new SubtitleCleanupOmniGeneration({ generation });
  await assert.rejects(bridge.quote(options), /Qualified video pricing/);
  await setupDevelopmentAdminFixture(root);
  initializeAuthRuntime({ NODE_ENV: 'development', AUTH_DEV_BYPASS_ENABLED: 'true', AUTH_DEV_BYPASS_ROLE: 'admin',
    AUTH_DEV_BYPASS_GENERATION_ENABLED: 'true' }, root);
  await assert.rejects(bridge.quote(options), /Qualified video pricing/);
  const quote = await bridge.quote({ ...options, actorContext: { userId: developmentAdminFixtureId } });
  assert.ok(quote.estimatedCredits > 0 && quote.estimatedCredits <= 10);
  assert.ok(Math.abs(quote.estimatedOutputUsd - 0.208512) < 1e-10);
});
