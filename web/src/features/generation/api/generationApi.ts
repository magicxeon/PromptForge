import { apiRequest } from '../../../lib/api/apiClient';
import {
  attributesBundleSchema,
  comparisonEstimateSchema,
  comparisonSubmitSchema,
  comparisonPolicySchema,
  comparisonRequestStatusSchema,
  compiledPromptPreviewSchema,
  creditEstimateResponseSchema,
  generationSubmitSchema,
  generationGroupStatusSchema,
  imageRequestStatusSchema,
  jobStatusSchema,
  providerCatalogSchema,
  referenceProcessingPreviewSchema,
  referenceUploadSchema
} from '../schemas/generationSchemas';
import type { ComparisonEstimate } from '../schemas/generationSchemas';
import type { StudioCustomColors } from '../../studio/attributes/customColorModel';
import type { LookSheetDefinition } from '../../profiles/schemas/lookSheetDefinitionSchemas';

export type GenerationReferenceRole =
  | 'face_reference'
  | 'character_reference'
  | 'style_reference'
  | 'pose_reference'
  | 'outfit_front'
  | 'outfit_back';

export type GenerationRequestDraft = {
  cinematicCastReferences?: import('../schemas/generationSchemas').CinematicCastReference[];
  openingFrameReferences?: {role:'environment_reference'|'character_reference'|'pose_reference';imageUrl:string}[];
  cinematicSceneReference?: { assetId: string; contentHash: string } | null;
  cinematicContainsPeople?: boolean;
  cinematicFaceless?: boolean;
  cinematicFacialTreatment?: 'blank' | 'white_previs';
  cinematicManualStoryboard?: boolean;
  lookSheetDefinition?: LookSheetDefinition | null;
  lookSheetEnhancementId?: string | null;
  provider: string;
  submodel: string;
  prompt: string;
  negativePrompt?: string;
  additionalDirection?: string;
  aspectRatio: string;
  imageResolution: string | null;
  outputCount: number;
  generationMode: 'playground' | 'headshot' | 'scene' | 'character-sheet' | 'fashion';
  generationSurface: 'playground' | 'studio' | 'fashion' | 'cinematic';
  references: Partial<Record<GenerationReferenceRole, string>>;
  selections?: Record<string, unknown>;
  customColors?: StudioCustomColors;
  sceneTemplateSnapshot?: Record<string, unknown> | null;
  templateUseSessionId?: string | null;
  templateReplacements?: Record<string, unknown>;
  characterProfileContext?: Record<string, unknown> | null;
  characterReferenceOutfitBehavior?: 'replaceable' | 'preserve';
  faceReferenceContext?: { authorizationToken: string; expiresAt?: string } | null;
  authoringMode?: 'guided' | 'manual';
  characterType?: 'reusable_model' | 'styled_character' | null;
  referenceScopes?: Partial<Record<GenerationReferenceRole, string>>;
  promptRefinementEnabled?: boolean;
  cinematicCaptureProfileId?: 'photorealistic-cinematic' | null;
};

export type ComparisonSlotInput = { id: string; provider: string; model: string };

export function getProviderCatalog(context: {
  generationSurface?: GenerationRequestDraft['generationSurface'];
  generationMode?: GenerationRequestDraft['generationMode'];
  workflow?: string;
} = {}) {
  const query = new URLSearchParams();
  if (context.generationSurface) query.set('generationSurface', context.generationSurface);
  if (context.generationMode) query.set('generationMode', context.generationMode);
  if (context.workflow) query.set('workflow', context.workflow);
  const suffix = query.size ? `?${query}` : '';
  return apiRequest(`/api/providers${suffix}`, { schema: providerCatalogSchema });
}

export function getAttributesBundle() {
  return apiRequest('/api/attributes/bundle', { schema: attributesBundleSchema });
}

export function uploadGenerationReference(dataUrl: string, role: GenerationReferenceRole, sourceMode: string) {
  return apiRequest('/api/references', {
    method: 'POST',
    body: { dataUrl, role, sourceMode },
    schema: referenceUploadSchema
  });
}

export function composeGenerationReferences(sourceAssetIds: string[], role: GenerationReferenceRole, sourceMode: string) {
  return apiRequest('/api/references/composites', {
    method: 'POST',
    body: { sourceAssetIds, role, sourceMode },
    schema: referenceUploadSchema
  });
}

export function estimateGeneration(draft: GenerationRequestDraft) {
  return apiRequest('/api/credits/estimate', {
    method: 'POST',
    body: {
      ...pricingPayload(draft),
      generationRequest: generationPayload(draft)
    },
    schema: creditEstimateResponseSchema
  });
}

export function previewReferenceProcessing(draft: GenerationRequestDraft) {
  return apiRequest('/api/references/processing-plan', {
    method: 'POST',
    body: { generationRequest: generationPayload(draft) },
    schema: referenceProcessingPreviewSchema
  });
}

export function previewCompiledPrompt(draft: GenerationRequestDraft) {
  return apiRequest(draft.lookSheetDefinition ? '/api/generation/look-sheet-preview' : '/api/generation/prompt-preview', {
    method: 'POST',
    body: generationPayload(draft),
    schema: compiledPromptPreviewSchema
  });
}

export function submitGeneration(draft: GenerationRequestDraft, estimateId: string | undefined, requestId = createRequestId('gen')) {
  return apiRequest('/api/generate', {
    method: 'POST',
    body: { ...generationPayload(draft, { requestId }), estimateId },
    schema: generationSubmitSchema
  });
}

export async function estimateAndSubmitGeneration(draft: GenerationRequestDraft) {
  const estimate = await estimateGeneration(draft);
  return submitGeneration(draft, estimate.estimate.estimateId);
}

export function getJobStatus(jobId: string, signal?: AbortSignal) {
  return apiRequest(`/api/jobs/${encodeURIComponent(jobId)}`, {
    schema: jobStatusSchema,
    signal,
    cache: 'no-store'
  });
}

export function getImageRequestStatus(requestId: string, signal?: AbortSignal) {
  return apiRequest(`/api/generation/requests/${encodeURIComponent(requestId)}`, {
    schema: imageRequestStatusSchema,
    signal,
    cache: 'no-store'
  });
}

export function getGenerationGroupStatus(groupId: string, signal?: AbortSignal) {
  return apiRequest(`/api/generation-groups/${encodeURIComponent(groupId)}`, {
    schema: generationGroupStatusSchema,
    signal,
    cache: 'no-store'
  });
}

export function getComparisonPolicy(signal?: AbortSignal) {
  return apiRequest('/api/comparisons/policy', { schema: comparisonPolicySchema, signal, cache: 'no-store' });
}

export function getComparisonRequestStatus(requestId: string, signal?: AbortSignal) {
  return apiRequest(`/api/comparisons/requests/${encodeURIComponent(requestId)}`, {
    schema: comparisonRequestStatusSchema, signal, cache: 'no-store'
  });
}

export function estimateComparison(draft: GenerationRequestDraft, slots: ComparisonSlotInput[]) {
  return apiRequest('/api/comparisons/estimate', {
    method: 'POST',
    body: {
      ...generationPayload(draft),
      slots
    },
    schema: comparisonEstimateSchema
  });
}

export function submitComparison(
  draft: GenerationRequestDraft,
  slots: ComparisonSlotInput[],
  estimate: ComparisonEstimate | undefined,
  name?: string,
  idempotencyKey?: string
) {
  return apiRequest('/api/comparisons', {
    method: 'POST',
    body: {
      ...generationPayload(draft),
      name: name || `Comparison ${new Date().toLocaleDateString('en-CA')}`,
      slots,
      creditEstimates: estimate?.slots.map(slot => ({
        slotId: slot.id,
        estimateId: slot.estimateId,
        estimatedCredit: slot.estimatedCredit,
        estimateExpiresAt: slot.estimateExpiresAt
      })),
      estimateToken: estimate?.estimateToken,
      estimateExpiresAt: estimate?.expiresAt,
      idempotencyKey: idempotencyKey ?? createRequestId('cmp')
    },
    schema: comparisonSubmitSchema
  });
}

export function generationPayload(
  draft: GenerationRequestDraft,
  request: { estimateId?: string; requestId?: string } = {}
) {
  const refs = draft.references;
  const manualPrompt = [draft.prompt, draft.negativePrompt ? `Avoid: ${draft.negativePrompt}` : '']
    .filter(Boolean)
    .join('\n\n');
  return {
    provider: draft.provider,
    submodel: draft.submodel,
    imageResolution: draft.imageResolution,
    aspectRatio: draft.aspectRatio,
    outputCount: draft.outputCount,
    mode: promptModeForGenerationMode(draft.generationMode),
    characterType: draft.characterType || null,
    generationMode: draft.generationMode,
    generationSurface: draft.generationSurface,
    cinematicCaptureProfileId: draft.cinematicCaptureProfileId,
    cinematicCastReferences: draft.cinematicCastReferences,
    openingFrameReferences: draft.openingFrameReferences,
    cinematicSceneReference: draft.cinematicSceneReference,
    cinematicContainsPeople: draft.cinematicContainsPeople,
    cinematicFaceless: draft.cinematicFaceless,
    cinematicFacialTreatment: draft.cinematicFacialTreatment,
    cinematicManualStoryboard: draft.cinematicManualStoryboard,
    template: 'portrait',
    selections: draft.selections || {},
    customColors: draft.customColors || {},
    additionalDirection: draft.additionalDirection || '',
    imageReferences: {
      faceMatch: Boolean(refs.face_reference),
      characterReference: Boolean(refs.character_reference),
      styleMatch: Boolean(refs.style_reference),
      poseMatch: Boolean(refs.pose_reference),
      outfitReference: Boolean(refs.outfit_front),
      characterOverrides: false
    },
    faceReferenceImageA: refs.face_reference || null,
    characterReferenceImageA: refs.character_reference || null,
    styleReferenceImageA: refs.style_reference || refs.pose_reference || null,
    styleReferenceImageB: refs.style_reference && refs.pose_reference ? refs.pose_reference : null,
    outfitReferenceImageFront: refs.outfit_front || null,
    outfitReferenceImageBack: refs.outfit_back || null,
    referenceScopes: draft.referenceScopes || {},
    outfitReferenceScope: draft.referenceScopes?.outfit_front || null,
    sceneBuilder: {
      authoringMode: draft.authoringMode === 'guided' ? 'guided' : 'manual',
      manualPromptText: draft.authoringMode === 'guided' ? '' : manualPrompt,
      lastGuidedPromptSnapshot: '',
      templateDraft: null
    },
    sceneTemplateSnapshot: draft.sceneTemplateSnapshot || null,
    lookSheetDefinition: draft.lookSheetDefinition || null,
    lookSheetEnhancementId: draft.lookSheetEnhancementId || null,
    templateUseSessionId: draft.templateUseSessionId || null,
    templateReplacements: draft.templateReplacements || {},
    characterProfileContext: draft.characterProfileContext || null,
    characterReferenceOutfitBehavior:
      draft.characterReferenceOutfitBehavior === 'replaceable'
        ? 'replaceable'
        : 'preserve',
    faceReferenceContext: draft.faceReferenceContext || null,
    promptRefinement: {
      enabled: draft.promptRefinementEnabled === true
    },
    isGptSafe: false,
    routingMode: 'advanced',
    qualityTier: 'standard',
    estimateId: request.estimateId || null,
    requestId: request.requestId || null
  };
}

function promptModeForGenerationMode(
  generationMode: GenerationRequestDraft['generationMode']
) {
  if (generationMode === 'headshot') return 'headshot';
  if (generationMode === 'character-sheet') return 'character-sheet';
  return 'normal';
}

export function pricingPayload(draft: GenerationRequestDraft) {
  return {
    requestedProviderId: draft.provider,
    requestedModelId: draft.submodel,
    resolution: draft.imageResolution || '1K',
    aspectRatio: draft.aspectRatio,
    quality: null,
    referenceCount: Object.values(draft.references).filter(Boolean).length + (draft.cinematicCastReferences?.length || 0) + (draft.cinematicSceneReference ? 1 : 0) + (draft.openingFrameReferences?.length || 0),
    outputCount: draft.outputCount,
    routingMode: 'advanced',
    qualityTier: 'standard',
    generationMode: draft.generationMode,
    templateUseSessionId: draft.templateUseSessionId || null
  };
}

function createRequestId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
