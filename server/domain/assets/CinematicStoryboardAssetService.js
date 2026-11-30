import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { OUTPUTS_DIR } from '../../config/paths.js';
import { cinematicWorkflowPolicy } from '../../config/cinematicRewampConfiguration.js';
import { assetRepo } from '../../repositories/assets/AssetRepository.js';
import { generationResultRepo } from '../../repositories/generation/GenerationResultRepository.js';
import { normalizeProviderOutputProvenance } from '../generation/ProviderOutputProvenance.js';
import { deriveStoryboardVideoCompatibility } from '../cinematic/CinematicStoryboardSourceCompatibility.js';
import { normalizeStoryboardRenderStyle } from '../cinematic/CinematicStoryboardRenderStyle.js';
import { normalizeCinematicSceneReference } from '../cinematic/CinematicSceneEnvironment.js';

export class CinematicStoryboardAssetService {
  constructor({
    assetRepository = assetRepo,
    generationHistory,
    generationResults = generationResultRepo,
    outputsDirectory = OUTPUTS_DIR,
    providerRegistry,
    clock = () => new Date()
  } = {}) {
    this.assetRepository = assetRepository;
    this.generationHistory = generationHistory;
    this.generationResults = generationResults;
    this.outputsDirectory = outputsDirectory;
    this.providerRegistry = providerRegistry;
    this.clock = clock;
  }

  async #sceneAsset(value, actorContext) {
    const binding = normalizeCinematicSceneReference(value);
    if (!binding) return null;
    if (!actorContext?.userId) throw sourceError('actor_required', 'An active actor is required.', 401);
    const asset = await this.assetRepository.findByIdForOwner(binding.assetId, actorContext.userId);
    if (!asset || asset.status === 'deleted' || !(asset.assetType === 'cinematic_storyboard_source' && asset.metadata?.immutable === true
        || isStorySceneUpload(asset, actorContext.userId))
      || asset.metadata?.contentHash !== binding.contentHash || !asset.publicUrl) {
      throw sourceError('cinematic_scene_source_unavailable', 'The approved Scene reference is unavailable.', 409);
    }
    return {binding,asset};
  }

  async resolveSceneReference(value, actorContext) {
    const approved = await this.#sceneAsset(value, actorContext);
    if (!approved) return null;
    const {binding, asset} = approved;
    await verifyStoryboardAssetContent(asset, { outputsDirectory: this.outputsDirectory });
    return { ...binding, referenceValue: asset.publicUrl };
  }

  async sceneImageForShotPlanning(value, actorContext, byteBudget) {
    const limits = cinematicWorkflowPolicy.authoring.sceneLooksheetForWriting;
    const approved = await this.#sceneAsset(value, actorContext);
    if (!approved) throw sourceError('cinematic_scene_source_unavailable','Review the approved Scene image.',409);
    const content = await loadVerifiedStoryboardAssetContent(approved.asset, {
      outputsDirectory:this.outputsDirectory, maximumBytes:limits.maximumSourceBytes
    });
    try {
      const input = sharp(content.bytes,{limitInputPixels:limits.maximumPixels,failOn:'error'});
      const metadata = await input.metadata();
      if (!['png','jpeg','webp'].includes(metadata.format)) throw new Error();
      const policy = cinematicWorkflowPolicy.authoring.firstFrameAnalysis;
      const profiles = byteBudget === undefined ? [[1,limits.jpegQuality]] : policy.jpegProfiles;
      for (const [scale,quality] of profiles) {
        const side = Math.round(scale * (byteBudget === undefined ? limits.maximumSide : policy.maximumSide));
        const preview = await input.clone().rotate().resize({width:side,height:side,fit:'inside',withoutEnlargement:true})
          .flatten({background:'#ffffff'}).jpeg({quality}).toBuffer();
        if (byteBudget === undefined || preview.length <= byteBudget) {
          return {mimeType:'image/jpeg',data:preview.toString('base64')};
        }
      }
      throw new Error('Analysis image exceeds transfer budget');
    } catch {
      throw sourceError('cinematic_scene_source_unavailable','The approved Scene image could not be read for Shot planning.',409);
    }
  }

  async getGenerationPreview(jobId, actorContext) {
    if (!actorContext?.userId || !actorContext?.username) throw sourceError('actor_required', 'An active actor is required.', 401);
    const result = this.generationHistory
      ? await this.generationHistory.getById(jobId)
      : await this.generationResults.findStoryboardSourceForOwner(jobId, actorContext);
    if (!result || result.username !== actorContext.username || !result.imageUrl) return null;
    return { jobId, imageUrl: result.imageUrl, thumbnailUrl: result.thumbnailUrl || result.imageUrl };
  }

  async approveSceneUpload(assetId, actorContext) {
    if (!actorContext?.userId || typeof assetId !== 'string' || !assetId || assetId.length>160) {
      throw sourceError('cinematic_scene_source_unavailable','Select an uploaded scene image.',404);
    }
    const asset = await this.assetRepository.findByIdForOwner(assetId,actorContext.userId);
    if (!isStorySceneUpload(asset,actorContext.userId)) throw sourceError('cinematic_scene_source_unavailable','The scene image is unavailable.',404);
    await loadVerifiedStoryboardAssetContent(asset, {
      outputsDirectory: this.outputsDirectory,
      maximumBytes: cinematicWorkflowPolicy.authoring.sceneLooksheetForWriting.maximumSourceBytes
    });
    return {...toApprovedSource(asset),sourceJobId:null};
  }

  async approveGenerationResult({ jobId }, actorContext) {
    const actorUserId = String(actorContext?.userId || '').trim();
    const actorUsername = String(actorContext?.username || '').trim();
    if (!actorUserId || !actorUsername) throw sourceError('actor_required', 'An active actor is required.', 401);
    const normalizedJobId = String(jobId || '').trim();
    if (!normalizedJobId) throw sourceError('cinematic_storyboard_source_required', 'A Storyboard Generation Job is required.');

    const existing = await this.assetRepository.findBySourceJobIdForOwner(
      normalizedJobId,
      actorUserId,
      'cinematic_storyboard_source'
    );
    if (existing) return toApprovedSource(existing);

    const history = this.generationHistory
      ? await this.generationHistory.getById(normalizedJobId)
      : await this.generationResults.findStoryboardSourceForOwner(normalizedJobId, actorContext);
    if (!history || history.username !== actorUsername || !history.imageUrl) {
      throw sourceError('cinematic_storyboard_source_unavailable', 'Storyboard source is unavailable.', 404);
    }
    const relativeStorageKey = normalizeOutputStorageKey(history.imageUrl);
    const absolutePath = path.resolve(this.outputsDirectory, relativeStorageKey);
    if (!isWithin(absolutePath, this.outputsDirectory)) {
      throw sourceError('cinematic_storyboard_source_unavailable', 'Storyboard source path is invalid.', 400);
    }
    let buffer;
    try {
      buffer = await fs.readFile(absolutePath);
    } catch {
      throw sourceError('cinematic_storyboard_source_unavailable', 'Storyboard source file is unavailable.', 404);
    }
    const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');
    const providerOutputProvenance = normalizeProviderOutputProvenance(history.providerOutputProvenance);
    const videoCompatibility = deriveStoryboardVideoCompatibility({
      providerOutputProvenance,
      ...(this.providerRegistry ? { providerRegistry: this.providerRegistry } : {}),
      now: this.clock()
    });
    const asset = await this.assetRepository.create({
      assetType: 'cinematic_storyboard_source',
      storageKey: relativeStorageKey,
      publicUrl: history.imageUrl,
      thumbnailUrl: history.thumbnailUrl || history.imageUrl,
      mimeType: history.mimeType || inferMimeType(history.imageUrl),
      sizeBytes: buffer.length,
      width: history.width || null,
      height: history.height || null,
      sourceJobId: normalizedJobId,
      metadata: {
        immutable: true,
        contentHash,
        generationMode: history.generationMode || null,
        operationPurpose: 'cinematic_storyboard_still',
        storyboardRenderStyle: normalizeStoryboardRenderStyle(history.storyboardRenderStyle),
        providerOutputProvenance,
        videoCompatibility
      }
    }, actorContext);
    return toApprovedSource(asset);
  }
}

function isStorySceneUpload(asset, userId) {
  const prefix = 'references/' + encodeURIComponent(userId) + '/';
  return asset?.assetType === 'generation_reference' && asset.status === 'active' &&
    asset.metadata?.sourceMode === 'story-scene' && asset.metadata?.role === 'style_reference' &&
    typeof asset.storageKey === 'string' && asset.storageKey.startsWith(prefix) &&
    /^[\w.-]+\.(png|jpe?g|webp)$/i.test(asset.storageKey.slice(prefix.length)) &&
    asset.publicUrl === '/outputs/' + asset.storageKey && /^[a-f0-9]{64}$/.test(asset.metadata.contentHash);
}

function toApprovedSource(asset) {
  const contentHash = String(asset.metadata?.contentHash || '');
  return {
    assetId: asset.id,
    assetVersionId: asset.id,
    sourceJobId: asset.sourceJobId,
    imageUrl: asset.publicUrl,
    thumbnailUrl: asset.thumbnailUrl || asset.publicUrl,
    contentHash,
    sourceFingerprint: createStoryboardSourceFingerprint(asset),
    storyboardRenderStyle: asset.metadata?.storyboardRenderStyle || null,
    providerOutputProvenance: normalizeProviderOutputProvenance(asset.metadata?.providerOutputProvenance),
    videoCompatibility: normalizeVideoCompatibility(asset.metadata?.videoCompatibility),
    approvedAt: asset.createdAt
  };
}

export function createStoryboardSourceFingerprint(asset) {
  const contentHash = String(asset?.metadata?.contentHash || '');
  return crypto.createHash('sha256')
    .update(`${asset?.id || ''}:${asset?.sourceJobId || ''}:${contentHash}`)
    .digest('hex');
}

export async function verifyStoryboardAssetContent(asset, {
  outputsDirectory = OUTPUTS_DIR
} = {}) {
  const verified = await loadVerifiedStoryboardAssetContent(asset, { outputsDirectory });
  return { contentHash: verified.contentHash, sizeBytes: verified.sizeBytes };
}

export async function loadVerifiedStoryboardAssetContent(asset, {
  outputsDirectory = OUTPUTS_DIR, maximumBytes
} = {}) {
  const storageKey = String(asset?.storageKey || '').replace(/\\/g, '/');
  const expectedHash = String(asset?.metadata?.contentHash || '').trim();
  if (!storageKey || storageKey.split('/').includes('..') || !expectedHash) {
    throw sourceError(
      'cinematic_storyboard_source_content_unverifiable',
      'Storyboard source content authority is incomplete.',
      409
    );
  }
  const absolutePath = path.resolve(outputsDirectory, storageKey);
  if (!isWithin(absolutePath, outputsDirectory)) {
    throw sourceError(
      'cinematic_storyboard_source_content_unverifiable',
      'Storyboard source content path is invalid.',
      409
    );
  }
  let buffer;
  try {
    if (maximumBytes) {
      const [root, actual] = await Promise.all([fs.realpath(outputsDirectory),fs.realpath(absolutePath)]);
      if (!isWithin(actual,root)) throw new Error();
      let size=0;
      const chunks=[];
      const file=await fs.open(actual,'r');
      try {
        if (!(await file.stat()).isFile()) throw new Error();
        for await (const chunk of file.createReadStream({autoClose:false,end:maximumBytes})) {
          size+=chunk.length;
          if (size>maximumBytes) throw new Error();
          chunks.push(chunk);
        }
        buffer=Buffer.concat(chunks,size);
      } finally { await file.close(); }
    } else buffer = await fs.readFile(absolutePath);
  } catch {
    throw sourceError(
      'cinematic_storyboard_source_content_unavailable',
      'Storyboard source content is unavailable.',
      409
    );
  }
  const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');
  if (contentHash !== expectedHash || (Number(asset?.sizeBytes) > 0 && buffer.length !== Number(asset.sizeBytes))) {
    throw sourceError(
      'cinematic_storyboard_source_content_changed',
      'Storyboard source content no longer matches the approved Asset.',
      409
    );
  }
  return { bytes: buffer, contentHash, sizeBytes: buffer.length };
}

function normalizeVideoCompatibility(value) {
  if (!value || value.targetId !== 'modelark-seedance-2') return null;
  return {
    targetId: 'modelark-seedance-2',
    status: value.status === 'eligible_internal_testing' ? value.status : 'not_qualified',
    reasonCode: value.reasonCode ? String(value.reasonCode).slice(0, 120) : null,
    sourceProviderId: value.sourceProviderId ? String(value.sourceProviderId).slice(0, 120) : null,
    sourceModelId: value.sourceModelId ? String(value.sourceModelId).slice(0, 200) : null,
    generatedAt: value.generatedAt || null,
    validUntil: value.validUntil || null,
    originalBytesPreserved: value.originalBytesPreserved === true
  };
}

function normalizeOutputStorageKey(imageUrl) {
  const value = String(imageUrl || '').replace(/\\/g, '/');
  if (!value.startsWith('/outputs/')) {
    throw sourceError('cinematic_storyboard_source_unavailable', 'Storyboard source is not a durable output.', 400);
  }
  const storageKey = decodeURIComponent(value.slice('/outputs/'.length));
  if (!storageKey || storageKey.split('/').includes('..')) {
    throw sourceError('cinematic_storyboard_source_unavailable', 'Storyboard source path is invalid.', 400);
  }
  return storageKey;
}

function isWithin(target, root) {
  const relative = path.relative(path.resolve(root), target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function inferMimeType(imageUrl) {
  if (/\.png$/i.test(imageUrl)) return 'image/png';
  if (/\.webp$/i.test(imageUrl)) return 'image/webp';
  return 'image/jpeg';
}

function sourceError(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

export const cinematicStoryboardAssetService = new CinematicStoryboardAssetService();
