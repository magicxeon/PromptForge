import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { SUBTITLE_CLEANUP_DATA_DIR } from '../../config/paths.js';
import { SubtitleCleanupOmniJob } from './SubtitleCleanupOmniJob.js';

const workerPath = fileURLToPath(new URL('./repair.py', import.meta.url));
const maxBytes = 128 * 1024 * 1024;
const retention = 60 * 60 * 1000;
const maxRunMs = 30 * 60 * 1000;
const uuidDirectory = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const stages = new Set(['inspecting', 'repairing', 'verifying']);
const workerErrors = new Set(['cleanup_invalid_plan', 'cleanup_unsupported_media', 'cleanup_resource_limit',
  'cleanup_no_video', 'cleanup_processing_failed', 'cleanup_tools_unavailable']);

export function cleanupError(code, statusCode) {
  return Object.assign(new Error(code), { code, statusCode });
}

function validatePlan(raw) {
  if (typeof raw !== 'string' || raw.length > 4096) throw cleanupError('cleanup_invalid_plan', 400);
  let plan;
  try { plan = JSON.parse(raw); } catch { throw cleanupError('cleanup_invalid_plan', 400); }
  if (plan?.method !== undefined && !['local', 'omni'].includes(plan.method))
    throw cleanupError('cleanup_invalid_plan', 400);
  if (plan && Object.hasOwn(plan, 'segments')) {
    if (!Array.isArray(plan.segments) || !plan.segments.length || plan.segments.length > 16)
      throw cleanupError('cleanup_invalid_plan', 400);
    const segments = plan.segments.map(validateSegment).sort((a, b) => a.startSeconds - b.startSeconds);
    if (segments.some((item, i) => i > 0 && item.startSeconds < segments[i - 1].endSeconds))
      throw cleanupError('cleanup_invalid_plan', 400);
    if (plan.method === 'omni' && segments.some(s => s.endSeconds - s.startSeconds > 10.00000001))
      throw cleanupError('cleanup_ai_range_too_long', 400);
    return plan.method === 'omni' ? { method: 'omni', segments } : { segments };
  }
  if (plan?.method === 'omni') throw cleanupError('cleanup_invalid_plan', 400);
  return validateSegment(plan);
}

function validateSegment(plan) {
  const { x, y, width, height } = plan?.region ?? {};
  const { startSeconds, endSeconds } = plan ?? {};
  if (![x, y, width, height, startSeconds, endSeconds].every(Number.isFinite)
      || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1.000001 || y + height > 1.000001
      || startSeconds < 0 || endSeconds <= startSeconds || endSeconds > 600) {
    throw cleanupError('cleanup_invalid_plan', 400);
  }
  return { region: { x, y, width, height }, startSeconds, endSeconds };
}

async function writeVideo(stream, destination, hash) {
  const file = await fs.open(destination, 'wx', 0o600);
  let size = 0;
  let header = Buffer.alloc(0);
  try {
    for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > maxBytes) throw cleanupError('cleanup_upload_too_large', 413);
      if (header.length < 12) {
        header = Buffer.concat([header, chunk.subarray(0, 12 - header.length)]);
        if (header.length === 12 && header.toString('ascii', 4, 8) !== 'ftyp') {
          throw cleanupError('cleanup_unsupported_media', 415);
        }
      }
      await file.writeFile(chunk);
      hash?.update(chunk);
    }
    if (size < 12) throw cleanupError('cleanup_unsupported_media', 415);
  } finally { await file.close(); }
}

function stopWorker(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    killer.on('error', () => child.kill());
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill(); }
  }
}

function view(job) {
  const { id, status, progress, stage, errorCode } = job;
  return { id, status, progress, stage, ...(job.omni ? { method: 'omni' } : {}),
    ...job.quoteSummary, ...(errorCode ? { errorCode } : {}) };
}

export class SubtitleCleanupService {
  constructor({ root = SUBTITLE_CLEANUP_DATA_DIR, launch = spawn, omniGeneration, omniMedia } = {}) {
    this.root = path.resolve(root);
    this.jobs = new Map();
    this.launch = launch;
    this.omni = new SubtitleCleanupOmniJob({ generation: omniGeneration, media: omniMedia,
      launch, stopWorker, maxRunMs });
    this.sweepTimer = setInterval(() => this.sweep().catch(() => {}), 300000);
    this.sweepTimer.unref();
  }

  async sweep() {
    const cutoff = Date.now() - retention;
    for (const [id, job] of this.jobs) {
      if (!job.active && job.finishedAt < cutoff) this.jobs.delete(id);
    }
    const entries = await fs.readdir(this.root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !uuidDirectory.test(entry.name)) continue;
      const dir = path.join(this.root, entry.name);
      const job = this.jobs.get(entry.name);
      if (job?.active) continue;
      const expiryBase = job?.finishedAt ?? (await fs.stat(dir).catch(() => null))?.mtimeMs;
      if (expiryBase < cutoff) {
        await fs.rm(dir, { recursive: true, force: true });
        this.jobs.delete(entry.name);
      }
    }
  }

  async create(owner, stream, rawPlan, verify) {
    const plan = validatePlan(rawPlan);
    if (Number(stream.headers['content-length']) > maxBytes) throw cleanupError('cleanup_upload_too_large', 413);
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    await this.sweep();
    const active = [...this.jobs.values()].filter(job => job.active);
    if (active.length >= 2 || active.some(job => job.owner === owner) || this.jobs.size >= 32) {
      throw cleanupError('cleanup_capacity', 429);
    }
    const id = randomUUID();
    const dir = path.join(this.root, id);
    const job = { id, dir, owner, active: true, status: 'queued', progress: 0, stage: 'queued' };
    this.jobs.set(id, job);
    try {
      await fs.mkdir(dir, { mode: 0o700 });
      const hash = plan.method === 'omni' ? createHash('sha256') : null;
      await writeVideo(stream, path.join(dir, 'input.mp4'), hash);
      await verify();
      if (hash) this.omni.prepare(job, plan, verify, hash.digest('hex'));
      else this.start(job, plan);
      return view(job);
    } catch (error) {
      this.jobs.delete(id);
      await fs.rm(dir, { recursive: true, force: true });
      throw error;
    }
  }

  start(job, plan) {
    const input = path.join(job.dir, 'input.mp4');
    const output = path.join(job.dir, 'output.mp4');
    const localPython = path.join(process.env.VENV_DIR || 'D:/applications/momelo-post-processing/venv-py313', 'Scripts', 'python.exe');
    const python = process.env.SUBTITLE_CLEANUP_PYTHON || process.env.POST_PROCESSING_PYTHON ||
      (process.platform === 'win32' ? (existsSync(localPython) ? localPython : 'python') : 'python3');
    const child = this.launch(python, ['-u', workerPath, input, output, JSON.stringify(plan)], {
      windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
    });
    job.child = child;
    job.status = 'running';
    job.stage = 'inspecting';
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      if (job.status !== 'running') return;
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (stages.has(event.stage) && Number.isFinite(event.progress)) {
        job.stage = event.stage;
        job.progress = Math.max(job.progress, Math.min(99, Math.floor(event.progress)));
      }
    });
    let diagnostic = '';
    child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-4096); });
    child.on('error', () => { job.errorCode = 'cleanup_tools_unavailable'; });
    const timer = setTimeout(() => {
      job.errorCode = 'cleanup_timeout';
      stopWorker(child);
    }, maxRunMs);
    timer.unref();
    child.on('close', async code => {
      clearTimeout(timer);
      lines.close();
      const result = await fs.stat(output).catch(() => null);
      if (job.status !== 'cancelled') {
        if (code === 0 && result?.isFile() && result.size > 0 && !job.errorCode) {
          job.status = job.stage = 'completed';
          job.progress = 100;
        } else {
          job.status = job.stage = 'failed';
          const found = diagnostic.match(/\bcleanup_[a-z_]+\b/g)?.find(value => workerErrors.has(value));
          job.errorCode ||= found || 'cleanup_processing_failed';
        }
      }
      if (job.status === 'completed') await fs.rm(input, { force: true }).catch(() => {});
      else await fs.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      job.finishedAt = Date.now();
      job.child = null;
      job.active = false;
    });
  }

  owned(owner, id) {
    const job = this.jobs.get(id);
    if (!job || job.owner !== owner || job.finishedAt < Date.now() - retention) throw cleanupError('cleanup_not_found', 404);
    return job;
  }

  status(owner, id) { return view(this.owned(owner, id)); }

  confirm(owner, id, body, verify) {
    const job = this.owned(owner, id);
    if (job.status !== 'awaiting_confirmation' || body?.confirmed !== true ||
        body.estimatedCredits !== job.quoteSummary?.estimatedCredits)
      throw cleanupError('cleanup_ai_confirmation_required', 409);
    this.omni.confirm(job, verify);
    return view(job);
  }

  cancel(owner, id) {
    const job = this.owned(owner, id);
    if (job.omni && ['running', 'awaiting_confirmation'].includes(job.status)) {
      this.omni.cancel(job);
    } else if (job.status === 'running') {
      job.status = job.stage = 'cancelled';
      stopWorker(job.child);
    }
    return view(job);
  }

  output(owner, id) {
    const job = this.owned(owner, id);
    if (job.status !== 'completed') throw cleanupError('cleanup_output_unavailable', 409);
    return path.join(job.dir, 'output.mp4');
  }
}
