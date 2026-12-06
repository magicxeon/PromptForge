import crypto from 'node:crypto';
import { promises as fs, createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { OUTPUTS_DIR, SUBTITLE_CLEANUP_DATA_DIR } from '../../config/paths.js';
import { assetRepo } from '../../repositories/assets/AssetRepository.js';
import { videoPosterService } from './VideoPosterService.js';
import { videoMediaProbeService } from './VideoMediaProbeService.js';

const DEFAULT_MAX_BYTES = 500 * 1024 * 1024;

export class CinematicVideoAssetService {
  constructor({
    assetRepository = assetRepo,
    posterService = videoPosterService,
    probeService = videoMediaProbeService,
    outputsDirectory = OUTPUTS_DIR,
    subtitleCleanupDirectory = SUBTITLE_CLEANUP_DATA_DIR,
    fetchImpl = globalThis.fetch,
    maxBytes = DEFAULT_MAX_BYTES,
    readinessTtlMs = 30_000,
    clock = Date.now
  } = {}) {
    this.assetRepository = assetRepository;
    this.posterService = posterService;
    this.probeService = probeService;
    this.outputsDirectory = outputsDirectory;
    this.subtitleCleanupDirectory = subtitleCleanupDirectory;
    this.fetchImpl = fetchImpl;
    this.maxBytes = maxBytes;
    this.readinessTtlMs = readinessTtlMs;
    this.clock = clock;
    this.readiness = null;
  }

  async assertReady() {
    const now = this.clock();
    if (this.readiness && now - this.readiness.checkedAt < this.readinessTtlMs) {
      return this.readiness.promise;
    }
    const promise = Promise.all([
      this.probeService.assertAvailable?.(),
      this.posterService.assertAvailable?.()
    ]).then(() => true);
    this.readiness = { checkedAt: now, promise };
    return promise;
  }

  async persistVideoOutput({ task, output }) {
    if (task.commercialOperation === 'subtitle_cleanup') {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(task.projectId)
        || !/^videotask_[a-f0-9]{20}$/.test(task.id) || !output?.filePath || output.mimeType !== 'video/mp4') {
        throw new Error('Invalid private cleanup output');
      }
      const directory = path.join(this.subtitleCleanupDirectory, task.projectId);
      if (await fs.realpath(directory) !== path.join(await fs.realpath(this.subtitleCleanupDirectory), task.projectId))
        throw new Error('Invalid private cleanup directory');
      const target = path.join(directory, task.id + '.mp4');
      const temporary = target + '.' + crypto.randomUUID() + '.partial';
      try {
        await copyBoundedFile(output.filePath, temporary, 32 * 1024 * 1024);
        await fs.rename(temporary, target);
      } finally {
        await fs.rm(temporary, { force: true });
      }
      return { id: task.id, mimeType: 'video/mp4' };
    }
    const existing = await this.assetRepository.findBySourceJobIdForOwner(task.id, task.ownerUserId, 'cinematic_video_output');
    if (existing) return toOutputAsset(await this.#ensureMediaEvidence(existing, task, output));
    const extension = extensionForMime(output?.mimeType);
    const relativeKey = path.posix.join('cinematic-video', safeSegment(task.ownerUserId), `${safeSegment(task.id)}${extension}`);
    const destination = path.resolve(this.outputsDirectory, ...relativeKey.split('/'));
    assertWithin(destination, this.outputsDirectory);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    const temporary = `${destination}.partial`;
    try {
      if (output?.filePath) await copyBoundedFile(output.filePath, temporary, this.maxBytes);
      else await downloadBounded(output?.temporaryProviderUrl, temporary, this.fetchImpl, this.maxBytes);
      const stat = await fs.stat(temporary);
      const contentHash = await hashFile(temporary);
      await fs.rename(temporary, destination);
      const publicUrl = `/outputs/${relativeKey}`;
      const asset = await this.assetRepository.create({
        assetType: 'cinematic_video_output',
        storageKey: relativeKey,
        publicUrl,
        mimeType: output.mimeType || 'video/mp4',
        sizeBytes: stat.size,
        width: output.width || null,
        height: output.height || null,
        sourceJobId: task.id,
        metadata: {
          immutable: true,
          contentHash,
          durationSeconds: output.durationSeconds || null,
          fps: output.fps || null,
          hasAudio: Boolean(output.hasAudio),
          providerTaskId: task.providerTaskId,
          providerOperationId: task.providerOperationId,
          projectId: task.projectId,
          sceneId: task.sceneId,
          shotId: task.shotId,
          attemptId: task.attemptId,
          characterAttributions: Array.isArray(task.submittedRequest?.characterAttributions)
            ? task.submittedRequest.characterAttributions
            : [],
          technicalProbe: {
            schemaVersion: 1,
            probeVersion: 'ffprobe-video-v1',
            status: 'pending'
          }
        }
      }, { userId: task.ownerUserId, username: task.ownerUsername, role: 'user' });
      try {
        return toOutputAsset(await this.#ensureMediaEvidence(asset, task, output));
      } catch (error) {
        error.outputAsset ||= toOutputAsset(await this.assetRepository.findByIdForOwner(asset.id, task.ownerUserId) || asset);
        throw error;
      }
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async #ensureMediaEvidence(asset, task, output) {
    const probed = await this.#ensureTechnicalProbe(asset, task);
    return this.#ensurePoster(probed, task, {
      ...output,
      durationSeconds: probed.metadata?.technicalProbe?.durationSeconds
        || output?.durationSeconds
        || probed.metadata?.durationSeconds
    });
  }

  async #ensureTechnicalProbe(asset, task) {
    if (asset.metadata?.technicalProbe?.status === 'passed') return asset;
    const videoPath = resolveStoragePath(this.outputsDirectory, asset.storageKey);
    try {
      const technicalProbe = await this.probeService.probe({ videoPath });
      return this.assetRepository.update(asset.id, draft => {
        draft.width = technicalProbe.width;
        draft.height = technicalProbe.height;
        draft.sizeBytes = technicalProbe.sizeBytes || draft.sizeBytes;
        draft.metadata = {
          ...(draft.metadata || {}),
          durationSeconds: technicalProbe.durationSeconds,
          fps: technicalProbe.fps,
          hasAudio: technicalProbe.hasAudio,
          technicalProbe
        };
      });
    } catch (error) {
      const failedAsset = await this.assetRepository.update(asset.id, draft => {
        draft.metadata = {
          ...(draft.metadata || {}),
          technicalProbe: {
            schemaVersion: 1,
            probeVersion: 'ffprobe-video-v1',
            status: 'failed',
            errorCode: error?.code || 'video_probe_failed',
            probedAt: new Date().toISOString()
          }
        };
      });
      error.outputAsset = toOutputAsset(failedAsset);
      throw error;
    }
  }

  async #ensurePoster(asset, task, output) {
    const videoPath = resolveStoragePath(this.outputsDirectory, asset.storageKey);
    const posterKey = path.posix.join(
      'cinematic-video',
      safeSegment(task.ownerUserId),
      `${safeSegment(task.id)}.poster.webp`
    );
    const posterPath = resolveStoragePath(this.outputsDirectory, posterKey);
    const expectedPosterUrl = `/outputs/${posterKey}`;
    const currentPosterUrl = asset.metadata?.posterUrl || asset.thumbnailUrl || null;
    if (await isNonEmptyFile(posterPath)) {
      if (currentPosterUrl === expectedPosterUrl) return asset;
      const posterStat = await fs.stat(posterPath);
      return this.assetRepository.update(asset.id, draft => {
        draft.thumbnailUrl = expectedPosterUrl;
        draft.metadata = {
          ...(draft.metadata || {}),
          posterUrl: expectedPosterUrl,
          posterMimeType: 'image/webp',
          posterSizeBytes: posterStat.size
        };
      });
    }
    const poster = await this.posterService.generatePoster({
      videoPath,
      posterPath,
      durationSeconds: output?.durationSeconds || asset.metadata?.durationSeconds || task.submittedRequest?.durationSeconds
    });
    return this.assetRepository.update(asset.id, draft => {
      draft.thumbnailUrl = expectedPosterUrl;
      draft.metadata = {
        ...(draft.metadata || {}),
        posterUrl: expectedPosterUrl,
        posterMimeType: poster.mimeType,
        posterSizeBytes: poster.sizeBytes,
        posterFrameTimestamp: poster.frameTimestamp
      };
    });
  }
}

async function copyBoundedFile(sourcePath, destination, maxBytes) {
  const source = path.resolve(String(sourcePath || ''));
  let stat;
  try {
    stat = await fs.stat(source);
  } catch {
    throw mediaError('video_media_copy_failed', 'Provider video could not be copied.', true);
  }
  if (!stat.isFile() || stat.size <= 0 || stat.size > maxBytes) throw mediaError('video_media_size_invalid', 'Video file size is invalid.');
  try {
    await pipeline(createReadStream(source), createWriteStream(destination, { flags: 'wx' }));
  } catch {
    throw mediaError('video_media_copy_failed', 'Provider video could not be copied.', true);
  }
}

async function downloadBounded(rawUrl, destination, fetchImpl, maxBytes) {
  let url;
  try { url = new URL(String(rawUrl || '')); } catch { throw mediaError('video_provider_url_invalid', 'Provider video URL is invalid.'); }
  if (url.protocol !== 'https:') throw mediaError('video_provider_url_invalid', 'Provider video URL must use HTTPS.');
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(120000), redirect: 'error' });
  } catch {
    throw mediaError('video_provider_download_failed', 'Provider video could not be downloaded.', true);
  }
  if (!response.ok || !response.body) throw mediaError('video_provider_download_failed', 'Provider video could not be downloaded.', true);
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) throw mediaError('video_media_size_invalid', 'Provider video exceeds the storage limit.');
  let bytes = 0;
  const limiter = new Transform({ transform(chunk, _encoding, callback) {
    bytes += chunk.length;
    callback(bytes > maxBytes ? mediaError('video_media_size_invalid', 'Provider video exceeds the storage limit.') : null, chunk);
  } });
  try {
    await pipeline(Readable.fromWeb(response.body), limiter, createWriteStream(destination, { flags: 'wx' }));
  } catch (error) {
    if (error?.code === 'video_media_size_invalid') throw error;
    throw mediaError('video_provider_download_failed', 'Provider video could not be downloaded.', true);
  }
  if (bytes <= 0) throw mediaError('video_provider_download_empty', 'Provider video is empty.', true);
}

async function hashFile(filePath) {
  const hash = crypto.createHash('sha256');
  await pipeline(createReadStream(filePath), new Transform({ transform(chunk, _encoding, callback) { hash.update(chunk); callback(); } }));
  return hash.digest('hex');
}

function toOutputAsset(asset) {
  return {
    id: asset.id,
    assetId: asset.id,
    assetVersionId: asset.id,
    publicUrl: asset.publicUrl,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    contentHash: asset.metadata?.contentHash || null,
    posterUrl: asset.metadata?.posterUrl || asset.thumbnailUrl || null,
    thumbnailUrl: asset.metadata?.posterUrl || asset.thumbnailUrl || null,
    width: asset.width || null,
    height: asset.height || null,
    durationSeconds: asset.metadata?.technicalProbe?.durationSeconds || asset.metadata?.durationSeconds || null,
    technicalProbe: asset.metadata?.technicalProbe || null
  };
}

function resolveStoragePath(outputsDirectory, storageKey) {
  const resolved = path.resolve(outputsDirectory, ...String(storageKey || '').split('/'));
  assertWithin(resolved, outputsDirectory);
  return resolved;
}

async function isNonEmptyFile(filePath) {
  const stat = await fs.stat(filePath).catch(() => null);
  return Boolean(stat?.isFile() && stat.size > 0);
}

function extensionForMime(mimeType) {
  if (mimeType === 'video/webm') return '.webm';
  return '.mp4';
}

function safeSegment(value) {
  const safe = String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!safe) throw mediaError('video_storage_key_invalid', 'Video storage identity is invalid.');
  return safe;
}

function assertWithin(target, root) {
  const relative = path.relative(path.resolve(root), target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw mediaError('video_storage_path_invalid', 'Video storage path is invalid.');
}

function mediaError(code, message, retryable = false) {
  return Object.assign(new Error(message), { code, category: 'media', retryable });
}

export const cinematicVideoAssetService = new CinematicVideoAssetService();
