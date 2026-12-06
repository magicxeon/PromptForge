import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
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

test('Omni edits only after the owner confirms the quoted plan, including duplicate and cancelled confirmations', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mpf-subtitle-omni-'));
  const submissions = [];
  let balance = 20;
  const omniGeneration = {
    availableCredits: async () => balance,
    async quote({ segmentIndex, actorContext, sourceDigest }) {
      assert.equal(actorContext.userId, 'owner');
      assert.match(sourceDigest, /^[a-f0-9]{64}$/);
      return { quoteId: 'quote-' + segmentIndex, estimatedCredits: 7 };
    },
    async run({ quoteId, clipPath, destination, actorContext }) {
      assert.equal(actorContext.userId, 'owner');
      assert.equal(await fs.readFile(clipPath, 'utf8'), 'muted segment');
      submissions.push(quoteId);
      await fs.writeFile(destination, 'edited patch');
    },
  };
  async function omniMedia(job, stage, plan) {
    if (stage === 'compose') {
      assert.equal(await fs.readFile(path.join(job.dir, 'edited-1.mp4'), 'utf8'), 'edited patch');
      await fs.writeFile(path.join(job.dir, 'output.mp4'), 'recomposed');
      return;
    }
    const parts = plan.segments.map(s => ({ ...s, durationSeconds: 3 }));
    for (let i = 0; i < parts.length; i++)
      await fs.writeFile(path.join(job.dir, 'clip-' + i + '.mp4'), 'muted segment');
    await fs.writeFile(path.join(job.dir, 'manifest.json'), JSON.stringify(parts));
  }
  const service = new SubtitleCleanupService({ root, omniMedia, omniGeneration });
  t.after(async () => { clearInterval(service.sweepTimer); await fs.rm(root, { recursive: true, force: true }); });
  const app = express();
  app.use(express.json());
  app.use((req, _, next) => {
    req.actorContext = { userId: req.headers.cookie };
    req.reauthorizeIdentity = async () => req.actorContext;
    next();
  });
  registerSubtitleCleanupRoutes(app, service);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/utilities/subtitle-cleanup/jobs';
  const region = { x: 0.3, y: 0.6, width: 0.4, height: 0.1 };
  function upload(ends = [2, 4]) {
    const segments = ends.map((endSeconds, i) => ({ startSeconds: i === 0 ? 0 : ends[i-1], endSeconds, region }));
    return requestOwnedHttp(base + '?plan=' + encodeURIComponent(JSON.stringify({ method: 'omni', segments })), {
      method: 'POST', headers: { cookie: 'owner', 'content-type': 'video/mp4' }, body: Buffer.from('0000ftypisom0010') });
  }
  function confirm(id, owner, amount) {
    return requestOwnedHttp(base + '/' + id + '/confirm', { method: 'POST',
      headers: { cookie: owner, 'content-type': 'application/json' },
      body: JSON.stringify({ confirmed: true, estimatedCredits: amount }) });
  }
  async function waitFor(id, expected) {
    for (let i = 0; i < 200; i++) {
      const state = service.status('owner', id);
      if (state.status === expected) return state;
      assert.notEqual(state.status, 'failed');
      await delay(5);
    }
    assert.fail('Did not reach ' + expected);
  }
  assert.equal((await upload([11])).status, 400);
  const { id } = await (await upload()).json();
  const quoted = await waitFor(id, 'awaiting_confirmation');
  assert.equal(quoted.estimatedCredits, 14);
  assert.equal(quoted.billableSeconds, 6);
  assert.equal(quoted.method, 'omni');
  assert.equal((await confirm(id, 'other', 14)).status, 404);
  assert.equal((await confirm(id, 'owner', 7)).status, 409);
  assert.deepEqual(submissions, []);
  assert.equal((await confirm(id, 'owner', 14)).status, 202);
  assert.equal((await confirm(id, 'owner', 14)).status, 409);
  await waitFor(id, 'completed');
  while (service.owned('owner', id).active) await delay(5);
  assert.deepEqual(submissions, ['quote-0', 'quote-1']);
  assert.deepEqual(await fs.readdir(path.join(root, id)), ['output.mp4']);
  const abandoned = await (await upload()).json();
  await waitFor(abandoned.id, 'awaiting_confirmation');
  service.cancel('owner', abandoned.id);
  assert.equal((await confirm(abandoned.id, 'owner', 14)).status, 409);
  assert.equal(submissions.length, 2);
  while (service.owned('owner', abandoned.id).active) await delay(5);
  balance = 8;
  const insufficient = await (await upload()).json();
  const failed = await waitFor(insufficient.id, 'failed');
  assert.equal(failed.errorCode, 'credit_insufficient');
  assert.equal(submissions.length, 2);
});
