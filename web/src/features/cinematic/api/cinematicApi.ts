import { z } from 'zod';
import { cinematicLookRemovalImpactSchema, missingShotPlansSchema } from '../schemas/cinematicSchemas';
import {
  cinematicClipBundleSchema,
  cinematicPromptPreflightSchema,
  cinematicProjectSchema,
  cinematicProjectListResponseSchema,
  cinematicProjectLibrarySummarySchema,
  cinematicProduceShotContextSchema,
  cinematicVideoAttemptResponseSchema,
  cinematicVideoQuoteSchema,
  cinematicStoryEnhancementSchema,
  cinematicFullStoryProposalSchema,
  cinematicChapterPlanningEstimateSchema,
  cinematicWardrobeSuggestionSchema,
  cinematicStoryPlanProposalSchema,
  cinematicStoryPlanLiveProgressSchema,
  cinematicSceneDirectionProposalSchema,
  cinematicApprovedStoryboardSourceSchema,
  cinematicStoryboardGenerationContextSchema,
  cinematicSceneEnvironmentContextSchema,
  cinematicSceneEnvironmentProposalSchema,
  cinematicSceneEnvironmentImagesSchema,
  cinematicStoryboardBatchResponseSchema,
  cinematicAuthoringManifestSchema
} from '../schemas/cinematicSchemas';
import { cinematicChapterProposalMutationSchema } from '../schemas/cinematicSeriesSchemas';
import { apiRequest, apiRequestWithProgress } from '../../../lib/api/apiClient';
import { withCinematicWritingQuote } from './cinematicWritingBilling';
import type {
  CinematicSetupDraft,
  CinematicWritingSettings,
  CinematicFullStoryProposal,
  CinematicChapterOutlineRow,
  CinematicStoryEnhancement,
  CinematicStoryPlanLiveProgress
} from '../schemas/cinematicSchemas';
import type { CinematicStage } from '../cinematicStages';
import { videoCapabilityCatalogSchema } from '../../generation/schemas/videoGenerationSchemas';
import {
  generationPayload,
  type GenerationRequestDraft
} from '../../generation/api/generationApi';

export const cinematicApiPaths = {
  projects: '/api/cinematic/projects',
  project: (projectId: string) => `/api/cinematic/projects/${encodeURIComponent(projectId)}`
} as const;

export function getCinematicLookRemovalImpact(projectId: string, characterId: string, lookId: string) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/cast/${encodeURIComponent(characterId)}/looks/${encodeURIComponent(lookId)}/removal-impact`,
    { schema: cinematicLookRemovalImpactSchema, cache: 'no-store' });
}

export function removeCinematicWardrobeLook(projectId: string, characterId: string, lookId: string, input: {
  expectedVersion: number; impactFingerprint: string;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/cast/${encodeURIComponent(characterId)}/looks/${encodeURIComponent(lookId)}`,
    { method: 'DELETE', body: input, schema: cinematicProjectSchema });
}

export type CinematicProjectSummary = z.infer<typeof cinematicProjectLibrarySummarySchema>;
export type CinematicStoryPreparationContext = Pick<
  CinematicStoryEnhancement,
  'enhancementId' | 'provenance' | 'billingStatus'
>;

export function listCinematicProjects() {
  return apiRequest(cinematicApiPaths.projects, { schema: cinematicProjectListResponseSchema });
}

export function deleteCinematicProductionProject(project: CinematicProjectSummary) {
  return apiRequest('/api/cinematic/production-projects/' + encodeURIComponent(project.productionProjectId), {
    method: 'DELETE',
    body: { confirmed: true, expectedUpdatedAt: project.updatedAt, expectedChapterCount: project.chapterCount },
    schema: z.object({success: z.literal(true), deletedProjectIds: z.array(z.string())})
  });
}

export function listCinematicProjectPage(limit:number, cursor?:string) {
  const query = new URLSearchParams({ limit:String(limit) });
  if (cursor) query.set('cursor', cursor);
  return apiRequest(cinematicApiPaths.projects+'?'+query, { schema:cinematicProjectListResponseSchema });
}

export function getCinematicClipBundleManifest(projectId: string, signal?: AbortSignal) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/clip-bundle`, { schema: cinematicClipBundleSchema, signal });
}

export function getCinematicVideoCapabilityCatalog() {
  return apiRequest('/api/cinematic/video-capabilities', {
    schema: videoCapabilityCatalogSchema,
    cache: 'no-store'
  });
}

export function getCinematicProject(projectId: string) {
  return apiRequest(cinematicApiPaths.project(projectId), { schema: cinematicProjectSchema });
}

export function updateCinematicWritingSettings(projectId:string, expectedVersion:number, settings:CinematicWritingSettings) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/writing-settings`, {
    method:'PATCH', body:{expectedVersion,...settings}, schema:cinematicProjectSchema,
  });
}

export function getCinematicPromptPreflight(projectId: string) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/prompt-preflight`, { schema: cinematicPromptPreflightSchema });
}

export function getCinematicAuthoringManifest() {
  return apiRequest('/api/cinematic/authoring-manifest', {
    schema: cinematicAuthoringManifestSchema,
    cache: 'no-store'
  });
}

export function createCinematicProject(
  draft: CinematicSetupDraft & {storyDirection?: CinematicWritingSettings['direction']; startingEpisode?: number; priorEpisodeSummary?: string; requestedEpisodeCount?:number},
  creationIntent: 'draft' | 'prepare-story' = 'draft',
  storyPreparation?: CinematicStoryPreparationContext,
  storyImport?: { fileName: string; content: string }
) {
  return apiRequest(cinematicApiPaths.projects, {
    method: 'POST',
    body: { ...draft, creationIntent, ...(storyPreparation ? { storyPreparation } : {}), ...(storyImport ? { storyImport } : {}) },
    schema: cinematicProjectSchema
  });
}

export function suggestStoryDirection(projectId:string, expectedVersion:number, script:string) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/full-story/proposals`, {
    method:'POST', body:{expectedVersion,purpose:'story_direction',script},
    schema:z.object({country:z.string(),period:z.string(),genre:z.string(),tone:z.string()})
  });
}

export function updateCinematicSetup(projectId: string, draft: CinematicSetupDraft, expectedVersion: number) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/setup`, {
    method: 'PATCH',
    body: { ...draft, expectedVersion },
    schema: cinematicProjectSchema
  });
}

export function enhanceCinematicStory(draft: CinematicSetupDraft, purpose: 'story' | 'roles' = 'story') {
  return withCinematicWritingQuote({ projectId: null, operation: 'brief', input: { ...draft, purpose }, resultSchema: cinematicStoryEnhancementSchema }, body =>
    apiRequest('/api/cinematic/story-enhancements', {
      method: 'POST', body, schema: cinematicStoryEnhancementSchema
    }));
}

export function proposeCinematicFullStory(projectId: string, expectedVersion: number, revisionInstruction: string, purpose?: 'characters' | 'sync_canon',
  characterScope?: {scope:'whole_story'; selectedCharacterIds?:string[]}, skillIdsOverride?:string[]) {
  return withCinematicWritingQuote({ projectId, operation: purpose === 'characters' ? 'characters' : 'full_story', resultSchema: cinematicFullStoryProposalSchema,
    input: { expectedVersion, revisionInstruction, ...(purpose ? { purpose } : {}), ...characterScope, ...(skillIdsOverride && {skillIdsOverride}) } }, body =>
    apiRequest(`${cinematicApiPaths.project(projectId)}/full-story/proposals`, {
      method: 'POST', body, schema: cinematicFullStoryProposalSchema
    }));
}

const canonPlanReport = z.object({updatedShotPlans:missingShotPlansSchema,reviewVersion:z.number()});
const canonReviewResult = z.union([
  canonPlanReport.extend({plansOnly:z.literal(true)}),
  cinematicFullStoryProposalSchema.merge(canonPlanReport)
]);

export function reviewCinematicCanon(projectId:string, expectedVersion:number) {
  return withCinematicWritingQuote({projectId,operation:'full_story',resultSchema:canonReviewResult,
    input:{expectedVersion,revisionInstruction:'',purpose:'sync_canon'}},body =>
    apiRequest(`${cinematicApiPaths.project(projectId)}/full-story/proposals`,{method:'POST',body,schema:canonReviewResult}));
}

export function saveCinematicFullStoryRevision(projectId: string, input: {
  expectedVersion: number;
  content: string;
  source: 'manual' | 'ai' | 'restore';
  revisionInstruction?: string;
  provenance?: { provider: string; model: string; responseId: string | null } | null;
  characters?: CinematicFullStoryProposal['characters'];
  importFileName?: string;
  canonSourceKey?: string;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/full-story/revisions`, {
    method: 'POST', body: input, schema: cinematicProjectSchema
  });
}

export function confirmCinematicFullStoryRevision(projectId: string, expectedVersion: number, revisionId: string) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/full-story/confirm`, {
    method: 'POST', body: { expectedVersion, revisionId }, schema: cinematicProjectSchema
  });
}

export function estimateCinematicChapterPlanning(projectId: string, expectedVersion: number) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/chapter-outline/estimate`, {
    method: 'POST', body: { expectedVersion }, schema: cinematicChapterPlanningEstimateSchema
  });
}

export function proposeCinematicChapterOutline(projectId: string, expectedVersion: number,skillIdsOverride?:string[]) {
  return withCinematicWritingQuote({ projectId, operation: 'chapter_outline', input: { expectedVersion, ...(skillIdsOverride && {skillIdsOverride}) }, mandatory: true, resultSchema: cinematicProjectSchema }, body =>
    apiRequest(`${cinematicApiPaths.project(projectId)}/chapter-outline/proposals`, {
      method: 'POST', body, schema: cinematicProjectSchema
    }));
}

export function reviewCinematicChapterOutline(projectId: string, input: {
  expectedVersion: number; outlineId: string; action: 'approve' | 'discard'; chapters?: CinematicChapterOutlineRow[];
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/chapter-outline/approve`, {
    method: 'POST', body: input, schema: cinematicProjectSchema
  });
}

const chapterDraftProgressSchema = z.object({completed:z.number().int().nonnegative(), total:z.number().int().positive(), title:z.string()});
export type ChapterDraftProgress = z.infer<typeof chapterDraftProgressSchema>;

export function generateCinematicFullStoryChapters(projectId: string, expectedVersion: number,skillIdsOverride?:string[], onProgress?:(progress:ChapterDraftProgress)=>void) {
  return withCinematicWritingQuote({ projectId, operation: 'chapters', input: { expectedVersion, scope: 'all', ...(onProgress && {sequentialChapters:true}), ...(skillIdsOverride && {skillIdsOverride}) }, mandatory: true, resultSchema: cinematicChapterProposalMutationSchema }, body =>
    onProgress ? apiRequestWithProgress(`${cinematicApiPaths.project(projectId)}/full-story/chapters`, {
      method:'POST', body, schema:cinematicChapterProposalMutationSchema, progressSchema:chapterDraftProgressSchema, onProgress, cache:'no-store'
    }) :
    apiRequest(`${cinematicApiPaths.project(projectId)}/full-story/chapters`, {
      method: 'POST', body, schema: cinematicChapterProposalMutationSchema
    }));
}

export function suggestCinematicWardrobe(projectId: string, assignmentId: string) {
  return withCinematicWritingQuote({ projectId, operation: 'wardrobe', assignmentId, input: {}, resultSchema: cinematicWardrobeSuggestionSchema }, body =>
    apiRequest(`${cinematicApiPaths.project(projectId)}/cast/${encodeURIComponent(assignmentId)}/wardrobe-suggestion`,
      { method: 'POST', body, schema: cinematicWardrobeSuggestionSchema }));
}

export function updateCinematicStage(projectId: string, stage: CinematicStage, expectedVersion: number) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/stage`, {
    method: 'PUT',
    body: { stage, expectedVersion },
    schema: cinematicProjectSchema
  });
}

export function upsertCinematicCast(projectId: string, assignmentId: string, input: {
  expectedVersion: number;
  sourceType?: 'character' | 'generated_sheet' | 'dossier';
  generationId?: string;
  sheetConfirmed?: boolean;
  characterProfileId?: string | null;
  characterProfileVersionId?: string | null;
  displayName: string;
  storyImportance: 'protagonist' | 'supporting';
  storyRole?: string;
  storyRoleSlotId?: string | null;
  objective?: string;
  motivation?: string;
  pressure?: string;
  personalityTraits?: string[];
  emotionalBaseline?: string;
  dialogueStyle?: string;
  performanceDirection?: string;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/cast/${encodeURIComponent(assignmentId)}`, {
    method: 'PUT', body: input, schema: cinematicProjectSchema
  });
}

export function removeCinematicCast(projectId: string, assignmentId: string, expectedVersion: number) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/cast/${encodeURIComponent(assignmentId)}`, {
    method: 'DELETE', body: { expectedVersion }, schema: cinematicProjectSchema
  });
}

export function upsertCinematicWardrobeLook(projectId: string, assignmentId: string, lookId: string, input: {
  expectedVersion: number;
  name: string;
  mode: 'character_default' | 'uploaded' | 'character_look';
  characterLookId?: string;
  characterLookVersionId?: string;
  assetIds?: string[];
  garmentSummary?: string;
  accessorySummary?: string;
  coverage?: 'front' | 'front_back' | 'multi_view';
  sceneIds?: string[];
  locked?: boolean;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/cast/${encodeURIComponent(assignmentId)}/looks/${encodeURIComponent(lookId)}`, {
    method: 'PUT', body: input, schema: cinematicProjectSchema
  });
}

export type StoryPlanInput = {
  contractVersion?: 'story-plan-v2' | 'story-plan-v3';
  authoringMode?: 'simple' | 'advanced';
  expectedVersion: number;
  parentVersionId?: string | null;
  objective?: string;
  logline?: string;
  emotionalArc?: string;
  beats?: unknown[];
  warnings?: string[];
  approved?: boolean;
  source?: 'manual' | 'generated';
  aiFieldKeys?: string[];
  warningsAcknowledged?: boolean;
  scenes: Array<Record<string, unknown>>;
};

export function saveCinematicStoryPlan(projectId: string, input: StoryPlanInput) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/story-plan`, {
    method: 'PUT', body: input, schema: cinematicProjectSchema
  });
}

export function generateCinematicStoryPlan(projectId: string, input: {
  mode?: 'generate' | 'review_current';
  sourceResolution?: 'story_brief' | 'creative_direction' | null;
} = {}, onProgress?: (progress: CinematicStoryPlanLiveProgress) => void) {
  return withCinematicWritingQuote({ projectId, operation: 'story_plan', input, mandatory: true, resultSchema: cinematicStoryPlanProposalSchema }, body => {
    if (onProgress) return apiRequestWithProgress(`${cinematicApiPaths.project(projectId)}/story-plan/proposals`, {
      method: 'POST', body,
      schema: cinematicStoryPlanProposalSchema,
      progressSchema: cinematicStoryPlanLiveProgressSchema,
      onProgress,
      cache: 'no-store'
    });
    return apiRequest(`${cinematicApiPaths.project(projectId)}/story-plan/proposals`, {
      method: 'POST', body, schema: cinematicStoryPlanProposalSchema, cache: 'no-store'
    });
  });
}

export function generateCinematicSceneDirection(projectId: string, sceneId: string, input: {
  expectedVersion: number;
  direction?: string;
  sceneDraft?: unknown;
  requestedFieldPaths?: string[];
  lockedFieldPaths?: string[];
}) {
  return withCinematicWritingQuote({ projectId, operation: 'scene_direction', sceneId, input, resultSchema: cinematicSceneDirectionProposalSchema }, body =>
    apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/direction-proposals`, {
      method: 'POST', body, schema: cinematicSceneDirectionProposalSchema, cache: 'no-store'
    }));
}

export function approveCinematicStoryboardSource(projectId: string, shotId: string, input: {
  expectedVersion: number;
  expectedShotVersion: number;
  jobId?: string;
  sourceType?: 'previous_video_last_frame' | 'faceless_previs' | 'uploaded_reference';
  frameAssetId?: string;
  assetId?: string;
  crossSceneConfirmed?: boolean;
  idempotencyKey: string;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/shots/${encodeURIComponent(shotId)}/storyboard-source`, {
    method: 'PUT', body: input, schema: cinematicProduceShotContextSchema
  });
}

export function prepareCinematicPreviousVideoFrame(projectId: string, sceneId: string, shotId: string, input: {
  expectedVersion: number;
  expectedShotVersion: number;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}/previous-video-frame`, {
    method: 'POST', body: input, schema: cinematicApprovedStoryboardSourceSchema, cache: 'no-store'
  });
}

export function getCinematicStoryboardGenerationContext(projectId: string, sceneId: string, shotId: string) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}/storyboard-generation-context`, {
    schema: cinematicStoryboardGenerationContextSchema,
    cache: 'no-store'
  });
}

export function submitCinematicStoryboardBatch(projectId: string, input: {
  expectedVersion: number;
  idempotencyKey: string;
  operations: Array<{
    operationId: string;
    sceneId: string;
    shotId?: string;
    expectedShotVersion?: number;
    keyframeContractFingerprint?: string;
    purpose?: 'scene_environment';
    expectedSceneVersion?: number;
    promptFingerprint?: string;
    estimateId: string;
    draft: GenerationRequestDraft;
  }>;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/storyboard-generation-batches`, {
    method: 'POST',
    body: {
      expectedVersion: input.expectedVersion,
      idempotencyKey: input.idempotencyKey,
      operations: input.operations.map(operation => ({
        operationId: operation.operationId,
        purpose: operation.purpose,
        expectedSceneVersion: operation.expectedSceneVersion,
        promptFingerprint: operation.promptFingerprint,
        sceneId: operation.sceneId,
        shotId: operation.shotId,
        expectedShotVersion: operation.expectedShotVersion,
        keyframeContractFingerprint: operation.keyframeContractFingerprint,
        estimateId: operation.estimateId,
        generationRequest: generationPayload(operation.draft, {
          estimateId: operation.estimateId,
          requestId: `${input.idempotencyKey}:${operation.operationId}`
        })
      }))
    },
    schema: cinematicStoryboardBatchResponseSchema
  });
}

function cinematicEnvironmentPath(projectId: string, sceneId: string) {
  return `${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/environment`;
}
export function getCinematicSceneEnvironment(projectId: string, sceneId: string) {
  return apiRequest(cinematicEnvironmentPath(projectId, sceneId), { schema: cinematicSceneEnvironmentContextSchema });
}
export function saveCinematicSceneEnvironment(projectId: string, sceneId: string, input: {
  expectedVersion: number; expectedSceneVersion: number; environmentPrompt?: string; referenceEnabled?: boolean;
}) {
  return apiRequest(cinematicEnvironmentPath(projectId, sceneId), { method: 'PATCH', body: input, schema: cinematicProjectSchema });
}
export function proposeCinematicSceneEnvironment(projectId: string, sceneId: string, input: {
  expectedVersion: number; expectedSceneVersion: number; currentDirection?: string; skillIdsOverride?:string[];
}) {
  return withCinematicWritingQuote({ projectId, operation: 'environment', sceneId, input, resultSchema: cinematicSceneEnvironmentProposalSchema }, body =>
    apiRequest(`${cinematicEnvironmentPath(projectId, sceneId)}/proposals`, {
      method: 'POST', body, schema: cinematicSceneEnvironmentProposalSchema
    }));
}
export function listCinematicSceneEnvironmentImages(projectId: string, sceneId: string, cursor: string | null = null) {
  const query = new URLSearchParams({ limit: '12', ...(cursor ? { cursor } : {}) });
  return apiRequest(`${cinematicEnvironmentPath(projectId, sceneId)}/images?${query}`, { schema: cinematicSceneEnvironmentImagesSchema });
}
export function approveCinematicSceneEnvironment(projectId: string, sceneId: string, input: {
  expectedVersion: number; location?: string; description?: string; preserveReferenceSetting?: true
} & (
  {jobId: string; reuse?: boolean} | {referenceAssetId: string} | {reuseSceneId: string; reuseAssetId?: string} |
  {selectedAssetId: string} | {editAssetId: string} | {removeAssetId: string}
)) {
  return apiRequest(`${cinematicEnvironmentPath(projectId, sceneId)}/approve`, { method: 'POST', body: input, schema: cinematicProjectSchema });
}

export type CinematicVideoReferenceMode = 'storyboard_only' | 'storyboard_and_looks' | 'looks_only' | 'text_only';

export function getCinematicProduceContext(projectId: string, sceneId: string, shotId: string, referenceMode?: CinematicVideoReferenceMode) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}/produce-context${referenceMode ? `?referenceMode=${referenceMode}` : ''}`, {
    schema: cinematicProduceShotContextSchema
  });
}

export type CinematicVideoAttemptInput = {
  referenceMode?: CinematicVideoReferenceMode;
  expectedVersion: number;
  expectedShotVersion: number;
  sourceFingerprint: string | null;
  videoPacketFingerprint: string;
  providerId: string;
  modelId: string;
  prompt: string;
  aspectRatio: string;
  resolution: string;
  durationSeconds: number;
  audioMode: 'none' | 'generated';
  requestFingerprint?: string;
};

function cinematicShotVideoPath(projectId: string, sceneId: string, shotId: string) {
  return `${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}`;
}

export function updateCinematicShotVideoReferences(projectId: string, sceneId: string, shotId: string, input: {
  expectedVersion: number; expectedShotVersion: number; referenceMode: CinematicVideoReferenceMode;
}) {
  return apiRequest(`${cinematicShotVideoPath(projectId, sceneId, shotId)}/video-references`, {
    method: 'PATCH', body: input, schema: cinematicProjectSchema
  });
}

export function quoteCinematicVideoAttempt(projectId: string, sceneId: string, shotId: string, input: CinematicVideoAttemptInput) {
  return apiRequest(`${cinematicShotVideoPath(projectId, sceneId, shotId)}/video-quote`, {
    method: 'POST', body: input, schema: cinematicVideoQuoteSchema
  });
}

export function createCinematicVideoAttempt(projectId: string, sceneId: string, shotId: string, input: CinematicVideoAttemptInput & {
  estimateId: string;
  idempotencyKey: string;
}) {
  return apiRequest(`${cinematicShotVideoPath(projectId, sceneId, shotId)}/video-attempts`, {
    method: 'POST', body: input, schema: cinematicVideoAttemptResponseSchema
  });
}

export function approveCinematicVideoAttempt(projectId: string, sceneId: string, shotId: string, attemptId: string, expectedVersion: number,
  manualOverride?: { kind: 'planned_duration'; submittedDurationMs: number; currentDurationMs: number }) {
  return apiRequest(`${cinematicShotVideoPath(projectId, sceneId, shotId)}/video-attempts/${encodeURIComponent(attemptId)}/approve`, {
    method: 'POST', body: { expectedVersion, ...(manualOverride ? { manualOverride } : {}) }, schema: cinematicProduceShotContextSchema
  });
}

export function updateCinematicShotDirection(projectId: string, sceneId: string, shotId: string, input: {
  expectedVersion: number;
  expectedShotVersion: number;
  prompt: string;
  durationMs?: number;
  title?: string;
  purpose?: string;
  visibleMoment?: string;
  subjectAction?: string;
  emotionalTarget?: string;
  performanceCue?: string;
  continuityEntry?: string;
  continuityExit?: string;
  transitionToNext?: string;
  framing?: string;
  cameraAngle?: string;
  lensIntent?: string;
  cameraMovement?: string;
  lighting?: string;
  environment?: string;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}`, {
    method: 'PATCH', body: input, schema: cinematicProjectSchema
  });
}

export function createCinematicSimpleScene(projectId: string, input: { expectedVersion: number; idempotencyKey: string }) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/simple-scenes`, {
    method: 'POST', body: input, schema: cinematicProjectSchema
  });
}

export function saveCinematicManualStoryboard(projectId: string, sceneId: string, shotId: string, input: {
  expectedVersion: number; expectedShotVersion: number; title: string; imagePrompt: string; durationMs: number;
  castAssignmentIds: string[]; wardrobeLookIds: string[];
  videoActionTimeline: Array<{ startMs: number; endMs: number; description: string }>;
}) {
  return apiRequest(`${cinematicShotVideoPath(projectId, sceneId, shotId)}/manual-storyboard`, {
    method: 'PATCH', body: input, schema: cinematicProjectSchema
  });
}

export function updateCinematicStoryboardSettings(projectId: string, sceneId: string, shotId: string, input: {
  expectedVersion: number; expectedShotVersion: number; storyboardFaceless: boolean;
  storyboardFacialTreatment?: 'blank' | 'white_previs';
}) {
  return apiRequest(`${cinematicShotVideoPath(projectId, sceneId, shotId)}/storyboard-settings`, {
    method: 'PATCH', body: input, schema: cinematicProjectSchema
  });
}

export function updateCinematicShotMotionDirection(projectId: string, sceneId: string, shotId: string, input: {
  expectedVersion: number;
  expectedShotVersion: number;
  additionalMotionDirection: string;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}/motion-direction`, {
    method: 'PATCH', body: input, schema: cinematicProjectSchema
  });
}

export function reorderCinematicSceneShots(projectId: string, sceneId: string, input: {
  expectedVersion: number;
  shotIds: string[];
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}/shot-order`, {
    method: 'PUT', body: input, schema: cinematicProjectSchema
  });
}

export function arrangeStoryShots(projectId: string, sceneId: string, expectedVersion: number,
  shotArrangement: {shotIds: string[]} | {move: {shotId: string; destinationSceneId: string}} | {removeShotId:string}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}`, {
    method: 'PATCH', body: {expectedVersion, shotArrangement}, schema: z.object({project: cinematicProjectSchema})
  });
}

export function setStorySceneCompletion(projectId: string, sceneId: string, expectedVersion: number, completedExternally: boolean) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}`, {
    method: 'PATCH', body: {expectedVersion, completedExternally}, schema: z.object({project: cinematicProjectSchema})
  });
}

export function setStoryShotCompletion(projectId: string, sceneId: string, expectedVersion: number,
  shotCompletion: {shotId: string; completed: boolean}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/scenes/${encodeURIComponent(sceneId)}`, {
    method: 'PATCH', body: {expectedVersion, shotCompletion}, schema: z.object({project: cinematicProjectSchema})
  });
}

export function saveCinematicTimeline(projectId: string, input: {
  expectedVersion: number;
  entries: Array<{
    shotId: string;
    trimInMs: number;
    trimOutMs: number;
    transition: 'cut' | 'dissolve' | 'fade';
    transitionDurationMs?: number;
  }>;
}) {
  return apiRequest(`${cinematicApiPaths.project(projectId)}/timeline`, {
    method: 'PUT', body: input, schema: cinematicProjectSchema
  });
}
