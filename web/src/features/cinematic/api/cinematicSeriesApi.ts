import { apiRequest } from '../../../lib/api/apiClient';
import {z} from 'zod';
import { apiRequestWithProgress } from '../../../lib/api/apiClient';
import { cinematicShotOutlineSchema, mergedStoryWritingResultSchema } from '../schemas/cinematicSchemas';
import type {CinematicProductionPlan, StoryCharacterDetails} from '../schemas/cinematicSchemas';
import { withCinematicWritingQuote } from './cinematicWritingBilling';
import { cinematicChapterProposalMutationSchema, cinematicManualSceneMutationSchema, cinematicManualShotMutationSchema, cinematicSceneProposalMutationSchema, cinematicSeriesMutationSchema, cinematicSeriesWorkspaceSchema, cinematicSharedCharacterMutationSchema, cinematicShotDocumentMutationSchema, cinematicShotProposalMutationSchema } from '../schemas/cinematicSeriesSchemas';
import type { SeriesCommand } from '../schemas/cinematicSeriesSchemas';
import { cinematicShotWriterPreparationSchema, cinematicPortableShotSchema, cinematicStoryPromptStatusSchema } from '../schemas/cinematicSeriesSchemas';

export function getStoryPromptStatus(projectId:string, sceneId:string) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/story-prompt-status`, {
    schema: cinematicStoryPromptStatusSchema, cache: 'no-store'
  });
}

export function exportCinematicShotWriter(projectId: string, sceneId: string, shotId: string, expectedVersion: number) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}/writer-export`, {
    method: 'POST', body: { expectedVersion }, schema: cinematicPortableShotSchema
  });
}

export function getCinematicSeriesWorkspace(projectId: string) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/series`, { schema: cinematicSeriesWorkspaceSchema, cache: 'no-store' });
}

export function updateCinematicSharedVoice(projectId: string, assignmentId: string, input: {
  expectedProjectVersion: number; expectedStoryProjectVersion: number; dialogueStyle: string;
}) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/shared-characters/${encodeURIComponent(assignmentId)}/voice`, {
    method: 'PATCH', body: input, schema: cinematicSharedCharacterMutationSchema
  });
}

export function updateCinematicChapter(projectId: string, expectedProjectVersion: number, title: string, story: string, input: {
  source?: 'manual' | 'ai'; revisionInstruction?: string; sourceFullStoryRevisionId?: string | null;provenance?:{provider:string;model:string;responseId?:string|null};
} = {}) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/chapter`, {
    method: 'PATCH', body: { expectedProjectVersion, title, story, ...input }, schema: cinematicSeriesMutationSchema
  });
}

export function proposeCinematicChapters(projectId: string, input: {
  expectedVersion: number; scope: 'all' | 'selected'; skillIdsOverride?:string[]; intent?: 'continuity'; instruction?: string; draftTitle?: string; draftStory?: string;
}) {
  return withCinematicWritingQuote({ projectId, operation: 'chapters', input, mandatory: input.scope === 'all', resultSchema: cinematicChapterProposalMutationSchema }, body =>
    apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/chapter-proposals`, {
      method: 'POST', body, schema: cinematicChapterProposalMutationSchema
    }));
}

export function applyCinematicChapterProposal(projectId: string, proposalId: string) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/chapter-proposals/${encodeURIComponent(proposalId)}/apply`, {
    method: 'POST', body: {}, schema: cinematicChapterProposalMutationSchema
  });
}

export function reorderCinematicChapters(projectId: string, input: { expectedProjectVersion: number; expectedVersion: number; seasonId: string; chapterIds: string[] }) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/chapter-order`, {
    method: 'PATCH', body: input, schema: cinematicSeriesMutationSchema
  });
}

export function reorderCinematicScenes(projectId: string, expectedVersion: number, sceneIds: string[]) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scene-order`, {
    method: 'PATCH', body: { expectedVersion, sceneIds }, schema: cinematicManualSceneMutationSchema
  });
}

export function discardCinematicChapterProposal(projectId: string, proposalId: string) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/chapter-proposals/${encodeURIComponent(proposalId)}/discard`, {
    method: 'POST', body: {}, schema: cinematicChapterProposalMutationSchema
  });
}

export function proposeCinematicScenes(projectId: string, expectedVersion: number, skillIdsOverride?:string[], onProgress?:(event:{completed:number,total:number,title:string})=>void) {
  const path = `/api/cinematic/projects/${encodeURIComponent(projectId)}/scene-proposals`;
  return withCinematicWritingQuote({ projectId, operation: 'scenes', input: { expectedVersion, ...(skillIdsOverride && {skillIdsOverride}) }, mandatory: true, resultSchema: cinematicSceneProposalMutationSchema }, body =>
    onProgress ? apiRequestWithProgress(path,{method:'POST',body,schema:cinematicSceneProposalMutationSchema,
      progressSchema:z.object({completed:z.number().int().nonnegative(),total:z.number().int().positive(),title:z.string()}),onProgress}) : apiRequest(path, {
      method: 'POST', body, schema: cinematicSceneProposalMutationSchema
    }));
}

export function applyCinematicSceneProposal(projectId: string, proposalId: string, expectedVersion: number, sourceRanges?: {start:number; origins:number[]}[]) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scene-proposals/${encodeURIComponent(proposalId)}/apply`, {
    method: 'POST', body: { expectedVersion, sourceRanges }, schema: cinematicSceneProposalMutationSchema
  });
}

export function discardCinematicSceneProposal(projectId: string, proposalId: string, expectedVersion: number) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scene-proposals/${encodeURIComponent(proposalId)}/discard`, {
    method: 'POST', body: { expectedVersion }, schema: cinematicSceneProposalMutationSchema
  });
}

export function createCinematicManualScene(projectId: string, expectedVersion: number, idempotencyKey: string) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/manual-scenes`, {
    method: 'POST', body: { expectedVersion, idempotencyKey }, schema: cinematicManualSceneMutationSchema
  });
}

export function updateCinematicSceneOutline(projectId: string, sceneId: string, input: {
  sceneEvents?: string[];
  blockingMap?: string;
  productionPlan?: CinematicProductionPlan;
  lighting?: string;
  audioIntent?: string;
  expectedVersion: number;
  expectedSceneVersion: number;
  title: string;
  synopsis: string;
  purpose: 'dialogue' | 'action' | 'montage' | 'establishing' | 'atmosphere' | 'transition' | 'dramatic';
  objective: string;
  location: string;
  time: string;
  weather: string;
  environment: string;
  entryState: string;
  exitState: string;
  emotionalStart: string;
  emotionalEnd: string;
  transitionIntent: string;
  targetDurationSeconds: number;
  dialogueTargetPercent: number;
  characterIds: string[];
}) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}`, {
    method: 'PATCH', body: input, schema: cinematicManualSceneMutationSchema
  });
}

export function updateCinematicSceneOutfits(projectId: string, sceneId: string, input: {
  expectedVersion:number; expectedSceneVersion:number; storyOutfitIds:Record<string,string>;
}) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}`, {
    method:'PATCH', body:input, schema:cinematicManualSceneMutationSchema
  });
}

export function updateCinematicSceneLooks(projectId: string, sceneId: string, input: {
  expectedVersion: number; expectedSceneVersion: number; wardrobeLookIds: string[];
}) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/looks`, {
    method: 'PATCH', body: input, schema: cinematicManualSceneMutationSchema
  });
}

export function proposeCinematicShots(projectId: string, sceneId: string, expectedVersion: number, revision?: { targetShotId: string; instruction: string }, skillIdsOverride?:string[]) {
  return withCinematicWritingQuote({ projectId, operation: 'shots', sceneId,
    input: { expectedVersion, ...revision, ...(skillIdsOverride && {skillIdsOverride}) }, mandatory: !revision, resultSchema: cinematicShotProposalMutationSchema }, body =>
    apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shot-proposals`, {
      method: 'POST', body, schema: cinematicShotProposalMutationSchema
    }));
}

export function applyCinematicShotProposal(projectId: string, sceneId: string, proposalId: string, expectedVersion: number) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shot-proposals/${encodeURIComponent(proposalId)}/apply`, {
    method: 'POST', body: { expectedVersion }, schema: cinematicShotProposalMutationSchema
  });
}

export function discardCinematicShotProposal(projectId: string, sceneId: string, proposalId: string, expectedVersion: number) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shot-proposals/${encodeURIComponent(proposalId)}/discard`, {
    method: 'POST', body: { expectedVersion }, schema: cinematicShotProposalMutationSchema
  });
}

const singleShotDraftSchema = cinematicShotOutlineSchema.extend({
  environmentAssetId:z.string().optional(),
  summary:z.object({th:z.string(),en:z.string()}).optional()
});
export type SingleShotDraft = z.infer<typeof singleShotDraftSchema>;
export function draftCinematicShot(projectId:string, sceneId:string, expectedVersion:number, instruction:string, skillIdsOverride:string[]) {
  const input={purpose:'draft_single_shot',expectedVersion,instruction,skillIdsOverride};
  const schema=z.object({draft:singleShotDraftSchema});
  return withCinematicWritingQuote({projectId,sceneId,operation:'shots',input,resultSchema:schema},
    body=>apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shot-proposals`,{method:'POST',body,schema}));
}

export function createCinematicManualShot(projectId: string, sceneId: string, expectedVersion: number, idempotencyKey: string, options?: {establishing: true} | {draft:SingleShotDraft}) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/manual-shots`, {
    method: 'POST', body: { expectedVersion, idempotencyKey, ...options }, schema: cinematicManualShotMutationSchema
  });
}

export function updateCinematicShotDocument(projectId: string, sceneId: string, shotId: string, input: {
  expectedVersion: number;
  expectedShotVersion: number;
} & ({
  storyOutfitIds:Record<string,string>;
} | {
  continuityFrame:{sourceShotId:string;referenceAssetId:string}|null;
} | {
  artDirection:string;
} | {
  promptOnly: true;
  videoPromptOverride: { text: string; sourceFingerprint: string };
} | {
  promptOnly: true;
  storyTemplate: 'still' | 'flow' | 'seedance';
  storyPrompt: {text: string; sourceFingerprint: string;provenance?:{selectionVersion?:number;selectedSkillVersions?:Record<string,number>}};
} | {
  promptOnly?: false;
  title: string;
  durationMs: number;
  shotDocument: string;
  cameraDirectionNotes?: string;
  productionPlan?: CinematicProductionPlan;
  speakerBindings?: { alias: string; castAssignmentId: string; visible: boolean }[];
  videoPromptOverride?: { text: string; sourceFingerprint: string } | null;
  source?: 'manual' | 'ai_proposal' | 'restored' | 'legacy';
})) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}/document`, {
    method: 'PATCH', body: input, schema: cinematicShotDocumentMutationSchema
  });
}

export function prepareCinematicShotWriter(projectId: string, sceneId: string, shotId: string, view?: 'story', template?: 'still' | 'flow' | 'seedance') {
  const query = view ? '?view=story' + (template ? '&template=' + template : '') : '';
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shots/${encodeURIComponent(shotId)}/writer-preparation${query}`, {
    schema: cinematicShotWriterPreparationSchema, cache: 'no-store'
  });
}

export function buildCinematicStoryPrompt(projectId: string, sceneId: string, shotId: string, expectedVersion: number,
  template: 'still' | 'flow' | 'seedance' | 'legacy', language?: 'th'|'en', refineDraft?:string,skillIdsOverride?:string[]) {
  return withCinematicWritingQuote({projectId, sceneId, operation:'shots',
    input:{purpose:'translate_shot_prompt', targetShotId:shotId, expectedVersion, template, language, ...(skillIdsOverride && {skillIdsOverride}), ...(refineDraft !== undefined && {refineDraft})}, resultSchema:cinematicShotWriterPreparationSchema},
    body => apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shot-proposals`,
      {method:'POST', body, schema:cinematicShotWriterPreparationSchema}));
}

export function buildMergedStoryPrompt(projectId:string,sceneId:string,shotIds:string[],expectedVersion:number,template:'flow'|'seedance',language?:'th'|'en',refineDraft?:string,skillIdsOverride?:string[],revisionInstruction?:string) {
  const input = {purpose:'merge_shot_prompt', template, shotIds, expectedVersion, targetShotId:shotIds[0], language,
    ...(skillIdsOverride && {skillIdsOverride}), ...(refineDraft !== undefined && {refineDraft}), ...(revisionInstruction && {revisionInstruction})};
  return withCinematicWritingQuote({projectId, sceneId, operation:'shots', input, resultSchema:mergedStoryWritingResultSchema},
    body => apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shot-proposals`,
      {method:'POST', body, schema:mergedStoryWritingResultSchema}));
}

const shotArtProposalSchema = z.object({artDirection:z.string().trim().min(1).max(1500)});
export function proposeShotArt(projectId:string, sceneId:string, shotId:string, expectedVersion:number,language:'en'|'th',draft?:string,skillIdsOverride?:string[]) {
  const input = {purpose:'shot_art_direction',targetShotId:shotId,expectedVersion,language,...(skillIdsOverride && {skillIdsOverride}),...(draft!==undefined ? {draft} : {})};
  return withCinematicWritingQuote({projectId,sceneId,operation:'shots',input,resultSchema:shotArtProposalSchema},
    body => apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/shot-proposals`,
      {method:'POST',body,schema:shotArtProposalSchema}));
}

export function saveMergedStoryPrompt(projectId:string,sceneId:string,expectedVersion:number,
  input:{shotIds:string[]; template:'flow'|'seedance'; text:string; sourceFingerprint:string; expectedSavedText:string|null;provenance?:{selectionVersion?:number;selectedSkillVersions?:Record<string,number>}}) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}`, {
    method:'PATCH', body:{expectedVersion,mergedPrompt:input},schema:cinematicManualSceneMutationSchema
  });
}

export function removeMergedStoryPrompt(projectId:string,sceneId:string,expectedVersion:number,
  input:{shotIds:string[];template:'flow'|'seedance'}) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}`, {
    method:'PATCH', body:{expectedVersion,removeMergedPrompt:input},schema:cinematicManualSceneMutationSchema
  });
}

export function restoreCinematicChapterRevision(projectId: string, revisionId: string, expectedProjectVersion: number) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/chapter-revisions/${encodeURIComponent(revisionId)}/restore`, {
    method: 'POST', body: { expectedProjectVersion }, schema: cinematicSeriesMutationSchema
  });
}

export function upsertCinematicSharedCharacter(projectId: string, assignmentId: string | null, input: {
  expectedProjectVersion: number;
  expectedStoryProjectVersion: number;
} & ({
  storyOutfit:{id?:string;name:string;assetId?:string};
  displayName?:string;
  storyRole?:string;
} | {
  sourceType?: 'dossier' | 'character';
  characterProfileId?: string;
  characterProfileVersionId?: string;
  displayName: string;
  storyRole: string;
  storyRoleSlotId?: string;
  storyImportance?: 'protagonist' | 'supporting';
  objective?: string;
  motivation?: string;
  pressure?: string;
  personalityTraits?: string[];
  storyReferenceAssetId?: string;
  storyCharacterDetails?: StoryCharacterDetails;
  storyOnly?: boolean;
  characterSourceKey?: string;
})) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/shared-characters/${encodeURIComponent(assignmentId || 'new')}`, {
    method: 'PUT', body: input, schema: cinematicSharedCharacterMutationSchema
  });
}

export function setCinematicChapterCharacters(projectId: string, expectedProjectVersion: number, characterIds: string[]) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/chapter-characters`, {
    method: 'PUT', body: { expectedProjectVersion, characterIds }, schema: cinematicSeriesMutationSchema
  });
}

export function detachCinematicSharedCharacter(projectId: string, assignmentId: string, expectedProjectVersion: number, expectedStoryProjectVersion: number) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/shared-characters/${encodeURIComponent(assignmentId)}/detach`, {
    method: 'POST', body: { expectedProjectVersion, expectedStoryProjectVersion }, schema: cinematicSharedCharacterMutationSchema
  });
}

export function removeCinematicSharedCharacter(projectId: string, assignmentId: string, expectedProjectVersion: number, expectedStoryProjectVersion: number) {
  return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/shared-characters/${encodeURIComponent(assignmentId)}`, {
    method: 'DELETE', body: { expectedProjectVersion, expectedStoryProjectVersion }, schema: cinematicSharedCharacterMutationSchema
  });
}

export async function mutateCinematicSeries(projectId: string, projectVersion: number, seriesId: string | undefined, seriesVersion: number | undefined, command: SeriesCommand) {
  if (command.kind === 'create') return apiRequest(`/api/cinematic/projects/${encodeURIComponent(projectId)}/series`, {
    method: 'POST', body: { title: command.title, expectedProjectVersion: projectVersion }, schema: cinematicSeriesMutationSchema
  });
  if (!seriesId || !seriesVersion) throw new Error('Series workspace is unavailable.');
  const path = `/api/cinematic/series/${encodeURIComponent(seriesId)}`;
  if (command.kind === 'chapter') return apiRequest(`${path}/chapters`, { method: 'POST',
    body: { ...command, expectedVersion: seriesVersion, sourceProjectId: projectId, expectedProjectVersion: projectVersion }, schema: cinematicSeriesMutationSchema });
  const workspace = await apiRequest(command.kind === 'season' ? `${path}/seasons` : path, {
    method: command.kind === 'season' ? 'POST' : 'PATCH', body: { ...command, expectedVersion: seriesVersion }, schema: cinematicSeriesWorkspaceSchema
  });
  return { project: null, workspace };
}
