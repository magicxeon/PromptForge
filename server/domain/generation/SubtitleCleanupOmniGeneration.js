import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { SUBTITLE_CLEANUP_DATA_DIR } from '../../config/paths.js';
import { videoGenerationApplicationService } from './VideoGenerationApplicationService.js';

const capability = 'subtitle_cleanup';
const invalid = () => Object.assign(new Error('Invalid subtitle cleanup request.'), { code: 'cleanup_invalid_plan' });
const terminal = new Set(['completed', 'failed', 'cancelled', 'expired', 'reconciliation_required']);

function parameters({ actorContext, durationSeconds, aspectRatio, region, jobId, segmentIndex, sourceDigest }) {
  if (!actorContext?.userId || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(jobId)
    || !Number.isInteger(segmentIndex) || segmentIndex < 0 || segmentIndex >= 16
    || !Number.isInteger(durationSeconds) || durationSeconds < 3 || durationSeconds > 10
    || aspectRatio !== '16:9' || !/^[a-f0-9]{64}$/.test(sourceDigest)) throw invalid();
  const { x, y, width, height } = region || {};
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0
    || x + width > 1.000001 || y + height > 1.000001) throw invalid();
  const bounds = [x, y, x + width, y + height].map(n => (100 * n).toFixed(3) + '%').join(', ');
  const prompt = 'Remove burned-in subtitles only in this rectangle (left, top, right, bottom from the top-left): '
    + bounds + '. Reconstruct the moving background and clothing texture in every frame. Match the original '
    + 'motion, faces, lighting, camera, composition, timing, and clip length. Keep all other details intact.';
  return {
    input: { providerId: 'gemini', modelId: 'gemini-omni-1.2-flash', commercialOperation: capability,
      operation: 'video_edit', inputMode: 'video_edit', resolution: '720p', aspectRatio,
      durationSeconds, audioMode: 'none', prompt },
    workflow: { capability, generationMode: capability, projectId: jobId, sceneId: String(segmentIndex), sourceDigest }
  };
}

export class SubtitleCleanupOmniGeneration {
  constructor({ generation = videoGenerationApplicationService, root = SUBTITLE_CLEANUP_DATA_DIR } = {}) {
    this.generation = generation;
    this.root = root;
  }

  async quote(options) {
    const { input, workflow } = parameters(options);
    const { estimate, account } = await this.generation.quote(input, options.actorContext, workflow);
    return { quoteId: estimate.estimateId, estimatedCredits: estimate.estimatedCredits,
      availableCredits: account.availableCredits, estimatedOutputUsd: estimate.breakdown.providerCostUsd, expiresAt: estimate.expiresAt };
  }

  async availableCredits(actorContext) {
    if (!actorContext?.userId) throw invalid();
    const account = await this.generation.creditService.getAccount(actorContext.userId);
    return account.availableCredits;
  }

  async run(options) {
    const { input, workflow } = parameters(options);
    const { jobId, segmentIndex, clipPath, destination, actorContext, quoteId, signal } = options;
    const dir = path.resolve(this.root, jobId);
    if (!quoteId || clipPath !== path.join(dir, 'clip-' + segmentIndex + '.mp4')
      || destination !== path.join(dir, 'edited-' + segmentIndex + '.mp4')) throw invalid();
    workflow.assertDispatchAllowed = async () => {
      signal?.throwIfAborted();
      const current = await options.reauthorizeIdentity();
      if (current?.userId !== actorContext.userId) throw Object.assign(new Error('Session expired.'), { code: 'auth_session_expired' });
      signal?.throwIfAborted();
    };
    workflow.readClip = async () => {
      signal?.throwIfAborted();
      if (await fs.realpath(clipPath) !== path.join(await fs.realpath(this.root), jobId, path.basename(clipPath))) throw invalid();
      const file = await fs.open(clipPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size <= 0 || stat.size > 12 * 1024 * 1024) throw invalid();
        const clip = await file.readFile();
        if (clip.toString('ascii', 4, 8) !== 'ftyp') throw invalid();
        return clip;
      } finally { await file.close(); }
    };
    signal?.throwIfAborted();
    let task = await this.generation.submit({ ...input, estimateId: quoteId,
      idempotencyKey: 'cleanup:' + jobId + ':' + segmentIndex }, actorContext, workflow);
    // Cancellation prevents further submissions. An accepted edit still needs terminal settlement.
    while (!terminal.has(task.status)) {
      await delay(5000);
      task = await this.generation.getAndPoll(task.id, actorContext);
    }
    if (task.status === 'completed' && task.billingStatus === 'reserved') {
      task = await this.generation.getAndPoll(task.id, actorContext);
    }
    if (task.status !== 'completed' || !/^videotask_[a-f0-9]{20}$/.test(task.id)
      || task.outputAsset?.id !== task.id) {
      throw Object.assign(new Error('Omni video edit did not complete.'), { code: 'cleanup_ai_failed' });
    }
    signal?.throwIfAborted();
    const temp = destination + '.' + randomUUID() + '.partial';
    try {
      await fs.copyFile(path.join(dir, task.id + '.mp4'), temp, fs.constants.COPYFILE_EXCL);
      await fs.rename(temp, destination);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }
}

export const subtitleCleanupOmniGeneration = new SubtitleCleanupOmniGeneration();
