import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('./omni_media.py', import.meta.url));
const safeErrors = new Set(['cleanup_invalid_plan', 'cleanup_resource_limit', 'cleanup_no_video',
  'cleanup_unsupported_media', 'cleanup_tools_unavailable', 'cleanup_ai_output_mismatch',
  'cleanup_ai_range_too_long', 'cleanup_timeout', 'credit_insufficient', 'auth_session_expired',
  'cleanup_ai_unavailable', 'cleanup_processing_failed', 'cleanup_ai_quote_changed']);

function runMedia(job, command, plan, launch, stopWorker) {
  const venvPython = path.join(process.env.VENV_DIR || 'D:/applications/momelo-post-processing/venv-py313', 'Scripts', 'python.exe');
  const exe = process.env.SUBTITLE_CLEANUP_PYTHON || process.env.POST_PROCESSING_PYTHON ||
    (process.platform === 'win32' ? (existsSync(venvPython) ? venvPython : 'python') : 'python3');
  return new Promise((resolve, reject) => {
    const signal = job.omni.signal;
    signal.throwIfAborted();
    const child = launch(exe, ['-B', '-u', worker, command, job.dir, JSON.stringify(plan)], {
      windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'ignore', 'pipe'],
    });
    const abort = () => stopWorker(child);
    signal.addEventListener('abort', abort, { once: true });
    let diagnostic = '';
    child.stderr.on('data', data => { diagnostic = (diagnostic + data).slice(-2048); });
    child.once('error', () => reject(Object.assign(new Error(), { code: 'cleanup_tools_unavailable' })));
    child.once('close', code => {
      signal.removeEventListener('abort', abort);
      if (!code && !signal.aborted) return resolve();
      const reason = diagnostic.match(/\bcleanup_[a-z_]+\b/g)?.find(key => safeErrors.has(key));
      reject(Object.assign(new Error(), { code: reason || 'cleanup_processing_failed' }));
    });
  });
}

async function finish(job, keepOutput) {
  clearTimeout(job.omni.timer);
  if (keepOutput || job.omni.dispatchStarted) {
    const files = await fs.readdir(job.dir).catch(() => []);
    // Canonical generation may finish its accepted operation after cancellation.
    // Leave its output and private directory to the usual retention sweep.
    const disposable = files.filter(f => !/^videotask_[a-f0-9]{20}\.mp4$/.test(f) &&
      !(keepOutput && f === 'output.mp4'));
    await Promise.all(disposable.map(f =>
      fs.rm(path.join(job.dir, f), { force: true }).catch(() => {})));
  } else await fs.rm(job.dir, { recursive: true, force: true }).catch(() => {});
  job.finishedAt = Date.now();
  job.active = false;
  delete job.omni.chunks;
}

export class SubtitleCleanupOmniJob {
  constructor({ generation, media, launch, stopWorker, maxRunMs }) {
    this.generation = generation;
    this.media = media || ((job, stage, plan) => runMedia(job, stage, plan, launch, stopWorker));
    this.maxRunMs = maxRunMs;
  }

  async bridge() {
    if (this.generation) return this.generation;
    return (await import('../generation/SubtitleCleanupOmniGeneration.js')).subtitleCleanupOmniGeneration;
  }

  armTimer(job) {
    clearTimeout(job.omni.timer);
    job.omni.timer = setTimeout(() => {
      job.errorCode = 'cleanup_timeout';
      const waiting = job.status === 'awaiting_confirmation';
      job.omni.controller.abort();
      if (waiting) {
        job.status = job.stage = 'failed';
        void finish(job, false);
      }
    }, this.maxRunMs);
    job.omni.timer.unref();
  }

  async fail(job, error) {
    if (job.status !== 'cancelled') {
      job.status = job.stage = 'failed';
      const unavailable = ['video_provider_credentials_missing', 'credit_pricing_unavailable',
        'video_model_unavailable'].includes(error.code);
      job.errorCode ||= unavailable ? 'cleanup_ai_unavailable' : safeErrors.has(error.code) ? error.code : 'cleanup_ai_failed';
    }
    await finish(job, false);
  }

  prepare(job, plan, verify, sourceDigest) {
    const controller = new AbortController();
    job.omni = { controller, signal: controller.signal };
    job.status = 'running';
    job.stage = 'inspecting';
    this.armTimer(job);
    this.prepareQuotes(job, plan, verify, sourceDigest).catch(error => this.fail(job, error));
  }

  async prepareQuotes(job, plan, verify, sourceDigest) {
    const bridge = await this.bridge();
    await this.media(job, 'prepare', plan);
    const parts = JSON.parse(await fs.readFile(path.join(job.dir, 'manifest.json'), 'utf8'));
    if (parts.length !== plan.segments.length) throw new Error('Missing clip');
    const chunks = [];
    for (const [segmentIndex, part] of parts.entries()) {
      const actorContext = await verify();
      job.omni.signal.throwIfAborted();
      const input = { jobId: job.id, segmentIndex, durationSeconds: part.durationSeconds,
        aspectRatio: '16:9', region: part.region, sourceDigest };
      const quoted = await bridge.quote({ ...input, actorContext });
      if (!quoted.quoteId || !Number.isFinite(quoted.estimatedCredits) || quoted.estimatedCredits < 0)
        throw Object.assign(new Error(), { code: 'cleanup_ai_unavailable' });
      chunks.push({ ...input, quoteId: quoted.quoteId, estimatedCredits: quoted.estimatedCredits,
        estimatedOutputUsd: quoted.estimatedOutputUsd, expiresAt: quoted.expiresAt });
    }
    job.omni.signal.throwIfAborted();
    job.omni.chunks = chunks;
    job.quoteSummary = { estimatedCredits: chunks.reduce((sum, c) => sum + c.estimatedCredits, 0),
      ...(chunks.every(c => Number.isFinite(c.estimatedOutputUsd)) && {
        estimatedOutputUsd: chunks.reduce((sum, c) => sum + c.estimatedOutputUsd, 0)
      }),
      billableSeconds: chunks.reduce((sum, c) => sum + c.durationSeconds, 0), segmentCount: chunks.length };
    await this.checkBalance(bridge, job, verify);
    job.omni.signal.throwIfAborted();
    job.status = job.stage = 'awaiting_confirmation';
    this.armTimer(job);
  }

  confirm(job, verify) {
    job.status = 'running';
    job.stage = 'repairing';
    this.armTimer(job);
    this.run(job, verify).catch(error => this.fail(job, error));
  }

  async run(job, verify) {
    const bridge = await this.bridge();
    const { signal, chunks } = job.omni;
    await this.checkBalance(bridge, job, verify);
    for (const chunk of chunks) {
      const actorContext = await verify();
      signal.throwIfAborted();
      const i = chunk.segmentIndex;
      let quoteId = chunk.quoteId;
      if (Date.parse(chunk.expiresAt) <= Date.now()) {
        const renewed = await bridge.quote({ ...chunk, actorContext });
        if (!renewed.quoteId || !Number.isFinite(renewed.estimatedCredits) ||
            renewed.estimatedCredits > chunk.estimatedCredits ||
            !Number.isFinite(renewed.estimatedOutputUsd) || renewed.estimatedOutputUsd > chunk.estimatedOutputUsd)
          throw Object.assign(new Error(), { code: 'cleanup_ai_quote_changed' });
        quoteId = renewed.quoteId;
        signal.throwIfAborted();
      }
      job.omni.dispatchStarted = true;
      await bridge.run({ ...chunk, quoteId, actorContext, reauthorizeIdentity: verify, signal,
        clipPath: path.join(job.dir, 'clip-' + i + '.mp4'),
        destination: path.join(job.dir, 'edited-' + i + '.mp4') });
      signal.throwIfAborted();
      job.progress = Math.floor(90 * (i + 1) / chunks.length);
    }
    job.stage = 'verifying';
    await this.media(job, 'compose', {});
    signal.throwIfAborted();
    job.status = job.stage = 'completed';
    job.progress = 100;
    await finish(job, true);
  }

  async checkBalance(bridge, job, verify) {
    const available = await bridge.availableCredits(await verify());
    if (!Number.isFinite(available) || available < job.quoteSummary.estimatedCredits)
      throw Object.assign(new Error(), { code: 'credit_insufficient' });
  }

  cancel(job) {
    const waiting = job.status === 'awaiting_confirmation';
    job.status = job.stage = 'cancelled';
    job.omni.controller.abort();
    if (waiting) void finish(job, false);
  }
}
