import crypto from 'crypto';
import {previousStoryShot,continuityFrameDetail} from './StoryContinuityFrame.js';
import {resolveProjectWritingPolicy, resolveWritingPreferences, validateWritingSettings, validateStoryDirection, directionSetup, chapterTargetSeconds, withStorySkillOverride } from '../../config/storyWritingSettings.js';
import { cinematicStoryboardPromptComposer } from './CinematicStoryboardPromptComposer.js';
import { createManualStoryboardScene, normalizeManualStoryboard } from './CinematicManualStoryboard.js';
import { normalizeStoryboardRenderStyle } from './CinematicStoryboardRenderStyle.js';
import { sceneEnvironmentContext, sceneEnvironmentSources, shotEnvironmentSource, storeSceneEnvironmentSource, normalizeCinematicSceneReference } from './CinematicSceneEnvironment.js';
import { normalizeStoryIntent, storyAuthoringConfiguration } from '../../config/cinematicStoryConfiguration.js';
import { cinematicWorkflowPolicy, resolveCinematicRewampExposure } from '../../config/cinematicRewampConfiguration.js';
import { normalizeCastMode, resolveShotCastIds, resolveShotLookIds } from './CinematicCastCoverage.js';
import { extractAuthorDirection } from './StoryboardKeyframeContractCompiler.js';
import { cinematicProjectRepository } from '../../repositories/cinematic/CinematicProjectRepository.js';
import { assetRepo } from '../../repositories/assets/AssetRepository.js';
import { createPrefixedId } from '../../repositories/schemaVersioning.js';
import { cinematicStoryboardAssetService } from '../assets/CinematicStoryboardAssetService.js';
import { cinematicLastFrameService } from '../assets/CinematicLastFrameService.js';
import { facelessPrevisAssetService } from '../assets/FacelessPrevisAssetService.js';
import { cinematicWardrobeAuthorityService } from '../assets/CinematicWardrobeAuthorityService.js';
import { characterUsageService } from '../character-profiles/CharacterUsageService.js';
import { characterLookService } from '../character-profiles/CharacterLookService.js';
import { adminPolicyService } from '../admin/AdminPolicyService.js';
import { videoProviderTaskRepository } from '../../repositories/generation/VideoProviderTaskRepository.js';
import { videoCapabilityRegistry } from '../generation/VideoCapabilityRegistry.js';
import { eligibleDurations } from '../generation/VideoDurationReconciliation.js';
import { videoGenerationApplicationService } from '../generation/VideoGenerationApplicationService.js';
import { cinematicStoryEnhancementService } from '../generation/CinematicStoryEnhancementService.js';
import { cinematicFullStoryService, planSceneSections } from '../generation/CinematicFullStoryService.js';
import { cinematicWritingOperationService } from '../generation/CinematicWritingOperationService.js';
import { normalizeStoryImport, createImportedFullStoryRevision, normalizeBriefImport } from './CinematicStoryImport.js';
import { assertSiblingOrder, buildAuthoringContinuity, continuitySourceKey, shotContinuityItems } from './CinematicAuthoringContinuity.js';
import { projectVideoDirection, withProjectVideoDirection } from './CinematicProjectVideoDirection.js';
import { chapterOutlineSettings, chapterOutlineSourceKey, normalizeChapterOutlineRows, assertCurrentChapterOutline, approvedChapterOutline } from './CinematicChapterOutline.js';
import { cinematicWardrobeSuggestionService } from '../generation/CinematicWardrobeSuggestionService.js';
import { cinematicStoryPlanService } from '../generation/CinematicStoryPlanService.js';
import {
  analyzeStoryPlanSource,
  buildFilmScriptPreview,
  evaluateStoryPlanFilmReadiness,
  filmReadinessNotEvaluated
} from './StoryPlanFilmReadiness.js';
import { normalizeDialogueReview } from './CinematicDialogueTiming.js';
import { compileCinematicShotDocument, compileStoryShotPrompt, shotPromptSourceFingerprint } from './CinematicShotDocumentCompiler.js';
import {compileStoryPromptPacket, storyPromptKind} from './CinematicStoryPromptPacket.js';
import {compileMergedStoryPrompt, savedMergeSources} from './CinematicMergedStoryPrompt.js';
import {isValidRevisionTiming} from './StoryRevisionTiming.js';
import {mergedSequenceClock, normalizeMergedStoryReferences} from './StoryPromptFormatting.js';
import { cinematicDataLineageService } from './CinematicDataLineageService.js';
import { cinematicFieldManifestService } from './CinematicFieldManifestService.js';
import { cinematicAuthoringStateService, cinematicFieldKey } from './CinematicAuthoringStateService.js';
import { cinematicSimpleAuthoringService } from './CinematicSimpleAuthoringService.js';
import { storyboardKeyframeContractCompiler } from './StoryboardKeyframeContractCompiler.js';
import { cinematicVideoPacketCompiler, fingerprintVideoPacketAuthority } from './CinematicVideoPacketCompiler.js';
import { assessCinematicTake, assessCinematicTakeCompatibility, describeCinematicDurationOverride } from './CinematicTakeEligibility.js';
import { cinematicTimelineCompiler } from './CinematicTimelineCompiler.js';
import { deriveStoryboardVideoCompatibility } from './CinematicStoryboardSourceCompatibility.js';
import { fingerprintVideoReferencePlan } from '../generation/VideoReferencePlan.js';
import { CinematicVideoReferencePlanService, cinematicVideoReferenceMode } from './CinematicVideoReferencePlanService.js';
import { cinematicGeneratedCastService } from './CinematicGeneratedCastService.js';
import { videoClipBundleService } from '../assets/VideoClipBundleService.js';
import { CinematicSeriesService, isCinematicProjectEditable } from './CinematicSeriesService.js';
import { pendingChapterProposal } from './CinematicChapterAuthoring.js';
import {
  applySceneProposal as applySceneAuthoringProposal,
  createManualSceneOutline,
  createSceneProposal,
  discardSceneProposal as discardSceneAuthoringProposal,
  ensureSceneAuthoring,
  updateSceneOutline as updateSceneAuthoringOutline
} from './CinematicSceneAuthoring.js';
import {
  applyShotProposal as applyShotAuthoringProposal,
  createManualShot as createManualAuthoringShot,
  createShotProposal,
  discardShotProposal as discardShotAuthoringProposal,
  ensureShotAuthoring,
  hasProductionEvidence,
  resolveShotDocument,
  updateShotDocument as updateShotAuthoringDocument,
  validatedShotPrompt,
  writeShotPromptOverride
} from './CinematicShotAuthoring.js';

const STAGES = ['setup', 'cast', 'story-plan', 'storyboard', 'produce', 'finish'];
const DURATIONS = new Set(cinematicWorkflowPolicy.projectCreation.chapterDurationsSeconds);

export class CinematicApplicationService {
  constructor({
    repository = cinematicProjectRepository,
    seriesService = null,
    storyboardAssetService = cinematicStoryboardAssetService,
    lastFrameService = cinematicLastFrameService,
    facelessAssetService = facelessPrevisAssetService,
    wardrobeAuthorityService = cinematicWardrobeAuthorityService,
    characterAuthorizationService = characterUsageService,
    lookService = characterLookService,
    generatedCastService = cinematicGeneratedCastService,
    backofficePolicy = adminPolicyService,
    providerTaskRepository = videoProviderTaskRepository,
    videoCapabilities = videoCapabilityRegistry,
    videoGenerationService = videoGenerationApplicationService,
    storyEnhancementService = cinematicStoryEnhancementService,
    fullStoryService = cinematicFullStoryService,
    writingOperationService = cinematicWritingOperationService,
    wardrobeSuggestionService = cinematicWardrobeSuggestionService,
    storyPlanService = cinematicStoryPlanService,
    assetRepository = assetRepo,
    clipBundleService = videoClipBundleService,
    dataLineageService = cinematicDataLineageService,
    fieldManifestService = cinematicFieldManifestService,
    authoringStateService = cinematicAuthoringStateService,
    simpleAuthoringService = cinematicSimpleAuthoringService,
    keyframeContractCompiler = storyboardKeyframeContractCompiler,
    videoPacketCompiler = cinematicVideoPacketCompiler,
    timelineCompiler = cinematicTimelineCompiler
  } = {}) {
    this.repository = repository;
    this.seriesService = seriesService || new CinematicSeriesService({ repository, normalizeSetup,
      invalidateCastSources: invalidateReplacedCastSources });
    this.storyboardAssetService = storyboardAssetService;
    this.lastFrameService = lastFrameService;
    this.facelessAssetService = facelessAssetService;
    this.wardrobeAuthorityService = wardrobeAuthorityService;
    this.characterAuthorizationService = characterAuthorizationService;
    this.lookService = lookService;
    this.generatedCastService = generatedCastService;
    this.videoReferencePlanService = new CinematicVideoReferencePlanService({ lookService, generatedCastService });
    this.backofficePolicy = backofficePolicy;
    this.providerTaskRepository = providerTaskRepository;
    this.videoCapabilities = videoCapabilities;
    this.videoGenerationService = videoGenerationService;
    this.storyEnhancementService = storyEnhancementService;
    this.fullStoryService = fullStoryService;
    this.writingOperationService = writingOperationService;
    this.wardrobeSuggestionService = wardrobeSuggestionService;
    this.storyPlanService = storyPlanService;
    this.assetRepository = assetRepository;
    this.clipBundleService = clipBundleService;
    this.dataLineageService = dataLineageService;
    this.fieldManifestService = fieldManifestService;
    this.authoringStateService = authoringStateService;
    this.simpleAuthoringService = simpleAuthoringService;
    this.keyframeContractCompiler = keyframeContractCompiler;
    this.videoPacketCompiler = videoPacketCompiler;
    this.timelineCompiler = timelineCompiler;
  }

  listProjects(actorContext, query) {
    return this.repository.listForActor(actorContext, query);
  }

  deleteProductionProject(id, input, actorContext) {
    return this.seriesService.deleteProductionProject(id, input, actorContext);
  }

  async episodeWritingContext(project, actor, workspace) {
    const series = workspace || await this.seriesService.getWorkspace(project.id, actor);
    const rootId = series.productionProject.storyProjectId;
    const root = rootId === project.id ? project : await this.repository.findForActor(rootId, actor);
    if (!root) throw new CinematicError('cinematic_project_not_found', 'Full Story Project not found.', 404);
    const confirmed = root.fullStoryVersions?.find(item => item.id === root.confirmedFullStoryVersionId);
    return {
      ...buildAuthoringContinuity(series.chapters, project.id),
      canon: confirmed ? {revisionId: confirmed.id, text: confirmed.content} : null,
      priorEpisodeSummary: root.setup?.priorEpisodeSummary || null
    };
  }

  async projectWritingSettings(project, actor, workspace) {
    if (!project.seriesMembership && !project.chapterOrigin) return project.writingSettings;
    const series = workspace || await this.seriesService.getWorkspace(project.id, actor);
    const rootId = series.productionProject.storyProjectId;
    if (rootId === project.id) return project.writingSettings;
    const root = await this.repository.findForActor(rootId, actor);
    if (!root) throw new CinematicError('cinematic_project_not_found', 'Full Story Project not found.', 404);
    return root.writingSettings;
  }

  async writingSource(projectId, { operation, input = {}, sceneId, assignmentId }, actor) {
    if (!actor?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actor);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    if (!['wardrobe', 'story_plan'].includes(operation) || input.expectedVersion !== undefined) assertExpectedVersion(project, input.expectedVersion);
    const scene = sceneId ? project.scenes?.find(item => item.id === sceneId) : null;
    if (sceneId && !scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
    const assignment = assignmentId ? project.castAssignments?.find(item => item.id === assignmentId && item.active !== false) : null;
    if (assignmentId && !assignment) throw new CinematicError('cinematic_cast_assignment_not_found', 'Cast Assignment not found.', 404);
    if (['shots', 'environment', 'scene_direction'].includes(operation) && !scene) throw new CinematicError('cinematic_scene_not_found', 'Select a Scene first.', 400);
    if (operation === 'wardrobe' && !assignment) throw new CinematicError('cinematic_cast_assignment_not_found', 'Select a Character first.', 400);
    if (operation === 'shots' && input.purpose === 'merge_shot_prompt') savedMergeSources(scene,input.shotIds,input.template);
    if (operation === 'chapters' && input.purpose === 'episode_publication') publicationWritingInput(project, input);
    const workspace = await this.seriesService.getWorkspace(projectId, actor);
    const rootId = workspace.productionProject.storyProjectId;
    const root = rootId === project.id ? project : await this.repository.findForActor(rootId, actor);
    if (!root) throw new CinematicError('cinematic_project_not_found', 'Full Story Project not found.', 404);
    const story = root.fullStoryVersions?.find(item => item.id === root.confirmedFullStoryVersionId)
      || root.fullStoryVersions?.find(item => item.id === root.activeFullStoryVersionId);
    const policy = operation === 'wardrobe' ? this.wardrobeSuggestionService.policyLoader()
      : ['story_plan', 'scene_direction'].includes(operation) ? this.storyPlanService.policyLoader() : this.fullStoryService.policyLoader();
    const repairBudget = operation === 'story_plan' ? this.storyPlanService.getBillingBudget?.(policy) : null;
    const sequentialPlan = operation === 'chapters' && input.scope !== 'selected' && input.sequentialChapters === true
      ? (approvedChapterOutline(root) || plannedChapterSequence(root.setup)).slice(0, cinematicWorkflowPolicy.authoring.generatedChapterMaximum)
      : null;
    const chapterStory = (operation === 'scenes' && project.chapterVersions?.find(item=>item.id===project.activeChapterVersionId)?.story) || project.chapterStory || '';
    const callCount = operation === 'scenes' ? planSceneSections(chapterStory).length : sequentialPlan?.length ?? 1;
    // A UTF-16 code unit can occupy up to three UTF-8 bytes in the preceding chapter excerpt.
    const continuationInputBytes = (callCount - 1) * cinematicWorkflowPolicy.authoring.continuityExcerptCharacters * 3;
    const maxOutputTokens = repairBudget?.maxOutputTokens ?? (operation === 'chapter_outline'
      ? cinematicWorkflowPolicy.authoring.chapterOutlineMaximumOutputTokens
      : operation === 'environment' ? Math.min(policy.maxOutputTokens, 2500) : policy.maxOutputTokens * callCount);
    const characterSources = operation === 'characters' && input.scope === 'whole_story'
      ? await this.storyCharacterSources(root, workspace, actor) : undefined;
    const continuity = ['full_story', 'chapters', 'scenes', 'shots'].includes(operation)
      ? workspace.chapters.map(item => ({
        projectId: item.projectId, version: item.version, activeChapterVersionId: item.activeChapterVersionId,
        seasonId: item.seasonId, order: item.order, title: item.title, story: item.storyBrief
      })) : [];
    const usesProjectWriter = ['full_story','chapters','chapter_outline','scenes','shots','characters','environment'].includes(operation);
    const writingTask = operation === 'characters' ? 'full_story' : operation;
    const writingPreferences = usesProjectWriter && root.writingSettings
      ? resolveWritingPreferences(withStorySkillOverride(root.writingSettings,input.skillIdsOverride),writingTask,
        {projectTitle:project.title,fullStory:story?.content,chapterStory:project.chapterStory,scene,instruction:input.instruction}) : null;
    const modelOperation = (operation === 'shots' && input.purpose === 'merge_shot_prompt'
      || operation === 'chapters' && input.purpose === 'episode_publication') ? input.purpose : operation;
    const route = usesProjectWriter ? resolveProjectWritingPolicy(policy, writingPreferences?.modelId, modelOperation) : policy;
    const { model } = route;
    return { model, maxOutputTokens, callCount, continuationInputBytes, source: {
      projectId, projectVersion: project.version, rootId, rootVersion: root.version,
      title: project.title, settings: project.setup, fullStory: story?.content || '',
      chapterStory, chapterRevisionId: project.activeChapterVersionId,
      characters: (project.castAssignments || []).filter(item => item.active !== false).slice(0, 24)
        .map(item => ({ id: item.id, name: item.displayName, role: item.storyRole,
          objective: item.objective, traits: item.personalityTraits, voice: item.voice })),
      scenes: scene ? [{...scene, mergedPrompts:undefined}] : (project.scenes || []).map(item => ({ id: item.id, title: item.title,
        setting: item.setting, synopsis: item.synopsis, objective: item.objective })),
      assignment, continuity, characterSources, repairBudget, provider: route.provider, model, maxOutputTokens,
      ...(writingPreferences ? { writingPreferences } : {}),
      ...(sequentialPlan ? { sequentialPlan, continuationInputBytes } : {})
    } };
  }

  async quoteWriting(projectId, payload, actor) {
    const allowed = ['full_story', 'characters', 'chapter_outline', 'chapters', 'scenes', 'shots', 'environment', 'wardrobe', 'story_plan', 'scene_direction'];
    if (!allowed.includes(payload?.operation) || !payload.input || typeof payload.input !== 'object' || Array.isArray(payload.input)) {
      throw new CinematicError('cinematic_writing_operation_invalid', 'Select a supported writing operation and input.', 400);
    }
    const request = writingRequest(payload);
    const prepared = await this.writingSource(projectId, request, actor);
    if (payload.operation === 'full_story') return { id: null, operation: 'full_story', credits: 0, billingStatus: 'free',
      expiresAt: null, status: 'free' };
    return this.writingOperationService.quote({ userId: actor.userId, actor, projectId, operation: payload.operation,
      request, ...prepared });
  }

  async executeWriting(projectId, payload, actor, { onProgress = null } = {}) {
    const request = writingRequest(payload);
    const { operation, input, sceneId, assignmentId } = request;
    const run = ({ beforeDispatch } = {}) => {
      switch (operation) {
        case 'characters': return this.proposeFullStory(projectId, { ...input, purpose: 'characters' }, actor, { beforeDispatch });
        case 'chapter_outline': return this.proposeChapterOutline(projectId, input, actor, { beforeDispatch });
        case 'chapters': return input.purpose === 'episode_publication'
          ? this.draftEpisodePublication(projectId, input, actor, beforeDispatch)
          : this.proposeChapters(projectId, input, actor, { beforeDispatch, onProgress });
        case 'scenes': return this.proposeScenes(projectId, input, actor, { beforeDispatch, onProgress });
        case 'shots': return this.proposeShots(projectId, sceneId, input, actor, { beforeDispatch });
        case 'environment': return this.proposeSceneEnvironment(projectId, sceneId, input, actor, { beforeDispatch });
        case 'wardrobe': return this.suggestWardrobe(projectId, assignmentId, actor, { beforeDispatch });
        case 'story_plan': return this.generateStoryPlan(projectId, input, actor, { onProgress, beforeDispatch });
        case 'scene_direction': return this.generateSceneDirection(projectId, sceneId, input, actor, { beforeDispatch });
        default: throw new CinematicError('cinematic_writing_operation_invalid', 'Unsupported writing operation.', 400);
      }
    };
    return this.writingOperationService.execute({ userId: actor?.userId, actor, projectId, operation,
      id: payload.input?.writingQuoteId, request, loadSource: async () => (await this.writingSource(projectId, request, actor)).source, run });
  }

  async getWritingOperation(projectId, operationId, actor) {
    if (!actor?.userId || !await this.repository.findForActor(projectId, actor)) {
      throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    }
    return this.writingOperationService.read(operationId, actor.userId, projectId);
  }

  getBriefWritingOperation(operationId, actor) {
    if (!actor?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    return this.writingOperationService.read(operationId, actor.userId, null);
  }

  getSeriesWorkspace(projectId, actor) { return this.seriesService.getWorkspace(projectId, actor); }
  async createSeries(projectId, input, actor) {
    const result = await this.seriesService.createFromProject(projectId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor) };
  }
  updateSeries(seriesId, input, actor) { return this.seriesService.update(seriesId, input, actor); }
  addSeriesSeason(seriesId, input, actor) { return this.seriesService.addSeason(seriesId, input, actor); }
  async addSeriesChapter(seriesId, input, actor) {
    const result = await this.seriesService.addChapter(seriesId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor) };
  }
  async updateSeriesChapter(projectId, input, actor) {
    const result = await this.seriesService.updateChapter(projectId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor) };
  }
  async restoreSeriesChapter(projectId, revisionId, input, actor) {
    const result = await this.seriesService.restoreChapter(projectId, revisionId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor) };
  }
  async applyChapterProposal(projectId, proposalId, input, actor) {
    const result = await this.seriesService.applyChapterProposal(projectId, proposalId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor) };
  }
  async discardChapterProposal(projectId, proposalId, actor) {
    const result = await this.seriesService.discardChapterProposal(projectId, proposalId, actor);
    return { ...result, project: await this.getProject(result.project.id, actor) };
  }
  async upsertSharedCharacterDossier(projectId, input, actor) {
    if (input?.characterSourceKey) {
      const workspace = await this.seriesService.getWorkspace(projectId, actor);
      const root = await this.repository.findForActor(workspace.productionProject.storyProjectId, actor);
      const sources = await this.storyCharacterSources(root, workspace, actor);
      if (characterSourcesKey(sources) !== input.characterSourceKey) {
        throw new CinematicError('cinematic_character_sources_changed', 'The saved story changed. Check the cast again.', 409);
      }
    }
    const sourceType = input?.sourceType === 'character' ? 'character' : 'dossier';
    let storyReference;
    const assetId = Object.hasOwn(input, 'storyOutfit') ? input.storyOutfit?.assetId : input.storyReferenceAssetId;
    if (assetId !== undefined) {
      if (!actor?.userId || sourceType !== 'dossier' || typeof assetId !== 'string') {
        throw new CinematicError('cinematic_story_reference_invalid', 'Select an owned character reference image.', 400);
      }
      const asset = await this.assetRepository.findByIdForOwner(assetId, actor.userId);
      if (!asset || asset.status !== 'active' || asset.assetType !== 'generation_reference'
        || asset.metadata?.role !== 'character_reference' || asset.metadata?.sourceMode !== 'story-character'
        || !asset.publicUrl?.startsWith('/outputs/references/')) {
        throw new CinematicError('cinematic_story_reference_unavailable', 'Character reference image is unavailable.', 404);
      }
      storyReference = { assetId: asset.id, imageUrl: asset.publicUrl };
    }
    const authorizedCharacter = sourceType === 'character'
      ? await this.characterAuthorizationService.validateGenerationContext({
        purpose: 'character_usage',
        characterProfileId: input.characterProfileId,
        characterProfileVersionId: input.characterProfileVersionId,
        useCase: 'cinematic',
        sourceType: 'cinematic_project',
        sourceId: projectId
      }, actor)
      : null;
    const result = await this.seriesService.upsertSharedDossier(projectId, {
      ...input,
      sourceType,
      authorizedCharacter,
      storyReference
    }, actor);
    return {
      ...result,
      project: await this.getProject(result.project.id, actor),
      storyProject: await this.getProject(result.storyProject.id, actor)
    };
  }
  async updateSharedVoice(projectId, assignmentId, input, actor) {
    const result = await this.seriesService.updateSharedVoice(projectId, assignmentId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor), storyProject: await this.getProject(result.storyProject.id, actor) };
  }
  async setChapterCharacters(projectId, input, actor) {
    const result = await this.seriesService.setChapterCharacters(projectId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor) };
  }

  async detachSharedCharacter(projectId, assignmentId, input, actor) {
    const result = await this.seriesService.detachSharedCharacter(projectId, assignmentId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor), storyProject: await this.getProject(result.storyProject.id, actor) };
  }

  async removeSharedCharacter(projectId, assignmentId, input, actor) {
    const result = await this.seriesService.removeSharedCharacter(projectId, assignmentId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor), storyProject: await this.getProject(result.storyProject.id, actor) };
  }

  async detachSharedCharacter(projectId, assignmentId, input, actor) {
    const result = await this.seriesService.detachSharedCharacter(projectId, assignmentId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor), storyProject: await this.getProject(result.storyProject.id, actor) };
  }

  async removeSharedCharacter(projectId, assignmentId, input, actor) {
    const result = await this.seriesService.removeSharedCharacter(projectId, assignmentId, input, actor);
    return { ...result, project: await this.getProject(result.project.id, actor), storyProject: await this.getProject(result.storyProject.id, actor) };
  }

  getVideoCapabilities() {
    return this.videoGenerationService.getCatalog({ capability: 'cinematic' });
  }

  getAuthoringManifest() {
    return this.fieldManifestService.getPublicManifest();
  }

  async getDataLineage(projectId, scope, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    return this.dataLineageService.build(project, scope || {});
  }

  async updateWritingSettings(projectId, input, actorContext) {
    await this.seriesService.mutateWithCharacterProjection(projectId, actorContext, (project, root) => {
      if (root.id !== project.id) throw new CinematicError('cinematic_writing_settings_root_required', 'Update writing settings on the story project.', 409);
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      project.writingSettings = validateWritingSettings({ ...input, customSkills:input.customSkills ?? project.writingSettings?.customSkills,
        direction: input.direction ?? project.writingSettings?.direction });
      if (project.writingSettings.direction) {
        const direction = project.writingSettings.direction;
        Object.assign(project.setup,directionSetup(direction));
        project.aspectRatio = direction.aspectRatio;
      }
      project.version += 1;
      return project;
    });
    return this.getProject(projectId, actorContext);
  }

  async episodePublication(projectId, actor) {
    const project = await this.repository.findForActor(projectId, actor);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Episode not found.', 404);
    return publicationView(project);
  }

  async draftEpisodePublication(projectId, input, actor, beforeDispatch) {
    const project = await this.repository.findForActor(projectId, actor);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Episode not found.', 404);
    assertExpectedVersion(project, input.expectedVersion);
    const context = publicationWritingInput(project, input);
    const workspace = await this.seriesService.getWorkspace(project.id, actor);
    const continuity = await this.episodeWritingContext(project, actor, workspace);
    const writingSettings = await this.projectWritingSettings(project, actor, workspace);
    await beforeDispatch?.();
    const draft = await this.fullStoryService.draftEpisodePublication({
      ...context, direction:writingSettings?.direction || context.direction, canon:continuity.canon?.text
    }, writingSettings);
    return {...draft, sourceRevisionId:context.sourceRevisionId};
  }

  async saveEpisodePublication(projectId, input, actor) {
    return this.repository.mutateForActor(projectId, actor, async project => {
      assertEditable(project);
      assertExpectedVersion(project, input.expectedVersion);
      const view = publicationView(project);
      if (!view.sourceRevisionId || input.sourceRevisionId !== view.sourceRevisionId)
        throw new CinematicError('cinematic_episode_publication_stale', 'Review the current episode before saving.', 409);
      if (input.cover && !input.platform) {
        const cover = input.cover;
        if (!publicationText(cover.jobId,200) || !publicationText(cover.prompt,24000) ||
            !publicationText(cover.concept,4000) || !validPublicationScene(project, cover.sceneId) ||
            !Array.isArray(cover.referenceIds) || cover.referenceIds.length > 32 ||
            !cover.referenceIds.every(id => publicationText(id,300)) || new Set(cover.referenceIds).size !== cover.referenceIds.length)
          throw new CinematicError('cinematic_episode_publication_invalid','Review the cover image and its reference list.');
        const asset = await this.storyboardAssetService.approveGenerationResult({jobId:cover.jobId},actor);
        view.publication.cover = {jobId:cover.jobId, assetId:asset.assetId, imageUrl:asset.imageUrl, thumbnailUrl:asset.thumbnailUrl,
          concept:cover.concept.trim(), prompt:cover.prompt.trim(), sceneId:cover.sceneId || null,
          referenceIds:cover.referenceIds, sourceRevisionId:view.sourceRevisionId};
      } else {
        if (input.cover || !['facebook','tiktok'].includes(input.platform) || !publicationText(input.text,12000) || !publicationText(input.language,80))
          throw new CinematicError('cinematic_episode_publication_invalid','Review the platform, language and caption.');
        view.publication.copy[input.platform] = {language:input.language,text:input.text.trim(),sourceRevisionId:view.sourceRevisionId};
      }
      project.episodePublication = view.publication;
      project.version += 1;
      return publicationView(project);
    });
  }

  async getProject(projectId, actorContext) {
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    const shared = project.seriesMembership || project.chapterOrigin
      ? await this.seriesService.getChapterContextProjection(projectId, actorContext) : null;
    if (shared?.castAssignments) project.castAssignments = shared.castAssignments;
    if (shared?.writingSettings) project.writingSettings = shared.writingSettings;
    project.videoDirection = shared?.videoDirection ?? String(project.setup?.videoDirection || '');
    for (const scene of project.scenes) {
      if (scene.approvedEnvironmentSource && !scene.environmentSources) {
        scene.environmentSources = sceneEnvironmentSources(scene);
      }
      for (const saved of scene.mergedPrompts || []) {
        saved.text = normalizeMergedStoryReferences(saved.text);
        saved.maximumPromptCharacters = cinematicWorkflowPolicy.authoring.videoPromptMaximumCharacters;
        const ids = saved.shots.map(shot => shot.id);
        const unavailable = ids.filter(id => {
          const shot = scene.shots.find(item => item.id === id);
          return !shot || !Number.isSafeInteger(shot.durationMs) || shot.durationMs < 1;
        });
        if (unavailable.length) {
          saved.outdatedShotIds = unavailable;
          continue;
        }
        const current = compileMergedStoryPrompt(project,scene,ids,saved.template);
        saved.missingCharacters = current.missingCharacters;
        saved.outdatedShotIds = current.shots.filter((shot,index) => shot.id !== ids[index] ||
          shot.sourceFingerprint !== saved.shots[index].sourceFingerprint).map(shot => shot.id);
        if (!saved.outdatedShotIds.length && current.sourceFingerprint !== saved.sourceFingerprint) saved.outdatedShotIds = ids;
      }
    }
    const summaries = this.videoGenerationService.getStoredTaskSummaries
      ? await this.videoGenerationService.getStoredTaskSummaries(
        project.generationAttempts.map(item => item.generationJobId).filter(id => id?.startsWith('videotask_')), actorContext) : [];
    const tasks = new Map(summaries.map(task => [task.id, task]));
    project.generationAttempts = project.generationAttempts.map(attempt => {
      const task = tasks.get(attempt.generationJobId);
      return task ? { ...attempt, status: ['approved', 'superseded'].includes(attempt.status) ? attempt.status : task.status,
        outputAsset: task.outputAsset, settlementStatus: task.billingStatus || attempt.settlementStatus } : attempt;
    });
    return reconcileCastIdentityReadiness(project);
  }

  createProject(input, actorContext) {
    const imported = input?.storyImport == null ? null : normalizeStoryImport(input.storyImport);
    const setup = normalizeSetup(input, { allowEmptyStory: Boolean(imported) || input?.creationIntent === 'draft' });
    if (input.storyDirection) setup.storyDirection = validateStoryDirection(input.storyDirection);
    if (imported) setup.initialFullStory = createImportedFullStoryRevision(imported);
    return this.seriesService.createProductionProject(setup, actorContext);
  }

  briefWritingSource(input, actorContext) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const policy = this.storyEnhancementService.policyLoader();
    return { model: policy.model, maxOutputTokens: policy.maxOutputTokens,
      source: { model: policy.model, maxOutputTokens: policy.maxOutputTokens, provider: policy.provider } };
  }

  quoteBriefWriting(payload, actor) {
    if (payload?.operation !== 'brief' || !payload.input || typeof payload.input !== 'object' || Array.isArray(payload.input)) {
      throw new CinematicError('cinematic_writing_operation_invalid', 'Select the Brief writing operation.', 400);
    }
    const request = writingRequest(payload);
    return this.writingOperationService.quote({ userId: actor?.userId, projectId: null, operation: 'brief', request,
      ...this.briefWritingSource(request.input, actor) });
  }

  enhanceStory(input, actorContext) {
    const request = writingRequest({ operation: 'brief', input });
    return this.writingOperationService.execute({ userId: actorContext?.userId, projectId: null, operation: 'brief',
      id: input?.writingQuoteId, request, loadSource: async () => this.briefWritingSource(request.input, actorContext).source,
      run: () => this.storyEnhancementService.enhance(request.input) });
  }

  async proposeFullStory(projectId, input, actorContext, { beforeDispatch } = {}) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    assertExpectedVersion(project, input?.expectedVersion);
    if (input?.purpose === 'characters' && input.scope === 'whole_story') {
      assertEditable(project);
      const workspace = await this.seriesService.getWorkspace(projectId, actorContext);
      const root = await this.repository.findForActor(workspace.productionProject.storyProjectId, actorContext);
      const sources = await this.storyCharacterSources(root, workspace, actorContext);
      const sourceKey = characterSourcesKey(sources);
      await beforeDispatch?.();
      const result = await this.fullStoryService.proposeCharacters({
        sources, existingCharacters: root.castAssignments.filter(item => item.active !== false),
        writingSettings: withStorySkillOverride(root.writingSettings, input.skillIdsOverride),
        selectedCharacterIds: input.selectedCharacterIds
      });
      const latestWorkspace = await this.seriesService.getWorkspace(projectId, actorContext);
      const latestRoot = await this.repository.findForActor(root.id, actorContext);
      if (sourceKey !== characterSourcesKey(await this.storyCharacterSources(latestRoot, latestWorkspace, actorContext))) {
        throw new CinematicError('cinematic_character_sources_changed', 'The saved story changed. Check the cast again.', 409);
      }
      return { ...result, sourceKey, sourceTitles: sources.map(source => source.title) };
    }
    const active = project.fullStoryVersions.find(item => item.id === project.activeFullStoryVersionId) || null;
    if (input?.purpose === 'sync_canon') {
      assertEditable(project);
      const chapters = await this.seriesService.canonBatchSources(projectId, actorContext);
      const batch = canonBatch(project, chapters);
      const report = await this.seriesService.fillMissingProductionPlans(projectId, project.version, actorContext);
      if (!batch.changed.length) {
        if (report.updatedShotPlans.length) return {...report, plansOnly: true};
        throw new CinematicError('cinematic_canon_no_changes', 'No saved episode changes to sync.', 409);
      }
      const result = await this.fullStoryService.propose({
        projectTitle: project.title, currentFullStory: active?.content || '', storyBrief: project.setup?.storyBrief,
        format: project.setup?.format, writingSettings: await this.projectWritingSettings(project, actorContext),
        continuity: {editedEpisodes:batch.changed, priorEpisodeSummary:project.setup?.priorEpisodeSummary},
        revisionInstruction: 'Revise the full canon in its original language using the saved episode edits. Preserve unrelated material. Separate objective truth, what each character knows, and when a secret is revealed. Do not invent resolutions or rewrite future episodes.'
      });
      return {...result, ...report, sourceKey:batch.key, sourceTitles:batch.changed.map(chapter => chapter.title)};
    }
    if (input?.purpose === 'story_direction') {
      assertEditable(project);
      return this.fullStoryService.suggestDirection(input.script, await this.projectWritingSettings(project, actorContext));
    }
    const propose = input?.purpose === 'characters'
      ? this.fullStoryService.proposeCharacters.bind(this.fullStoryService)
      : this.fullStoryService.propose.bind(this.fullStoryService);
    await beforeDispatch?.();
    const writingSettings = withStorySkillOverride(await this.projectWritingSettings(project, actorContext),input?.skillIdsOverride);
    const setup = {...project.setup,...directionSetup(writingSettings?.direction)};
    return propose({
      writingSettings,
      projectTitle: project.title,
      storyBrief: project.setup?.storyBrief,
      currentFullStory: active?.content || '',
      continuity: await this.episodeWritingContext(project, actorContext),
      revisionInstruction: input?.revisionInstruction,
      format: setup.format,
      targetDurationSeconds: writingSettings?.direction?.targetSeconds ?? setup.durationSeconds,
      storySettings: normalizeStoryIntent(setup),
      existingCharacters: (project.castAssignments || []).filter(item => item.active !== false).map(item => ({
        id: item.id,
        displayName: item.displayName,
        storyRole: item.storyRole,
        objective: item.objective,
        personalityTraits: item.personalityTraits
      }))
    });
  }

  async storyCharacterSources(root, workspace, actor) {
    if (!root) throw new CinematicError('cinematic_project_not_found', 'Full Story Project not found.', 404);
    const full = root.fullStoryVersions.find(item => item.id === root.activeFullStoryVersionId);
    const chapters = await Promise.all(workspace.chapters.map(chapter =>
      chapter.projectId === root.id ? root : this.repository.findForActor(chapter.projectId, actor)));
    const sources = full?.content?.trim()
      ? [{ id: full.id, title: root.title, kind: 'full_story', text: full.content.trim() }] : [];
    for (const [index, chapter] of chapters.entries()) {
      if (!chapter) throw new CinematicError('cinematic_character_source_unavailable',
        `Could not read ${workspace.chapters[index].title}. Try again.`, 409);
      const revision = chapter.chapterVersions?.find(item => item.id === chapter.activeChapterVersionId);
      const text = String(revision?.story || chapter.chapterStory || '').trim();
      if (text && !sources.some(source => source.text === text)) sources.push({
        id: revision?.id || chapter.id, title: chapter.chapterTitle || chapter.title, kind: 'chapter', text
      });
    }
    return sources;
  }

  saveFullStoryRevision(projectId, input, actorContext) {
    const imported = input?.importFileName == null ? null : normalizeStoryImport({ fileName: input.importFileName, content: input.content });
    const content = normalizeFullStoryText(imported?.content ?? input?.content);
    const instruction = normalizeFullStoryInstruction(input?.revisionInstruction);
    const source = !imported && ['manual', 'ai', 'restore'].includes(input?.source) ? input.source : 'manual';
    const sync = input?.canonSourceKey !== undefined;
    const mutate = sync ? this.seriesService.mutateProjectSetup.bind(this.seriesService) : this.repository.mutateForActor.bind(this.repository);
    return mutate(projectId, actorContext, (project, readSources) => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const current = project.fullStoryVersions.find(item => item.id === project.activeFullStoryVersionId) || null;
      const batch = sync ? canonBatch(project, readSources()) : null;
      if (sync && (!batch.changed.length || batch.key !== input.canonSourceKey)) throw new CinematicError('cinematic_canon_review_stale', 'An episode or Canon changed. Prepare the review again.', 409);
      if (!sync && !imported && current?.content === content && !Array.isArray(input?.characters)) return project;
      const origin = source === 'restore'
        ? [...project.fullStoryVersions].reverse().find(item => item.content === content)
        : current;
      const now = new Date().toISOString();
      for (const revision of project.fullStoryVersions) {
        if (revision.status === 'active') revision.status = 'superseded';
      }
      const revision = {
        id: createPrefixedId('cinefull'),
        version: Math.max(0, ...project.fullStoryVersions.map(item => Number(item.version) || 0)) + 1,
        parentRevisionId: current?.id || null,
        content,
        source,
        ...(imported ? { importFileName: imported.fileName, importEdited: false }
          : origin?.importFileName ? { importFileName: origin.importFileName, importEdited: origin.importEdited === true || origin.content !== content } : {}),
        revisionInstruction: instruction,
        status: 'active',
        provenance: input?.provenance && typeof input.provenance === 'object' ? structuredClone(input.provenance) : null,
        characterIds: [],
        createdAt: now
      };
      if (Array.isArray(input?.characters)) {
        const activeIds = new Set((project.castAssignments || []).filter(item => item.active !== false).map(item => item.id));
        for (const character of input.characters.slice(0, 24)) {
          const existingId = activeIds.has(String(character?.existingCharacterId || '')) ? String(character.existingCharacterId) : null;
          let assignment = existingId ? project.castAssignments.find(item => item.id === existingId) : null;
          const id = assignment?.id || createPrefixedId('cinecast');
          const dossier = {
            id,
            sourceType: assignment?.sourceType || 'dossier',
            generatedSheet: assignment?.generatedSheet || null,
            characterProfileId: assignment?.characterProfileId || null,
            characterProfileVersionId: assignment?.characterProfileVersionId || null,
            portraitUrl: assignment?.portraitUrl || null,
            displayName: String(character?.displayName || '').trim().slice(0, 120),
            storyRole: String(character?.storyRole || '').trim().slice(0, 240) || 'Supporting',
            storyRoleSlotId: assignment?.storyRoleSlotId || createPrefixedId('cinerole'),
            storyImportance: character?.storyImportance === 'protagonist' ? 'protagonist' : 'supporting',
            objective: String(character?.objective || '').trim().slice(0, 1000),
            motivation: String(character?.motivation || '').trim().slice(0, 1000),
            pressure: String(character?.pressure || '').trim().slice(0, 1000),
            personalityTraits: (Array.isArray(character?.personalityTraits) ? character.personalityTraits : []).slice(0, 6).map(value => String(value).trim().slice(0, 120)).filter(Boolean),
            emotionalBaseline: String(character?.emotionalBaseline || '').trim().slice(0, 500),
            dialogueStyle: String(character?.dialogueStyle || '').trim().slice(0, 500),
            performanceDirection: String(character?.performanceDirection || '').trim().slice(0, 1000),
            identityReady: assignment?.identityReady || false,
            identityReadinessSnapshot: assignment?.identityReadinessSnapshot || null,
            reuseAuthorization: assignment?.reuseAuthorization || null,
            apparentAgeRange: assignment?.apparentAgeRange || null,
            looks: assignment?.looks || [],
            active: true,
            updatedAt: now
          };
          if (!dossier.displayName) continue;
          if (assignment) Object.assign(assignment, dossier);
          else project.castAssignments.push(dossier);
          activeIds.add(id);
          revision.characterIds.push(id);
        }
      }
      project.fullStoryVersions.push(revision);
      project.activeFullStoryVersionId = revision.id;
      if (batch) {
        for (const previous of project.fullStoryVersions) if (previous.status === 'confirmed') previous.status = 'superseded';
        revision.status = 'confirmed';
        revision.syncedEpisodeDigests = batch.digests;
        project.syncedEpisodeDigests = batch.digests;
        project.confirmedFullStoryVersionId = revision.id;
      }
      rotateFullStoryHistory(project);
      project.activeStage = 'cast';
      project.version += 1;
      return project;
    });
  }

  confirmFullStoryRevision(projectId, input, actorContext) {
    return this.seriesService.mutateProjectSetup(projectId, actorContext, project => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const revision = project.fullStoryVersions.find(item => item.id === input?.revisionId);
      if (!revision || revision.id !== project.activeFullStoryVersionId) {
        throw new CinematicError('cinematic_full_story_revision_stale', 'Confirm the current Full Story revision.', 409);
      }
      for (const item of project.fullStoryVersions) {
        if (item.status === 'confirmed') item.status = 'superseded';
      }
      revision.status = 'confirmed';
      project.confirmedFullStoryVersionId = revision.id;
      project.activeStage = 'cast';
      project.version += 1;
      return project;
    });
  }

  async generateFullStoryChapters(projectId, input, actorContext) {
    return this.proposeChapters(projectId, { ...input, scope: 'all' }, actorContext);
  }

  async chapterPlanningContext(projectId, input, actorContext) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Project not found.', 404);
    assertExpectedVersion(project, input?.expectedVersion);
    assertEditable(project);
    if (project.chapterOrigin?.projectId && project.chapterOrigin.projectId !== project.id) {
      throw new CinematicError('cinematic_chapter_outline_root_required', 'Open Full Story to plan Chapters.', 409);
    }
    const story = project.fullStoryVersions.find(item => item.id === project.confirmedFullStoryVersionId);
    if (!story || project.activeFullStoryVersionId !== story.id) {
      throw new CinematicError('cinematic_full_story_confirmation_required', 'Confirm the current Full Story before planning Chapters.', 409);
    }
    if (pendingChapterProposal(project)) throw new CinematicError('cinematic_chapter_proposal_pending', 'Review or discard the pending Chapter proposal first.', 409);
    return { project, context: { fullStory: story.content, settings: chapterOutlineSettings(project.setup,project.writingSettings?.direction), writingSettings: withStorySkillOverride(project.writingSettings,input?.skillIdsOverride),
      targetDurationSeconds: project.writingSettings?.direction?.targetSeconds ?? project.setup.durationSeconds,
      reviewedOutline: project.chapterOutline?.chapters || [],
      characters: (project.castAssignments || []).filter(item => item.active !== false).slice(0, 24)
        .map(item => ({ name: item.displayName, role: item.storyRole })) } };
  }

  async estimateChapterPlanning(projectId, input, actorContext) {
    const { project, context } = await this.chapterPlanningContext(projectId, input, actorContext);
    return { ...(await this.fullStoryService.estimateChapterPlanning(context)), projectVersion: project.version };
  }

  async proposeChapterOutline(projectId, input, actorContext, { beforeDispatch } = {}) {
    const { project, context } = await this.chapterPlanningContext(projectId, input, actorContext);
    await beforeDispatch?.();
    const proposed = await this.fullStoryService.proposeChapterOutline(context);
    const chapters = normalizeChapterOutlineRows(proposed.chapters, project.setup);
    return this.repository.mutateForActor(projectId, actorContext, current => {
      assertExpectedVersion(current, project.version);
      assertEditable(current);
      current.chapterOutlineHistory = [...(current.chapterOutlineHistory || []), ...(current.chapterOutline ? [current.chapterOutline] : [])]
        .slice(-cinematicWorkflowPolicy.authoring.storyRevisionHistoryLimit);
      current.chapterOutline = { id: createPrefixedId('cineoutline'), sourceRevisionId: project.confirmedFullStoryVersionId,
        sourceKey: chapterOutlineSourceKey(project), settings: chapterOutlineSettings(project.setup,project.writingSettings?.direction), status: 'proposed',
        limits: { maximumChapters: Math.min(cinematicWorkflowPolicy.authoring.generatedChapterMaximum, cinematicWorkflowPolicy.projectCreation.maximumChapterCount),
          synopsisMaximumCharacters: cinematicWorkflowPolicy.authoring.chapterOutlineSynopsisMaximumCharacters },
        limits: { maximumChapters: Math.min(cinematicWorkflowPolicy.authoring.generatedChapterMaximum, cinematicWorkflowPolicy.projectCreation.maximumChapterCount),
          synopsisMaximumCharacters: cinematicWorkflowPolicy.authoring.chapterOutlineSynopsisMaximumCharacters },
        chapters, rationale: proposed.rationale, warnings: proposed.warnings, provenance: proposed.provenance,
        createdAt: new Date().toISOString() };
      current.version += 1;
      return current;
    });
  }

  async approveChapterOutline(projectId, input, actorContext) {
    const { project } = await this.chapterPlanningContext(projectId, input, actorContext);
    if (input.action && !['approve', 'discard'].includes(input.action)) throw new CinematicError('cinematic_chapter_outline_invalid', 'Invalid Chapter plan action.', 400);
    if (!project.chapterOutline || project.chapterOutline.id !== input.outlineId) throw new CinematicError('cinematic_chapter_outline_stale', 'Reload the current Chapter plan.', 409);
    if (input.action !== 'discard') assertCurrentChapterOutline(project);
    const rows = input.action === 'discard' ? null : normalizeChapterOutlineRows(input.chapters, project.setup);
    return this.repository.mutateForActor(projectId, actorContext, current => {
      assertExpectedVersion(current, project.version);
      current.chapterOutlineHistory = [...(current.chapterOutlineHistory || []), current.chapterOutline]
        .slice(-cinematicWorkflowPolicy.authoring.storyRevisionHistoryLimit);
      if (!rows) current.chapterOutline = null;
      else {
        current.chapterOutline = { ...current.chapterOutline, chapters: rows, status: 'approved', approvedAt: new Date().toISOString() };
        current.setup.chapterCount = rows.length;
        current.setup.chaptersPerSeason = Array.from({ length: current.setup.seasonEnabled ? current.setup.seasonCount : 1 },
          (_, index) => rows.filter(item => item.seasonNumber === index + 1).length);
      }
      current.version += 1;
      return current;
    });
  }

  async proposeChapters(projectId, input, actorContext, { beforeDispatch, onProgress } = {}) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    assertExpectedVersion(project, input?.expectedVersion);
    const continuityOnly = input?.scope === 'selected' && input.intent === 'continuity' && !String(input.instruction || '').trim();
    if (input?.scope === 'selected' && !continuityOnly && (typeof input.instruction !== 'string' || !input.instruction.trim() || input.instruction.length > 2000)) {
      throw new CinematicError('cinematic_chapter_instruction_required', 'Describe the requested Chapter revision in at most 2000 characters.', 400);
    }
    const workspace = await this.seriesService.getWorkspace(projectId, actorContext);
    const sourceProjectId = workspace.productionProject.storyProjectId || project.chapterOrigin?.projectId || project.id;
    const source = sourceProjectId === project.id
      ? project
      : await this.repository.findForActor(sourceProjectId, actorContext);
    if (!source) throw new CinematicError('cinematic_project_not_found', 'Full Story Project not found.', 404);
    const confirmed = source.fullStoryVersions.find(item => item.id === source.confirmedFullStoryVersionId);
    if (!confirmed && !(continuityOnly && project.chapterStory?.trim())) throw new CinematicError('cinematic_full_story_confirmation_required', 'Confirm Full Story before generating Chapters.', 409);
    if (pendingChapterProposal(source)) {
      throw new CinematicError(
        'cinematic_chapter_proposal_pending',
        'Review or discard the pending Chapter proposal before generating another one.',
        409
      );
    }
    const continuityItems = workspace.chapters.map(item => ({ ...item, id: item.projectId, story: item.storyBrief }));
    const continuity = buildAuthoringContinuity(continuityItems, project.id);
    const scope = input?.scope === 'selected' ? 'selected' : 'all';
    const characterContext = (source.castAssignments || []).filter(item => item.active !== false).slice(0, 24).map(item => ({
      id: item.id,
      name: item.displayName || '',
      role: item.storyRole || '',
      dossier: [item.objective, item.motivation, item.pressure, ...(item.personalityTraits || [])].filter(Boolean).join('; ')
    }));
    const chapterPlan = scope === 'selected'
      ? [{ seasonNumber: workspace.series?.seasons.find(item => item.id === project.seriesMembership?.seasonId)?.number || 1, chapterNumber: project.seriesMembership?.chapterNumber ?? 1 }]
      : approvedChapterOutline(source) || plannedChapterSequence(source.setup);
    await beforeDispatch?.();
    const proposal = await this.fullStoryService.proposeChapters({
      writingSettings: withStorySkillOverride(source.writingSettings,input?.skillIdsOverride),
      fullStory: confirmed?.content || '',
      format: source.setup?.format,
      targetDurationSeconds: chapterTargetSeconds(source.writingSettings?.direction,source.setup?.chapterCount,source.setup?.durationSeconds),
      maxChapters: scope === 'selected' ? 1 : chapterPlan.length,
      sequentialChapters: scope === 'all' && input?.sequentialChapters === true,
      onProgress,
      chapterPlan,
      scope,
      instruction: continuityOnly ? 'Review this Chapter against the confirmed Full Story, the preceding ending and the following opening when supplied. Preserve established events, character knowledge and approved production. Revise the selected Chapter only. Return it unchanged if both joins already work.' : input?.instruction,
      continuity: { ...continuity, confirmedCanonAvailable:Boolean(confirmed), priorEpisodeSummary: source.setup?.priorEpisodeSummary || null },
      currentChapter: scope === 'selected' ? {
        projectId: project.id,
        title: String(input?.draftTitle ?? project.chapterTitle ?? ''),
        story: String(input?.draftStory ?? project.chapterStory ?? '')
      } : null,
      existingChapters: workspace.chapters.map(item => ({
        projectId: item.projectId,
        order: item.order,
        title: item.title,
        story: item.storyBrief
      })),
      characters: characterContext
    });
    const proposalInput = {
      continuitySourceKey: continuity.sourceKey,
      expectedTargetVersion: project.version,
      expectedSourceVersion: source.version,
      confirmedRevisionId: confirmed?.id || null,
      scope,
      instruction: input?.instruction,
      proposal: {
        ...proposal,
        chapters: proposal.chapters.map((chapter, index) => ({ ...chapter, ...chapterPlan[index] }))
      }
    };
    if (scope === 'all' && !workspace.productionProject.chapterWorkStarted) {
      return this.seriesService.commitInitialChapterProposal(projectId, proposalInput, actorContext);
    }
    return this.seriesService.saveChapterProposal(projectId, proposalInput, actorContext);
  }

  async proposeScenes(projectId, input, actorContext, { beforeDispatch, onProgress } = {}) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    assertExpectedVersion(project, input?.expectedVersion);
    assertEditable(project);
    ensureSceneAuthoring(project);
    const revision = (project.chapterVersions || []).find(item => item.id === project.activeChapterVersionId);
    if (!revision || !String(revision.story || project.chapterStory || '').trim()) {
      throw new CinematicError('cinematic_chapter_revision_required', 'Save Chapter prose before generating Scenes.', 409);
    }
    const allowedCharacterIds = new Set(project.chapterCharacterIds || []);
    const characters = (project.castAssignments || []).filter(item => (
      item.active !== false && (!allowedCharacterIds.size || allowedCharacterIds.has(item.id))
    )).slice(0, 24).map(item => ({
      id: item.id,
      name: item.displayName || '',
      role: item.storyRole || '',
      dossier: [item.objective, item.motivation, item.pressure, ...(item.personalityTraits || [])].filter(Boolean).join('; ')
    }));
    const workspace = await this.seriesService.getWorkspace(projectId, actorContext);
    const continuity = await this.episodeWritingContext(project, actorContext, workspace);
    const writingSettings = withStorySkillOverride(await this.projectWritingSettings(project, actorContext, workspace),input?.skillIdsOverride);
    await beforeDispatch?.();
    const generated = await this.fullStoryService.proposeScenes({
      beforeNextSection: beforeDispatch,
      onProgress,
      writingSettings,
      continuity,
      projectTitle: project.title,
      chapterTitle: revision.title || project.chapterTitle,
      chapterStory: revision.story || project.chapterStory,
      targetDurationSeconds: chapterTargetSeconds(writingSettings?.direction,workspace.chapters.length,Math.max(5, Math.round(project.durationTargetMs / 1000))),
      storySettings: normalizeStoryIntent({...project.setup,...directionSetup(writingSettings?.direction)}),
      characters,
      currentScenes: project.scenes,
      maximumScenes: cinematicWorkflowPolicy.authoring.generatedSceneMaximum
    });
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, (current, _root, _projects, chapters) => {
      assertExpectedVersion(current, input?.expectedVersion);
      assertEditable(current);
      ensureSceneAuthoring(current);
      if (continuitySourceKey(chapters) !== continuity.sourceKey || (_root.confirmedFullStoryVersionId || null) !== (continuity.canon?.revisionId || null)) throw new CinematicError('cinematic_scene_proposal_stale', 'Chapter continuity changed. Generate a new proposal.', 409);
      if (current.activeChapterVersionId !== revision.id) {
        throw new CinematicError('cinematic_chapter_revision_stale', 'The Chapter changed while Scenes were being prepared.', 409);
      }
      const proposal = createSceneProposal({
        providerProposalId: generated.proposalId,
        sourceChapterRevisionId: revision.id,
        baseProjectVersion: current.version,
        scenes: generated.scenes,
        paragraphCount:(revision.story || current.chapterStory).split(/\r?\n/).filter(line=>line.trim()).length,
        warnings: generated.warnings,
        provenance: generated.provenance,
        allowedCharacterIds: characters.map(item => item.id),
        maximumScenes: cinematicWorkflowPolicy.authoring.generatedSceneMaximum
      });
      proposal.continuitySourceKey = continuity.sourceKey;
      proposal.sourceCanonRevisionId = continuity.canon?.revisionId || null;
      proposal.sceneOrderSourceKey = continuitySourceKey(current.scenes.slice().sort((a, b) => a.orderKey - b.orderKey));
      current.sceneProposals.push(proposal);
      current.sceneProposals = current.sceneProposals.slice(-cinematicWorkflowPolicy.authoring.sceneProposalHistoryLimit);
      current.version += 1;
      return { project: current, proposal };
    });
  }

  async reorderChapters(projectId, input, actor) {
    const result = await this.seriesService.reorderChapters(projectId, input, actor);
    return { ...result, project: await this.getProject(projectId, actor) };
  }

  reorderScenes(projectId, input, actor) {
    return this.repository.mutateForActor(projectId, actor, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      assertSiblingOrder(input.sceneIds, project.scenes);
      const ordered = project.scenes.slice().sort((a, b) => a.orderKey - b.orderKey);
      if (ordered.every((item, index) => item.id === input.sceneIds[index])) return { project, scene: null };
      const byId = new Map(project.scenes.map(scene => [scene.id, scene]));
      project.scenes = input.sceneIds.map((id, index) => ({ ...byId.get(id), orderKey: index + 1, version: (byId.get(id).version || 1) + 1 }));
      project.version += 1;
      return { project, scene: null };
    });
  }

  applySceneProposal(projectId, proposalId, input, actorContext) {
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, (project, _root, _projects, chapters) => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const pending = project.sceneProposals?.find(item => item.id === proposalId && item.status === 'pending_review');
      if (pending && ((pending.continuitySourceKey && pending.continuitySourceKey !== continuitySourceKey(chapters))
        || ('sourceCanonRevisionId' in pending && pending.sourceCanonRevisionId !== (_root.confirmedFullStoryVersionId || null))
        || (pending.sceneOrderSourceKey && pending.sceneOrderSourceKey !== continuitySourceKey(project.scenes.slice().sort((a, b) => a.orderKey - b.orderKey))))) {
        throw new CinematicError('cinematic_scene_proposal_stale', 'Chapter context or Scene order changed. Generate a new proposal.', 409);
      }
      const proposal = applySceneAuthoringProposal(project, proposalId, undefined, input.sourceRanges);
      project.version += 1;
      return { project, proposal };
    });
  }

  discardSceneProposal(projectId, proposalId, input, actorContext) {
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const proposal = discardSceneAuthoringProposal(project, proposalId);
      project.version += 1;
      return { project, proposal };
    });
  }

  createManualScene(projectId, input, actorContext) {
    const idempotencyKey = normalizeIdempotencyKey(input?.idempotencyKey);
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      ensureSceneAuthoring(project);
      const receipt = (project.commandReceipts || []).find(item => (
        item.operation === 'create_manual_scene_outline' && item.idempotencyKey === idempotencyKey
      ));
      if (receipt) return { project, scene: project.scenes.find(item => item.id === receipt.sceneId) || null };
      const scene = createManualSceneOutline(project);
      project.commandReceipts ||= [];
      project.commandReceipts.push({ operation: 'create_manual_scene_outline', idempotencyKey, sceneId: scene.id });
      project.version += 1;
      return { project, scene };
    });
  }

  updateSceneOutline(projectId, sceneId, input, actorContext) {
    if (Object.hasOwn(input, 'storyOutfitIds')) {
      return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, (project, root) => {
        assertExpectedVersion(project, input.expectedVersion);
        assertEditable(project);
        const scene = project.scenes.find(item => item.id === sceneId);
        if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
        assertExpectedVersion(scene, input.expectedSceneVersion);
        updateStoryOutfitSelection(project, scene, input.storyOutfitIds);
        return {project:{...project,writingSettings:root.writingSettings}, scene};
      });
    }
    if (Object.hasOwn(input, 'completedExternally')) {
      return this.repository.mutateForActor(projectId, actorContext, project => {
        assertExpectedVersion(project, input.expectedVersion);
        assertEditable(project);
        const scene = project.scenes.find(item => item.id === sceneId);
        if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
        if (typeof input.completedExternally !== 'boolean') throw new CinematicError('cinematic_scene_completion_invalid', 'Choose a scene completion status.');
        if ((scene.completedExternally === true) !== input.completedExternally) {
          scene.completedExternally = input.completedExternally;
          project.version += 1;
        }
      }).then(() => this.getProject(projectId, actorContext))
        .then(project => ({project, scene: project.scenes.find(item => item.id === sceneId)}));
    }
    if (Object.hasOwn(input, 'shotCompletion')) {
      return this.repository.mutateForActor(projectId, actorContext, project => {
        assertExpectedVersion(project, input.expectedVersion);
        assertEditable(project);
        const {shotId, completed} = input.shotCompletion ?? {};
        if (typeof shotId !== 'string' || !shotId || typeof completed !== 'boolean') {
          throw new CinematicError('cinematic_shot_completion_invalid', 'Choose a Shot and a completion status.');
        }
        const scene = project.scenes.find(item => item.id === sceneId);
        if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
        const shot = scene.shots.find(item => item.id === shotId);
        if (!shot) throw new CinematicError('cinematic_shot_not_found', 'Shot not found in this Scene.', 404);
        if ((shot.completed === true) !== completed) {
          shot.completed = completed;
          project.version += 1;
        }
      }).then(() => this.getProject(projectId, actorContext))
        .then(project => ({project, scene: project.scenes.find(item => item.id === sceneId)}));
    }
    if (Object.hasOwn(input,'removeMergedPrompt')) return this.removeMergedStoryPrompt(projectId,sceneId,input,actorContext);
    if (Object.hasOwn(input,'mergedPrompt')) return this.saveMergedStoryPrompt(projectId,sceneId,input,actorContext);
    if (Object.hasOwn(input, 'shotArrangement')) {
      return this.reorderSceneShots(projectId, sceneId, {
        ...input.shotArrangement, expectedVersion: input.expectedVersion
      }, actorContext).then(project => ({project, scene: project.scenes.find(item => item.id === sceneId)}));
    }
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const scene = updateSceneAuthoringOutline(project, sceneId, input);
      project.version += 1;
      return { project, scene };
    });
  }

  async saveMergedStoryPrompt(projectId, sceneId, input, actor) {
    const {shotIds,template} = input.mergedPrompt || {};
    const submitted = validatedShotPrompt(input.mergedPrompt);
    const edited = validatedShotPrompt({...submitted, text:normalizeMergedStoryReferences(submitted.text)});
    await this.seriesService.mutateWithCharacterProjection(projectId,actor,(project,root) => {
      assertExpectedVersion(project,input.expectedVersion);
      assertEditable(project);
      const scene = project.scenes.find(item => item.id === sceneId);
      if (!scene) throw new CinematicError('cinematic_scene_not_found','Scene not found.',404);
      const source = {...project,writingSettings:root.writingSettings,videoDirection:String(root.setup?.videoDirection || '')};
      savedMergeSources(scene,shotIds,template);
      const packet = compileMergedStoryPrompt(source,scene,shotIds,template);
      assertCharacterReferences(packet);
      if (!packet.ready || edited.sourceFingerprint !== packet.sourceFingerprint) {
        throw new CinematicError('cinematic_video_prompt_source_changed','The shots changed. Review a new merged prompt.',409);
      }
      const saved = scene.mergedPrompts ||= [];
      const selected = new Set(shotIds);
      const index = saved.findIndex(item => item.template === template && item.shots.length === selected.size &&
        item.shots.every(shot => selected.has(shot.id)));
      if (!edited.provenance && saved[index]?.provenance) edited.provenance = saved[index].provenance;
      if (index >= 0 && saved[index].sourceFingerprint === edited.sourceFingerprint && saved[index].text === edited.text
        && JSON.stringify(saved[index].provenance) === JSON.stringify(edited.provenance)) return;
      const previousText = saved[index]?.text;
      if ((previousText ?? null) !== input.mergedPrompt.expectedSavedText &&
          (previousText == null || normalizeMergedStoryReferences(previousText) !== input.mergedPrompt.expectedSavedText)) {
        throw new CinematicError('cinematic_merged_prompt_changed','The saved prompt changed. Reopen the latest version before saving.',409);
      }
      const entry = {template,shots:packet.shots,references:packet.references,...edited};
      if (index < 0) saved.push(entry);
      else saved[index] = entry;
      project.version += 1;
    });
    const project = await this.getProject(projectId,actor);
    return {project,scene:project.scenes.find(scene => scene.id === sceneId)};
  }

  async removeMergedStoryPrompt(projectId, sceneId, input, actor) {
    const {shotIds, template} = input.removeMergedPrompt ?? {};
    if (!['flow', 'seedance'].includes(template) || !Array.isArray(shotIds) || shotIds.length < 2 ||
        shotIds.some(id => typeof id !== 'string' || !id) || new Set(shotIds).size !== shotIds.length) {
      throw new CinematicError('cinematic_merged_prompt_invalid', 'Select a saved merged prompt.', 400);
    }
    const selected = new Set(shotIds);
    await this.repository.mutateForActor(projectId, actor, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const scene = project.scenes.find(item => item.id === sceneId);
      if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
      const index = scene.mergedPrompts?.findIndex(item => item.template === template &&
        item.shots.length === selected.size && item.shots.every(shot => selected.has(shot.id))) ?? -1;
      if (index < 0) throw new CinematicError('cinematic_merged_prompt_changed', 'The saved prompt is no longer available.', 409);
      scene.mergedPrompts.splice(index, 1);
      project.version += 1;
    });
    const project = await this.getProject(projectId, actor);
    return {project, scene:project.scenes.find(scene => scene.id === sceneId)};
  }

  async writeStoryPrompt(input,project,scene,shots,source,cues,findings,beforeDispatch,actorContext,selectedShotPrompts,references = []) {
    const context = scenePromptContext(scene,shots,input.language);
    const maximumCharacters = input.template === 'still' ? cinematicWorkflowPolicy.authoring.firstFramePromptMaximumCharacters : undefined;
    const still = input.template === 'still';
    const episode = still ? {
      location:scene.location, time:scene.time, scene:context.scene,
      continuity:context.sequence.filter((shot,index,sequence) =>
        shot.selected || sequence[index+1]?.selected || sequence[index-1]?.selected)
    } : {...await this.episodeWritingContext(project,actorContext),currentChapter:project.chapterStory || null};
    const narrative = { ...episode,
      ...(selectedShotPrompts && {selectedShotPrompts}),
      artBrief: {scene:scene.artDirection, shots:shots.map(({id},index) => ({
        shotNumber:index+1, direction:scene.shots.find(shot => shot.id === id)?.artDirection
      }))} };
    const writingSettings = withStorySkillOverride(project.writingSettings,input?.skillIdsOverride);
    if (shots.length > 1 && input.template === 'seedance') {
      const clock = mergedSequenceClock(shots);
      context.sequenceFormat = 'director-brief';
      context.selectedTiming = context.selectedTiming.map(({position,startMs,endMs},index) =>
        ({position,shotNumber:index+1,startSeconds:clock.seconds(startMs),endSeconds:clock.seconds(endMs)}));
    }
    if (input.revisionInstruction !== undefined) {
      if (!selectedShotPrompts || typeof input.revisionInstruction !== 'string' || !input.revisionInstruction.trim()
        || input.revisionInstruction.length > 2000 || !input.refineDraft
        || !isValidRevisionTiming(input.revisionInstruction,shots.at(-1).endMs / 1000)) {
        throw new CinematicError('cinematic_prompt_revision_input','Provide a revision instruction within this clip and its current draft.',400);
      }
      context.revisionInstruction = input.revisionInstruction.trim();
    }
    const sceneImages = [];
    const opening = references.find(ref => ref.role === 'opening');
    if (opening && input.template !== 'still') {
      const source = scene.shots.find(shot => shot.id === shots[0]?.id)?.approvedStoryboardSource;
      try {
        if (source?.assetId !== opening.assetId) throw new Error('Opening frame changed');
        sceneImages.push(await this.storyboardAssetService.sceneImageForShotPlanning(source,actorContext));
      } catch (error) {
        if (error.code === 'actor_required') throw error;
        throw new CinematicError('cinematic_storyboard_source_unavailable','The approved opening frame could not be read. Check the selected image and retry.',409);
      }
      narrative.openingFrameImage = {referenceNumber:opening.number,inputImageNumber:1,shotNumber:1,reviewLanguage:context.reviewLanguage};
    }
    if (input.refineDraft !== undefined) {
      const limit = cinematicWorkflowPolicy.authoring.videoPromptMaximumCharacters;
      if (typeof input.refineDraft !== 'string' || !input.refineDraft.trim() || input.refineDraft.length > 2 * limit) {
        throw new CinematicError('cinematic_prompt_refinement_input','Supply a first draft within the review size limit.',400);
      }
      await beforeDispatch?.();
      return this.fullStoryService.refineStoryPrompt(input.refineDraft,source,writingSettings,{
        ...(still ? {reviewLanguage:context.reviewLanguage} : context),narrative,template:input.template,maximumCharacters, scope:shots.length > 1 ? 'sequence' : 'shot'
      },sceneImages);
    }
    const locations = sceneEnvironmentSources(scene);
    const locationRefs = references.filter(ref => ref.role === 'location');
    const budget = cinematicWorkflowPolicy.authoring.firstFrameAnalysis;
    const imageBytes = still && locationRefs.length ? Math.min(budget.maximumImageBytes,
      3 * Math.floor(budget.maximumBase64Bytes / (4 * locationRefs.length))) : undefined;
    for (const ref of locationRefs) {
      const location = locations.find(item => item.assetId === ref.assetId);
      const image = await this.storyboardAssetService.sceneImageForShotPlanning(location, actorContext,imageBytes);
      const shotNumbers = shots.flatMap(({id}, index) =>
        shotEnvironmentSource(scene, scene.shots.find(shot => shot.id === id))?.assetId === ref.assetId ? [index + 1] : []);
      (narrative.sceneLooksheetImages ??= []).push({referenceNumber:ref.number, shotNumbers,
        ...(narrative.openingFrameImage && {inputImageNumber:sceneImages.length+1})});
      sceneImages.push(image);
    }
    await beforeDispatch?.();
    return this.fullStoryService.translateStoryPrompt(source,cues,writingSettings,findings,
      input.template === 'seedance' ? context : undefined,narrative,shots.length > 1 ? 'sequence' : 'shot',sceneImages,maximumCharacters);
  }

  async proposeShots(projectId, sceneId, input, actorContext, { beforeDispatch } = {}) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.getProject(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    assertExpectedVersion(project, input?.expectedVersion);
    assertEditable(project);
    ensureShotAuthoring(project);
    if (input.purpose === 'shot_art_direction') {
      const scene = project.scenes.find(item => item.id === sceneId);
      const shot = scene?.shots.find(item => item.id === input.targetShotId);
      if (!shot) throw new CinematicError('cinematic_shot_not_found','Shot not found in this Scene.',404);
      if (input.draft !== undefined && (typeof input.draft !== 'string' || input.draft.length > 1500)) {
        throw new CinematicError('cinematic_art_direction_invalid','Use up to 1500 characters for shot art direction.',400);
      }
      const setting = shotEnvironmentSource(scene, shot);
      const sceneImage = setting ? await this.storyboardAssetService.sceneImageForShotPlanning(setting, actorContext) : undefined;
      await beforeDispatch?.();
      return this.fullStoryService.proposeShotArt({scene,shot:{...shot,artDirection:input.draft ?? shot.artDirection},sceneImage,writingSettings:withStorySkillOverride(project.writingSettings,input.skillIdsOverride),
        language:input.language === 'th' ? 'Thai' : 'English'});
    }
    if (input.purpose === 'merge_shot_prompt') {
      const scene = project.scenes.find(item => item.id === sceneId);
      if (!scene) throw new CinematicError('cinematic_scene_not_found','Scene not found.',404);
      const selectedShotPrompts = savedMergeSources(scene,input.shotIds,input.template);
      const packet = compileMergedStoryPrompt(project,scene,input.shotIds,input.template);
      assertCharacterReferences(packet);
      if (!packet.ready) throw new CinematicError('cinematic_opening_frame_required','Choose an opening frame for the first selected shot.',400);
      const writingPacket = input.skillIdsOverride !== undefined && input.template !== 'seedance'
        ? compileMergedStoryPrompt({...project, writingSettings:withStorySkillOverride(project.writingSettings,input.skillIdsOverride)},scene,input.shotIds,input.template)
        : packet;
      const {text,provenance,reviewNotes} = await this.writeStoryPrompt(input,project,scene,packet.shots,
        writingPacket.text,packet.cues,packet.findings,beforeDispatch,actorContext,selectedShotPrompts,packet.references);
      return {template:packet.template,shots:packet.shots,references:packet.references,sourceFingerprint:packet.sourceFingerprint,
        maximumPromptCharacters:cinematicWorkflowPolicy.authoring.videoPromptMaximumCharacters,
        text:normalizeMergedStoryReferences(text),provenance,reviewNotes};
    }
    if (input.purpose === 'translate_shot_prompt') {
      if (input.template !== 'legacy' && !storyPromptKind(input.template)) {
        throw new CinematicError('cinematic_story_template_invalid','Select a shot prompt template.',400);
      }
      const prepared = await this.prepareShotWriter(projectId, sceneId, input.targetShotId, actorContext,
        {storyPrompt:true,template:input.template === 'legacy' ? undefined : input.template,skillIdsOverride:input.skillIdsOverride});
      if (prepared.storyPacket) assertCharacterReferences(prepared.storyPacket);
      if (prepared.storyPacket && !prepared.storyPacket.ready) {
        throw new CinematicError('cinematic_opening_frame_required','Choose an opening frame first.',400);
      }
      const {text,provenance,reviewNotes} = await this.writeStoryPrompt(input,project,project.scenes.find(item=>item.id===sceneId),
        [{id:input.targetShotId}],prepared.storyPacket?.text ?? prepared.storyPrompt,prepared.dialogue.cues,prepared.dialogue.findings,beforeDispatch,actorContext,undefined,prepared.storyPacket?.references);
      if (prepared.storyPacket) Object.assign(prepared.storyPacket,{text,reviewNotes});
      else prepared.storyPrompt = text;
      return {...prepared,provenance};
    }
    const scene = project.scenes.find(item => item.id === sceneId);
    if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
    if (scene.sourceChapterRevisionId && scene.sourceChapterRevisionId !== project.activeChapterVersionId) {
      throw new CinematicError('cinematic_scene_source_changed', 'The Chapter changed after this Scene was prepared. Review the Scene before generating Shots.', 409);
    }
    const targetShot = input.targetShotId ? scene.shots.find(item => item.id === input.targetShotId) : null;
    if (input.targetShotId && !targetShot) throw new CinematicError('cinematic_shot_not_found', 'Shot not found.', 404);
    if (targetShot && (typeof input.instruction !== 'string' || !input.instruction.trim() || input.instruction.length > 2000)) {
      throw new CinematicError('cinematic_shot_instruction_required', 'Describe the requested Shot revision in at most 2000 characters.', 400);
    }
    const pending = [...project.shotProposals].reverse().find(item => item.sceneId === sceneId && item.status === 'pending_review');
    const draftOnly = input.purpose === 'draft_single_shot';
    if (draftOnly && (targetShot || typeof input.instruction !== 'string' || input.instruction.length > 2000)) {
      throw new CinematicError('cinematic_shot_instruction_required', 'Use at most 2000 characters for the new Shot direction.', 400);
    }
    if (pending && !draftOnly) throw new CinematicError('cinematic_shot_proposal_pending', 'Review or discard the pending Shot proposal before generating another.', 409);
    const orderedScenes = [...project.scenes].sort((left, right) => Number(left.orderKey) - Number(right.orderKey));
    const sceneIndex = orderedScenes.findIndex(item => item.id === sceneId);
    const characterIds = new Set(scene.castAssignmentIds || []);
    const characters = (project.castAssignments || []).filter(item => (
      item.active !== false && scene.castMode !== 'none' && characterIds.has(item.id)
    )).slice(0, 24).map(item => ({
      id: item.id,
      name: item.displayName || '',
      aliases: item.storyCharacterDetails?.aliases || [],
      role: item.storyRole || '',
      dialogueStyle: item.dialogueStyle || '',
      dossier: [item.objective, item.motivation, item.pressure, item.performanceDirection, ...(item.personalityTraits || [])].filter(Boolean).join('; ')
    }));
    const revision = (project.chapterVersions || []).find(item => item.id === project.activeChapterVersionId);
    const writingSettings = withStorySkillOverride(await this.projectWritingSettings(project, actorContext),input?.skillIdsOverride);
    const sources = scene.environmentReferenceEnabled === false ? [] : sceneEnvironmentSources(scene);
    const images = [];
    for (const source of sources) images.push(await this.storyboardAssetService.sceneImageForShotPlanning(source, actorContext));
    const episode = await this.episodeWritingContext(project, actorContext);
    await beforeDispatch?.();
    const generated = await this.fullStoryService.proposeShots({
      writingSettings,
      sceneImage: images.length > 1 ? images : images[0],
      environmentReferences: sources.map(({assetId, location, description}) => ({assetId, location, description})),
      projectTitle: project.title,
      aspectRatio: writingSettings?.direction?.aspectRatio ?? project.aspectRatio,
      chapterTitle: revision?.title || project.chapterTitle,
      chapterStory: revision?.story || project.chapterStory,
      scene,
      previousScene: orderedScenes[sceneIndex - 1] || null,
      continuity: {
        ...buildAuthoringContinuity(shotContinuityItems(project, targetShot?.id), targetShot?.id || scene.id),
        episode
      },
      nextScene: orderedScenes[sceneIndex + 1] || null,
      characters,
      currentShots: targetShot ? [targetShot] : scene.shots,
      revisionInstruction: draftOnly
        ? 'Draft one new Shot to append to the existing sequence. Use the overall Scene, cast, and existing Shots for continuity. ' + input.instruction
        : targetShot ? input.instruction : '',
      appendSingleShot: draftOnly,
      maximumShots: targetShot || draftOnly ? 1 : cinematicWorkflowPolicy.authoring.generatedShotMaximumPerScene
    });
    if (draftOnly) {
      const proposal = createShotProposal({ sceneId, shots: generated.shots, allowedCharacterIds: characters.map(item => item.id), maximumShots: 1 });
      return { draft: proposal.shots[0] };
    }
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, (current, root, _projects, chapters) => {
      assertExpectedVersion(current, input?.expectedVersion);
      if (episode.sourceKey !== continuitySourceKey(chapters) || (episode.canon?.revisionId || null) !== (root.confirmedFullStoryVersionId || null)) {
        throw new CinematicError('cinematic_shot_proposal_stale', 'Episode context changed. Generate a new Shot proposal.', 409);
      }
      assertEditable(current);
      ensureShotAuthoring(current);
      const currentScene = current.scenes.find(item => item.id === sceneId);
      if (!currentScene || Number(currentScene.version || 1) !== Number(scene.version || 1)
        || current.activeChapterVersionId !== project.activeChapterVersionId) {
        throw new CinematicError('cinematic_scene_version_conflict', 'The Scene changed while Shots were being prepared.', 409);
      }
      const proposal = createShotProposal({
        providerProposalId: generated.proposalId,
        sceneId,
        ...(targetShot ? { targetShotId: targetShot.id, sourceShotVersion: targetShot.version } : {}),
        sourceSceneVersion: currentScene.version,
        sourceChapterRevisionId: currentScene.sourceChapterRevisionId || current.activeChapterVersionId || null,
        baseProjectVersion: current.version,
        shots: generated.shots,
        warnings: generated.warnings,
        provenance: generated.provenance,
        allowedCharacterIds: characters.map(item => item.id),
        maximumShots: cinematicWorkflowPolicy.authoring.generatedShotMaximumPerScene
      });
      proposal.continuitySourceKey = continuitySourceKey(shotContinuityItems(project, targetShot?.id));
      proposal.episodeContinuitySourceKey = episode.sourceKey;
      proposal.sourceCanonRevisionId = episode.canon?.revisionId || null;
      proposal.environmentSourceKey = shotPlanningEnvironmentKey(scene);
      current.shotProposals.push(proposal);
      current.shotProposals = current.shotProposals.slice(-cinematicWorkflowPolicy.authoring.shotProposalHistoryLimit);
      current.version += 1;
      return { project: current, proposal };
    });
  }

  applyShotProposal(projectId, sceneId, proposalId, input, actorContext) {
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, (project, root, _projects, chapters) => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const pending = project.shotProposals?.find(item => item.id === proposalId && item.status === 'pending_review');
      if (pending && ((pending.episodeContinuitySourceKey && pending.episodeContinuitySourceKey !== continuitySourceKey(chapters))
        || ('sourceCanonRevisionId' in pending && pending.sourceCanonRevisionId !== (root.confirmedFullStoryVersionId || null)))) {
        throw new CinematicError('cinematic_shot_proposal_stale', 'Episode context changed. Generate a new Shot proposal.', 409);
      }
      if (pending?.continuitySourceKey && pending.continuitySourceKey !== continuitySourceKey(shotContinuityItems(project, pending.targetShotId))) {
        throw new CinematicError('cinematic_shot_proposal_stale', 'Shot continuity changed. Generate a new proposal.', 409);
      }
      const scene = project.scenes.find(item => item.id === sceneId);
      if (pending?.environmentSourceKey && scene && pending.environmentSourceKey !== shotPlanningEnvironmentKey(scene)) {
        throw new CinematicError('cinematic_shot_proposal_stale', 'The Scene environment changed. Generate a new Shot proposal.', 409);
      }
      const oldShot = project.scenes.find(item => item.id === sceneId)?.shots.find(item =>
        item.id === project.shotProposals?.find(proposal => proposal.id === proposalId)?.targetShotId);
      const previousFingerprint = oldShot ? this.keyframeContractCompiler.compile({ project,
        scene: project.scenes.find(item => item.id === sceneId), shot: oldShot }).sourceFingerprint : null;
      const result = applyShotAuthoringProposal(project, sceneId, proposalId);
      if (result.proposal.targetShotId) {
        const shot = result.scene.shots.find(item => item.id === result.proposal.targetShotId);
        markVideoPacketChanged(project, shot);
        if (shot.approvedStoryboardSource && previousFingerprint !== this.keyframeContractCompiler.compile({ project, scene: result.scene, shot }).sourceFingerprint) {
          shot.storyboardStatus = 'draft';
          markSourceChanged(project, shot, shot.approvedStoryboardSource.sourceFingerprint);
        }
      }
      project.version += 1;
      return { project, ...result };
    });
  }

  discardShotProposal(projectId, sceneId, proposalId, input, actorContext) {
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const proposal = discardShotAuthoringProposal(project, sceneId, proposalId);
      project.version += 1;
      return { project, proposal };
    });
  }

  createManualShot(projectId, sceneId, input, actorContext) {
    const idempotencyKey = normalizeIdempotencyKey(input?.idempotencyKey);
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertEditable(project);
      ensureShotAuthoring(project);
      const receipt = (project.commandReceipts || []).find(item => (
        item.operation === 'create_manual_shot_document' && item.idempotencyKey === idempotencyKey && item.sceneId === sceneId
      ));
      if (receipt) {
        const scene = project.scenes.find(item => item.id === receipt.sceneId) || null;
        return { project, scene, shot: scene?.shots.find(item => item.id === receipt.shotId) || null };
      }
      assertExpectedVersion(project, input?.expectedVersion);
      const result = createManualAuthoringShot(project, sceneId, {
        establishing: input.establishing === true,
        draft: input.draft,
        maximumShots: cinematicWorkflowPolicy.authoring.generatedShotMaximumPerScene
      });
      project.commandReceipts ||= [];
      project.commandReceipts.push({ operation: 'create_manual_shot_document', idempotencyKey, sceneId, shotId: result.shot.id });
      project.version += 1;
      return { project, ...result };
    });
  }

  async storyPromptStatus(projectId, sceneId, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    const scene = project.scenes.find(item => item.id === sceneId);
    if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
    const outdated = [];
    for (const shot of scene.shots) {
      if (!shot.storyPromptVariants) continue;
      const instructions = resolveWritingPreferences(project.writingSettings,"shots",{scene,shot}).skillInstructions;
      const shotDocument = resolveShotDocument(shot, scene, project.castAssignments);
      const prepared = compileCinematicShotDocument({...shot, manualStoryboard:false, shotDocument}, scene, project.castAssignments);
      const templates = Object.entries(shot.storyPromptVariants).filter(([kind, saved]) => {
        if (!saved || !storyPromptKind(kind)) return false;
        const packet = compileStoryPromptPacket(project, scene, shot, prepared, kind, instructions);
        return !packet.ready || saved.sourceFingerprint !== packet.sourceFingerprint;
      }).map(([kind]) => kind);
      if (templates.length) outdated.push({shotId:shot.id, templates});
    }
    return {outdated};
  }

  async prepareShotWriter(projectId, sceneId, shotId, actorContext, { storyPrompt = false, template, skillIdsOverride } = {}) {
    const project = await this.getProject(projectId, actorContext);
    const located = findShot(project, shotId);
    if (!located || located.scene.id !== sceneId) throw new CinematicError('cinematic_shot_not_found', 'Shot not found.', 404);
    const { scene, shot } = located;
    const shotDocument = resolveShotDocument(shot, scene, project.castAssignments);
    const prepared = compileCinematicShotDocument({ ...shot, manualStoryboard: false, shotDocument }, scene, project.castAssignments);
    const sourceFingerprint = shotPromptSourceFingerprint(project, scene, shot);
    if (template && !storyPromptKind(template)) throw new CinematicError('cinematic_story_template_invalid', 'Unknown prompt template.', 400);
    const packet = storyPrompt && template ? compileStoryPromptPacket(project, scene, shot, prepared, template,
      resolveWritingPreferences(project.writingSettings,"shots",{scene,shot}).skillInstructions) : null;
    const writingSkills = resolveWritingPreferences(withStorySkillOverride(project.writingSettings,skillIdsOverride),"shots",{scene,shot}).skillInstructions;
    if (packet && template !== 'seedance' && skillIdsOverride !== undefined) {
      // The saved fingerprint identifies the underlying shot, independent of a one-time choice.
      packet.text = compileStoryPromptPacket(project, scene, shot, prepared, template, writingSkills).text;
    }
    return { shotDocument, sourceFingerprint, generatedPrompt: prepared.creatorPrompt,
      projectVideoDirection: projectVideoDirection(project),
      overrideStale: Boolean(shot.videoPromptOverride && shot.videoPromptOverride.sourceFingerprint !== sourceFingerprint),
      dialogue: prepared.dialogue, timing: prepared.timing,
      maximumPromptCharacters: template === 'still' ? cinematicWorkflowPolicy.authoring.firstFramePromptMaximumCharacters :
        cinematicWorkflowPolicy.authoring.videoPromptMaximumCharacters,
      ...(packet ? {storyPacket: packet} : {}),
      ...(storyPrompt ? { storyPrompt: compileStoryShotPrompt(project, scene, shot, shotDocument, prepared.creatorPrompt,
        writingSkills) } : {}) };
  }

  async exportShotWriter(projectId, sceneId, shotId, input, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    assertExpectedVersion(project, input.expectedVersion);
    const located = findShot(project, shotId);
    if (!located || located.scene.id !== sceneId) throw new CinematicError('cinematic_shot_not_found', 'Shot not found.', 404);
    const { scene, shot } = located;
    const source = shot.approvedStoryboardSource;
    const hasCast = resolveShotCastIds(scene, shot).length > 0;
    const mode = shot.videoReferenceMode || (source ? hasCast ? 'storyboard_and_looks' : 'storyboard_only' : hasCast ? 'looks_only' : 'text_only');
    let availableSource = source;
    if (source && !['looks_only', 'text_only'].includes(mode)) {
      try {
        const resolved = await this.storyboardAssetService.resolveSceneReference(source, actorContext);
        availableSource = resolved ? { ...source, imageUrl: resolved.referenceValue } : null;
      } catch { availableSource = null; }
    }
    const plan = await this.videoReferencePlanService.prepare({ project, scene, shot, source: availableSource, mode, actorContext, portable: true });
    const prepared = compileCinematicShotDocument({ ...shot, manualStoryboard: false,
      shotDocument: resolveShotDocument(shot, scene, project.castAssignments) }, scene, project.castAssignments);
    const references = plan.references.map((reference, index) => ({
      number: index + 1, name: reference.characterName || 'First Frame',
      purpose: reference.purpose || 'storyboard_opening',
      source: reference.referenceSource || 'storyboard',
      imageUrl: reference.referenceImageUrl
    }));
    const mapping = references.map(item => `@Image ${item.number} = ${item.name}. ${['character_look', 'generated_look'].includes(item.purpose)
      ? 'Use only for this character\'s identity and wardrobe. Do not copy sheet panels, labels or background.'
      : 'Use for scene layout, camera and blocking. Previs blank or white faces are placeholders, not final faces.'}`).join('\n');
    const body = shot.videoPromptOverride?.text || prepared.creatorPrompt;
    const issues = plan.issues || [];
    const unsafeNumbering = issues.length > 0 && /(?:@?image|reference\s+image|ภาพ(?:อ้างอิง)?(?:ที่)?)\s*#?\s*[0-9๐-๙]/i.test(`${body}\n${projectVideoDirection(project)}`);
    const prompt = unsafeNumbering ? '' : withProjectVideoDirection([mapping, body,
      references.some(item => ['character_look', 'generated_look'].includes(item.purpose))
        ? 'Complete natural faces from the first frame, matching each assigned Look Sheet. No white masks, identity swaps or facial morphing.' : ''
    ].filter(Boolean).join('\n\n'), projectVideoDirection(project));
    return { prompt, references, issues, copyReady: !unsafeNumbering, warnings: [
      ...(unsafeNumbering ? ['reference_numbers_changed'] : []),
      ...(shot.videoPromptOverride && shot.videoPromptOverride.sourceFingerprint !== shotPromptSourceFingerprint(project, scene, shot) ? ['prompt_changed'] : []),
      ...(source && shot.storyboardStatus === 'draft' ? ['frame_changed'] : [])
    ] };
  }

  async updateShotDocument(projectId, sceneId, shotId, input, actorContext) {
    const frame = input?.continuityFrame;
    const approved = frame?.referenceAssetId ? await this.storyboardAssetService.approveSceneUpload(frame.referenceAssetId,actorContext) : null;
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, (project, storyProject) => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const located = findShot(project, shotId);
      if (!located || located.scene.id !== sceneId) {
        throw new CinematicError('cinematic_shot_not_found', 'Shot not found.', 404);
      }
      const previousDocument = String(located.shot.shotDocument || '');
      if (Object.hasOwn(input, 'continuityFrame')) {
        assertExpectedVersion(located.shot,input.expectedShotVersion);
        const prior = previousStoryShot(project,located.scene,located.shot);
        if (frame !== null && (!approved || !continuityFrameDetail(located.shot) || !prior || prior.shot.id !== frame.sourceShotId)) {
          throw new CinematicError('cinematic_previous_frame_stale','Review the previous shot before attaching the frame.',409);
        }
        located.shot.storyContinuityFrame = approved ? {...approved,sourceShotId:prior.shot.id} : null;
        located.shot.version += 1;
        located.shot.updatedAt = new Date().toISOString();
        project.version += 1;
        return {project:{...project,writingSettings:storyProject.writingSettings}, ...located};
      }
      if (Object.hasOwn(input, 'storyOutfitIds')) {
        assertExpectedVersion(located.shot, input.expectedShotVersion);
        updateStoryOutfitSelection(project, located.shot, input.storyOutfitIds);
        return {project:{...project,writingSettings:storyProject.writingSettings}, ...located};
      }
      if (input.artDirection !== undefined) {
        const {scene,shot} = located;
        assertExpectedVersion(shot,input.expectedShotVersion);
        if (typeof input.artDirection !== 'string' || input.artDirection.trim().length > 1500) {
          throw new CinematicError('cinematic_art_direction_invalid','Use up to 1500 characters for shot art direction.',400);
        }
        const direction = input.artDirection.trim();
        if ((shot.artDirection || '') !== direction) {
          shot.artDirection = direction;
          shot.version += 1;
          shot.updatedAt = new Date().toISOString();
          project.version += 1;
        }
        return {project:{...project,writingSettings:storyProject.writingSettings},scene,shot};
      }
      const previousDurationMs = Number(located.shot.durationMs || 0);
      const previousSource = located.shot.approvedStoryboardSource || null;
      const previousPromptFingerprint = shotPromptSourceFingerprint(project, located.scene, located.shot);
      const previousOverride = JSON.stringify(located.shot.videoPromptOverride || null);
      if (input.videoPromptOverride && input.videoPromptOverride.sourceFingerprint !== previousPromptFingerprint) {
        throw new CinematicError('cinematic_video_prompt_source_changed', 'The Shot source changed. Refresh and review your Video Prompt.', 409);
      }
      if (input.promptOnly === true) {
        const { scene, shot } = located;
        assertExpectedVersion(shot, input.expectedShotVersion);
        if (input.storyTemplate !== undefined) {
          if (!storyPromptKind(input.storyTemplate) || input.videoPromptOverride !== undefined) {
            throw new CinematicError('cinematic_story_template_invalid', 'Invalid prompt destination.', 400);
          }
          const document = resolveShotDocument(shot, scene, project.castAssignments);
          const prepared = compileCinematicShotDocument({...shot, manualStoryboard: false, shotDocument: document}, scene, project.castAssignments);
          const projected = {...project,writingSettings:storyProject.writingSettings};
          const packet = compileStoryPromptPacket(projected, scene, shot, prepared, input.storyTemplate,
            resolveWritingPreferences(projected.writingSettings,"shots",{scene,shot}).skillInstructions);
          assertCharacterReferences(packet);
          if (!packet.ready || input.storyPrompt?.sourceFingerprint !== packet.sourceFingerprint) {
            throw new CinematicError('cinematic_video_prompt_source_changed', 'Refresh and review the shot and its references.', 409);
          }
          const saved = validatedShotPrompt(input.storyPrompt, input.storyTemplate);
          const previous = shot.storyPromptVariants?.[input.storyTemplate];
          if (!saved.provenance && previous?.provenance) saved.provenance = previous.provenance;
          if (previous?.text !== saved.text || previous?.sourceFingerprint !== saved.sourceFingerprint || !previous?.references
            || JSON.stringify(previous?.provenance) !== JSON.stringify(saved.provenance)) {
            const references = packet.references.map(({number, role, name, assetId, description}) =>
              ({number, role, name, assetId, ...(description && {description})}));
            shot.storyPromptVariants = {...shot.storyPromptVariants, [input.storyTemplate]: {...saved, references}};
            shot.version += 1;
            shot.updatedAt = new Date().toISOString();
            project.version += 1;
          }
          return {project:{...project,writingSettings:projected.writingSettings}, scene, shot};
        }
        writeShotPromptOverride(shot, input.videoPromptOverride);
        if (previousOverride !== JSON.stringify(shot.videoPromptOverride)) {
          markVideoPacketChanged(project, shot);
          shot.version += 1;
          shot.updatedAt = new Date().toISOString();
          project.version += 1;
        }
        return { project, scene, shot };
      }
      const previousKeyframeFingerprint = this.keyframeContractCompiler.compile({
        project, scene: located.scene, shot: located.shot
      }).sourceFingerprint;
      const result = updateShotAuthoringDocument(project, sceneId, shotId, input);
      const nextKeyframeFingerprint = this.keyframeContractCompiler.compile({
        project, scene: result.scene, shot: result.shot
      }).sourceFingerprint;
      const mediaAuthorityChanged = previousDocument !== String(result.shot.shotDocument || '')
        || previousDurationMs !== Number(result.shot.durationMs || 0);
      if (previousSource && previousKeyframeFingerprint !== nextKeyframeFingerprint) {
        result.shot.storyboardStatus = 'draft';
        markSourceChanged(project, result.shot, previousSource.sourceFingerprint);
      }
      if (mediaAuthorityChanged || previousPromptFingerprint !== shotPromptSourceFingerprint(project, result.scene, result.shot)
        || previousOverride !== JSON.stringify(result.shot.videoPromptOverride || null)) markVideoPacketChanged(project, result.shot);
      project.status = 'planned';
      project.version += 1;
      return { project, ...result };
    });
  }

  async suggestWardrobe(projectId, assignmentId, actorContext, { beforeDispatch } = {}) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    const assignment = project.castAssignments.find(item => item.id === assignmentId && item.active !== false);
    if (!assignment) throw new CinematicError('cinematic_cast_assignment_not_found', 'Cast Assignment not found.', 404);
    await beforeDispatch?.();
    return this.wardrobeSuggestionService.suggest({
      project: {
        title: project.title,
        durationSeconds: project.durationTargetMs / 1000,
        aspectRatio: project.aspectRatio,
        platform: project.setup?.platform,
        storyBrief: project.setup?.storyBrief,
        creativeDirection: project.setup?.creativeDirection
      },
      assignment,
      scenes: project.scenes
    });
  }

  async generateStoryPlan(projectId, input, actorContext, { onProgress = null, beforeDispatch } = {}) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    ensureProvisionalDossiers(project);
    assertStoryPlanInputReady(project);
    await beforeDispatch?.();
    return this.storyPlanService.generatePlan(project, {
      mode: input?.mode,
      sourceResolution: input?.sourceResolution,
      onProgress,
      allowProviderFallback: !beforeDispatch
    });
  }

  async generateSceneDirection(projectId, sceneId, input, actorContext, { beforeDispatch } = {}) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    assertExpectedVersion(project, input?.expectedVersion);
    ensureProvisionalDossiers(project);
    assertStoryPlanInputReady(project);
    await beforeDispatch?.();
    return this.storyPlanService.generateScene(project, sceneId, {
      direction: input?.direction,
      sceneDraft: input?.sceneDraft,
      requestedFieldPaths: input?.requestedFieldPaths,
      lockedFieldPaths: input?.lockedFieldPaths,
      allowProviderFallback: !beforeDispatch
    });
  }

  updateSetup(projectId, input, actorContext) {
    const patch = normalizeSetup(input, { allowEmptyStory: true });
    return this.seriesService.mutateProjectSetup(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      if (input.videoDirection === undefined) patch.videoDirection = project.setup.videoDirection || '';
      if (project.setup?.format === 'mini-series') {
        const lockedCount = project.setup.requestedEpisodeCount;
        if ((input.startingEpisode !== undefined && input.startingEpisode !== (project.setup.startingEpisode ?? 1))
          || (input.requestedEpisodeCount !== undefined && input.requestedEpisodeCount !== lockedCount)
          || ((lockedCount !== undefined || (project.setup.startingEpisode ?? 1) !== 1) && patch.format !== 'mini-series')) {
          throw new CinematicError('cinematic_episode_target_locked', 'Episode numbering and the requested count are fixed at project creation.', 409);
        }
        if (lockedCount !== undefined && !patch.seasonEnabled) {
          patch.chapterCount = lockedCount;
          patch.chaptersPerSeason = [lockedCount];
        }
      }
      if (input.storyBriefImport === undefined && project.setup.storyBriefImport) {
        patch.storyBriefImport = { ...project.setup.storyBriefImport,
          edited: project.setup.storyBriefImport.edited || project.setup.storyBrief !== patch.storyBrief };
      }
      const storyChanged = project.setup.storyBrief !== patch.storyBrief
        || project.setup.creativeDirection !== patch.creativeDirection
        || JSON.stringify(normalizeStoryIntent(project.setup)) !== JSON.stringify(normalizeStoryIntent(patch));
      project.title = patch.title;
      project.platformTargets = [patch.platform];
      project.aspectRatio = patch.aspectRatio;
      project.durationTargetMs = patch.durationSeconds * 1000;
      if (patch.format === 'mini-series') {
        patch.startingEpisode = project.setup?.startingEpisode ?? 1;
        if (input.requestedEpisodeCount === undefined && project.setup?.requestedEpisodeCount) patch.requestedEpisodeCount = project.setup.requestedEpisodeCount;
        if (input.priorEpisodeSummary === undefined) patch.priorEpisodeSummary = project.setup?.priorEpisodeSummary || '';
      }
      project.setup = patch;
      if (storyChanged) {
        const now = new Date().toISOString();
        project.storySourceVersions.forEach(version => {
          if (version.status === 'applied') version.status = 'superseded';
        });
        const source = {
          id: createPrefixedId('cinesrc'),
          version: project.storySourceVersions.length + 1,
          parentVersionId: project.activeStorySourceVersionId,
          storyBrief: patch.storyBrief,
          creativeDirection: patch.creativeDirection,
          status: 'applied',
          source: 'manual',
          createdAt: now
        };
        project.storySourceVersions.push(source);
        project.activeStorySourceVersionId = source.id;
        project.storyPlanVersions.forEach(version => {
          if (version.status === 'approved') version.status = 'source_changed';
        });
        project.activeStoryPlanVersionId = null;
        if (project.scenes.length) project.status = 'planning';
      }
      project.version += 1;
      return project;
    });
  }

  setActiveStage(projectId, stage, expectedVersion, actorContext) {
    if (!STAGES.includes(stage)) throw new CinematicError('cinematic_stage_invalid', 'Cinematic stage is invalid.');
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, expectedVersion);
      assertEditable(project);
      if (project.setup?.mode !== 'simple' && STAGES.indexOf(stage) >= STAGES.indexOf('storyboard') && !hasCurrentApprovedStoryPlan(project)) {
        throw new CinematicError(
          'cinematic_story_plan_approval_required',
          'Approve the current Story Plan before continuing to Storyboard.',
          409
        );
      }
      project.activeStage = stage;
      project.version += 1;
      return project;
    });
  }

  async upsertCastAssignment(projectId, input, actorContext) {
    const sourceType = input.sourceType || 'character';
    if (!['character', 'generated_sheet', 'dossier'].includes(sourceType)
      || (sourceType === 'character' && input.generationId)
      || (sourceType === 'dossier' && (!provisionalDossiersEnabled() || !String(input.storyRoleSlotId || '').trim()))) {
      throw new CinematicError('cinematic_cast_source_invalid', 'Choose one Cast source.');
    }
    if (sourceType === 'character' && Array.isArray(input.looks) && input.looks.some(look => look?.mode === 'generated_sheet')) {
      throw new CinematicError('cinematic_cast_source_invalid', 'Generated sheets belong to a direct Cast source.');
    }
    let generatedSheet = null;
    if (sourceType === 'generated_sheet') {
      const project = await this.getProject(projectId, actorContext);
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      generatedSheet = await this.generatedCastService.prepare(input, actorContext,
        project.castAssignments.find(item => item.id === input.assignmentId));
    }
    const authorizedCharacter = sourceType !== 'character' ? null : await this.characterAuthorizationService.validateGenerationContext({
      purpose: 'character_usage',
      characterProfileId: input.characterProfileId,
      characterProfileVersionId: input.characterProfileVersionId,
      useCase: 'cinematic',
      sourceType: 'cinematic_project',
      sourceId: projectId
    }, actorContext);
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const normalized = normalizeCast(input, authorizedCharacter, generatedSheet, sourceType);
      let index = project.castAssignments.findIndex(item => item.id === normalized.id);
      if (index < 0 && normalized.storyRoleSlotId) {
        index = project.castAssignments.findIndex(item => item.sourceType === 'dossier'
          && item.storyRoleSlotId === normalized.storyRoleSlotId);
        if (index >= 0) normalized.id = project.castAssignments[index].id;
      }
      if (index < 0) {
        index = project.castAssignments.findIndex(item => (
          item.active !== false && castSourceKey(item) === castSourceKey(normalized)
        ));
        if (index >= 0) normalized.id = project.castAssignments[index].id;
      }
      if (index >= 0) {
        const existing = project.castAssignments[index];
        const identityChanged = castSourceKey(existing) !== castSourceKey(normalized)
          || existing.characterProfileVersionId !== normalized.characterProfileVersionId;
        if (identityChanged && project.castAssignments.some(item => (
          item.id !== existing.id
          && item.active !== false
          && castSourceKey(item) === castSourceKey(normalized)
        ))) {
          throw new CinematicError(
            'cinematic_character_already_cast',
            'This Character is already assigned to the Project Cast.',
            409
          );
        }
        const authorizedPortraitUrl = normalized.portraitUrl;
        preserveOmittedCastFields(normalized, existing, input);
        if (identityChanged) {
          normalized.portraitUrl = authorizedPortraitUrl;
          normalized.looks = generatedSheet ? generatedCastLooks(normalized.id, generatedSheet, normalized.displayName) : [];
          invalidateReplacedCastSources(project, existing);
        }
        project.castAssignments[index] = { ...existing, ...normalized };
      }
      else project.castAssignments.push(normalized);
      if (normalized.storyImportance === 'protagonist') {
        project.castAssignments.forEach(item => {
          if (item.id !== normalized.id && item.storyImportance === 'protagonist') item.storyImportance = 'supporting';
        });
      }
      project.version += 1;
      return project;
    });
  }

  removeCastAssignment(projectId, assignmentId, input, actorContext) {
    const normalizedAssignmentId = String(assignmentId || '').trim();
    if (!normalizedAssignmentId) {
      throw new CinematicError('cinematic_cast_assignment_not_found', 'Cast Assignment not found.', 404);
    }
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const index = project.castAssignments.findIndex(item => item.id === normalizedAssignmentId);
      if (index < 0) {
        throw new CinematicError('cinematic_cast_assignment_not_found', 'Cast Assignment not found.', 404);
      }
      const assignment = project.castAssignments[index];
      const sceneIds = [];
      const shotIds = [];
      const lookIds = new Set(assignment.looks.map(look => look.id));
      for (const scene of project.scenes) {
        const sceneUsesAssignment = scene.castAssignmentIds?.includes(normalizedAssignmentId);
        if (sceneUsesAssignment) sceneIds.push(scene.id);
        for (const shot of scene.shots) {
          if (shot.castAssignmentIds?.includes(normalizedAssignmentId)
            || shot.wardrobeLookIds?.some(lookId => lookIds.has(lookId))) {
            shotIds.push(shot.id);
          }
        }
      }
      if (sceneIds.length || shotIds.length) {
        throw new CinematicError(
          'cinematic_cast_assignment_in_use',
          'This Cast Assignment is used by the Story Plan and cannot be removed yet.',
          409,
          { sceneIds: [...new Set(sceneIds)], shotIds: [...new Set(shotIds)] }
        );
      }
      project.castAssignments.splice(index, 1);
      project.version += 1;
      return project;
    });
  }

  async getWardrobeLookRemovalImpact(projectId, assignmentId, lookId, actorContext) {
    const context = await this.seriesService.readCharacterWorkspace(projectId, actorContext);
    assertRootLookBinding(context.project, context.storyProject, assignmentId, lookId);
    return wardrobeLookRemovalImpact(context.projects, context.project, lookId);
  }

  removeWardrobeLook(projectId, assignmentId, lookId, input, actorContext) {
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext,
      (project, root, _projects, _chapters, related = [project]) => {
        assertExpectedVersion(project, input?.expectedVersion);
        assertEditable(project);
        const assignment = assertRootLookBinding(project, root, assignmentId, lookId);
        const impact = wardrobeLookRemovalImpact(related, project, lookId);
        if (typeof input?.impactFingerprint !== 'string' || input.impactFingerprint !== impact.fingerprint) {
          throw new CinematicError('cinematic_look_removal_changed', 'Look usage changed. Review the impact again.', 409);
        }
        assignment.looks = assignment.looks.filter(item => item.id !== lookId);
        assignment.updatedAt = new Date().toISOString();
        for (const member of related) {
          let changed = member.id === project.id || member.chapterCharacterIds?.includes(assignmentId);
          for (const scene of member.scenes || []) {
            const affected = scene.shots.filter(shot => resolveShotLookIds(scene, shot).includes(lookId));
            const selected = scene.wardrobeLookIds?.includes(lookId);
            scene.wardrobeLookIds = (scene.wardrobeLookIds || []).filter(id => id !== lookId);
            for (const shot of affected) {
              if (shot.approvedStoryboardSource) markSourceChanged(member, shot, shot.approvedStoryboardSource.sourceFingerprint);
              markVideoPacketChanged(member, shot);
              shot.wardrobeLookIds = (shot.wardrobeLookIds || []).filter(id => id !== lookId);
              shot.approvedStoryboardSource = undefined;
              shot.approvedStoryboardAttemptId = null;
              shot.storyboardStatus = 'draft';
              shot.version = Number(shot.version || 1) + 1;
            }
            if (selected || affected.length) { scene.version = Number(scene.version || 1) + 1; changed = true; }
          }
          if (changed) { member.version += 1; member.updatedAt = assignment.updatedAt; }
        }
        return project;
      });
  }

  async upsertWardrobeLook(projectId, assignmentId, input, actorContext) {
    const ownerProject = await this.getProject(projectId, actorContext);
    if (ownerProject.castAssignments.find(item => item.id === assignmentId)?.sourceType === 'generated_sheet') {
      throw new CinematicError('cinematic_generated_cast_look_locked', 'Replace the Cast sheet to change this Look.', 409);
    }
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, async (project, storyProject, projects) => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const assignment = project.castAssignments.find(item => item.id === assignmentId && item.active !== false);
      if (!assignment) throw new CinematicError('cinematic_cast_assignment_not_found', 'Cast Assignment not found.', 404);
      if (storyProject.id !== project.id && project.chapterCharacterIds?.includes(assignmentId)) {
        throw new CinematicError('cinematic_shared_character_root_required', 'Bind shared Character Looks on the Story Project.', 409,
          { storyProjectId: storyProject.id });
      }
      if (assignment.sourceType === 'generated_sheet') {
        throw new CinematicError('cinematic_generated_cast_look_locked', 'Replace the Cast sheet to change this Look.', 409);
      }
      let resolvedCharacterLook = null;
      let authority;
      if (input.mode === 'character_look') {
        resolvedCharacterLook = await this.lookService.resolveApprovedVersion(
          assignment.characterProfileId,
          String(input.characterLookId || '').trim(),
          String(input.characterLookVersionId || '').trim(),
          actorContext
        );
        assertCharacterLookIdentityVersion(assignment, resolvedCharacterLook.look.sourceCharacterProfileVersionId);
        const approvedAssets = Object.values(resolvedCharacterLook.version.approvedViewAssets || {});
        const uniqueApprovedAssets = [...new Map(
          approvedAssets.map(item => [item.assetId, item])
        ).values()];
        authority = {
          mode: 'character_look',
          assets: uniqueApprovedAssets.map(item => ({ id: item.assetId, contentHash: item.contentHash || null }))
        };
      } else {
        authority = await this.wardrobeAuthorityService.authorizeLook(input, actorContext);
      }
      const lookId = String(input.lookId || '').trim() || createPrefixedId('cinelook');
      if (project.castAssignments.some(item => item.id !== assignmentId && item.looks?.some(look => look.id === lookId))) {
        throw new CinematicError('cinematic_wardrobe_look_invalid', 'This Look binding belongs to another Character.', 409);
      }
      const existing = assignment.looks.find(item => item.id === lookId);
      if (existing?.mode === 'character_look') {
        if (authority.mode !== existing.mode || resolvedCharacterLook?.look.id !== existing.characterLookId
          || resolvedCharacterLook?.version.id !== existing.characterLookVersionId) {
          throw new CinematicError('cinematic_wardrobe_look_pinned', 'Use a new binding ID for a different approved Look version.', 409);
        }
        return project;
      }
      const sceneIds = normalizeStringList(input.sceneIds, 24);
      if (sceneIds.some(sceneId => !project.scenes.some(scene => scene.id === sceneId))) {
        throw new CinematicError('cinematic_wardrobe_scene_invalid', 'Wardrobe Look references an unknown Scene.');
      }
      const look = {
        id: lookId,
        version: Number((assignment.looks.find(item => item.id === lookId)?.version || 0) + 1),
        name: bounded(input.name, 100, 'Primary Look'),
        mode: authority.mode,
        characterLookId: resolvedCharacterLook?.look.id || null,
        characterLookVersionId: resolvedCharacterLook?.version.id || null,
        characterLookProvenance: structuredClone(resolvedCharacterLook?.version.provenance || null),
        characterLookIdentityAssurance: structuredClone(
          resolvedCharacterLook?.version.identityAssurance || null
        ),
        assetIds: authority.assets.map(asset => asset.id),
        authoritySnapshot: authority.assets,
        garmentSummary: bounded(input.garmentSummary, 500, ''),
        accessorySummary: bounded(input.accessorySummary, 300, ''),
        coverage: pick(input.coverage, ['front', 'front_back', 'multi_view'], 'front'),
        sceneIds,
        locked: input.locked !== false,
        updatedAt: new Date().toISOString()
      };
      const index = assignment.looks.findIndex(item => item.id === lookId);
      if (index >= 0) assignment.looks[index] = look;
      else assignment.looks.push(look);
      for (const scene of project.scenes) {
        for (const shot of scene.shots) {
          if (!resolveShotLookIds(scene, shot).includes(lookId)) continue;
          const previousSource = shot.approvedStoryboardSource;
          shot.approvedStoryboardSource = undefined;
          shot.storyboardStatus = 'draft';
          shot.version = Number(shot.version || 1) + 1;
          if (previousSource) markSourceChanged(project, shot, previousSource.sourceFingerprint);
          markVideoPacketChanged(project, shot);
        }
      }
      assignment.updatedAt = new Date().toISOString();
      project.version += 1;
      for (const chapter of projects) {
        if (chapter.id === project.id || chapter.chapterOrigin?.projectId !== project.id
          || chapter.seriesMembership?.seriesId !== project.seriesMembership?.seriesId
          || !chapter.chapterCharacterIds?.includes(assignmentId)) continue;
        chapter.version += 1;
        chapter.updatedAt = assignment.updatedAt;
      }
      return project;
    });
  }

  updateSceneLooks(projectId, sceneId, input, actorContext) {
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, async project => {
      assertExpectedVersion(project, input?.expectedVersion);
      assertEditable(project);
      const scene = project.scenes.find(item => item.id === sceneId);
      if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
      if (!Number.isInteger(input.expectedSceneVersion) || input.expectedSceneVersion !== Number(scene.version || 1)) {
        throw new CinematicError('cinematic_scene_version_conflict', 'The Scene changed. Refresh before saving.', 409);
      }
      const ids = input.wardrobeLookIds;
      if (!Array.isArray(ids) || ids.length > 12 || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 240)
        || new Set(ids).size !== ids.length) {
        throw new CinematicError('cinematic_scene_looks_invalid', 'Provide up to twelve distinct Look binding IDs.');
      }
      const visible = new Set(scene.castMode === 'none' ? [] : scene.castAssignmentIds || []);
      const selectedCharacters = new Set();
      for (const id of ids) {
        const assignment = project.castAssignments.find(item => item.active !== false && item.looks?.some(look => look.id === id));
        const look = assignment?.looks.find(item => item.id === id);
        if (!assignment || !visible.has(assignment.id) || selectedCharacters.has(assignment.id)) {
          throw new CinematicError('cinematic_scene_look_invalid', 'Select one Look per visible Scene Character.', 409);
        }
        if (assignment.sourceType === 'generated_sheet') {
          if (look.locked !== true || look.mode !== 'generated_sheet') {
            throw new CinematicError('cinematic_scene_look_unapproved', 'Select the confirmed Cast sheet.', 409);
          }
          const sheet = await this.generatedCastService.resolve(assignment, actorContext);
          if (look.trustedGenerationId !== sheet.generationId || look.contentHash !== sheet.contentHash
            || look.assetIds?.length !== 1 || look.assetIds[0] !== sheet.assetId) {
            throw new CinematicError('cinematic_generated_cast_unavailable', 'Select the confirmed Cast sheet again.', 409);
          }
        } else {
          if (look.locked !== true || look.mode !== 'character_look' || !assignment.characterProfileId
            || !look.characterLookId || !look.characterLookVersionId) {
            throw new CinematicError('cinematic_scene_look_unapproved', 'Select an approved Character Look.', 409);
          }
          const resolved = await this.lookService.resolveApprovedVersion(assignment.characterProfileId, look.characterLookId, look.characterLookVersionId, actorContext);
          assertCharacterLookIdentityVersion(assignment, resolved.look.sourceCharacterProfileVersionId);
        }
        selectedCharacters.add(assignment.id);
      }
      if (JSON.stringify(scene.wardrobeLookIds || []) === JSON.stringify(ids)) return { project, scene };
      const effectiveLooks = shot => {
        const cast = new Set(resolveShotCastIds(scene, shot));
        const visibleLooks = new Set(project.castAssignments.filter(item => cast.has(item.id))
          .flatMap(item => (item.looks || []).map(look => look.id)));
        return resolveShotLookIds(scene, shot).filter(id => visibleLooks.has(id)).sort();
      };
      const previous = new Map(scene.shots.map(shot => [shot.id, effectiveLooks(shot)]));
      scene.wardrobeLookIds = [...ids];
      for (const shot of scene.shots) {
        if (JSON.stringify(previous.get(shot.id)) === JSON.stringify(effectiveLooks(shot))) continue;
        if (shot.approvedStoryboardSource) markSourceChanged(project, shot, shot.approvedStoryboardSource.sourceFingerprint);
        markVideoPacketChanged(project, shot);
        shot.storyboardStatus = 'draft';
        shot.version = Number(shot.version || 1) + 1;
      }
      scene.version = Number(scene.version || 1) + 1;
      project.version += 1;
      return { project, scene };
    });
  }

  saveStoryPlan(projectId, input, actorContext) {
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      ensureProvisionalDossiers(project);
      const contractVersion = normalizeStoryPlanContractVersion(input.contractVersion);
      const simpleCompletion = input.authoringMode === 'simple'
        ? this.simpleAuthoringService.completeStoryPlanInput(input)
        : { input, completions: [] };
      const plan = normalizeStoryPlan(simpleCompletion.input, project, contractVersion);
      if (input.approved === true && ['story-plan-v2', 'story-plan-v3'].includes(contractVersion)) {
        assertStoryPlanApprovalReady(plan, project, contractVersion);
      }
      const now = new Date().toISOString();
      const requestedParentId = String(input.parentVersionId || '').trim();
      const parentVersion = project.storyPlanVersions.find(version => version.id === requestedParentId)
        || project.storyPlanVersions.at(-1)
        || null;
      const planVersion = {
        id: createPrefixedId('cineplan'),
        version: project.storyPlanVersions.length + 1,
        parentVersionId: parentVersion?.id || project.activeStoryPlanVersionId || null,
        storySourceVersionId: project.activeStorySourceVersionId,
        objective: plan.objective,
        logline: plan.logline,
        beats: plan.beats,
        emotionalArc: plan.emotionalArc,
        centralDramaticQuestion: plan.centralDramaticQuestion,
        storyPromise: plan.storyPromise,
        finalPayoff: plan.finalPayoff,
        spokenLanguage: plan.spokenLanguage,
        onScreenTextPolicy: plan.onScreenTextPolicy,
        dialoguePolicy: plan.dialoguePolicy,
        characterAliases: plan.characterAliases,
        directorOperation: plan.directorOperation,
        directorSummary: plan.directorSummary,
        directorFindings: plan.directorFindings,
        sourceResolution: plan.sourceResolution,
        warningsAcknowledged: plan.warningsAcknowledged,
        filmReadiness: plan.filmReadiness,
        ...(plan.dialogueReview ? { dialogueReview: plan.dialogueReview } : {}),
        scriptPreview: plan.scriptPreview,
        sceneIds: plan.scenes.map(scene => scene.id),
        estimatedDurationMs: plan.scenes.reduce((sum, scene) => sum + scene.durationMs, 0),
        estimatedShotCount: plan.scenes.reduce((sum, scene) => sum + scene.shots.length, 0),
        warnings: plan.warnings,
        contractVersion,
        source: input.source === 'generated' ? 'generated' : 'manual',
        status: input.approved === false ? 'draft' : 'approved',
        createdAt: now
      };
      if (planVersion.status === 'approved') {
        project.storyPlanVersions.forEach(version => {
          if (version.status === 'approved') version.status = 'superseded';
        });
        project.activeStoryPlanVersionId = planVersion.id;
        project.status = 'planned';
      } else if (!project.activeStoryPlanVersionId) {
        project.status = 'planning';
      }
      project.storyPlanVersions.push(planVersion);
      project.scenes = plan.scenes;
      recordStoryPlanAuthoringState({
        project,
        planVersion,
        input: simpleCompletion.input,
        completions: simpleCompletion.completions,
        actorId: actorContext?.userId,
        source: input.source === 'generated' && !Array.isArray(input.aiFieldKeys) ? 'ai' : 'user',
        aiFieldKeys: input.aiFieldKeys
      }, this.authoringStateService, this.fieldManifestService);
      project.version += 1;
      return project;
    });
  }

  async approveStoryboardSource(projectId, shotId, input, actorContext) {
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    let approvedAsset;
    if (input.sourceType === 'uploaded_reference') {
      const project = await this.getProject(projectId, actorContext);
      if (!findShot(project, shotId)) throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
      approvedAsset = {
        ...await this.storyboardAssetService.approveSceneUpload(input.assetId, actorContext),
        sourceKind: 'uploaded_reference'
      };
    } else if (input.sourceType === 'faceless_previs') {
      const project = await this.getProject(projectId, actorContext);
      const located = findShot(project, shotId);
      if (!located) throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
      approvedAsset = await this.facelessAssetService.resolve({
        assetId: input.assetId, projectId, sceneId: located.scene.id, shotId, actorContext
      });
      if (approvedAsset.parentSourceKind === 'previous_video_last_frame') {
        const eligibility = previousVideoFrameEligibility(project, located.scene, located.shot);
        if (eligibility.crossScene && input.crossSceneConfirmed !== true) {
          throw new CinematicError('cinematic_previous_scene_confirmation_required', 'Confirm using a frame from the previous Scene.', 409);
        }
        if (!eligibility.available
          || approvedAsset.parentSourceAttemptId !== eligibility.attempt.id
          || approvedAsset.parentSourceVideoAssetId !== eligibility.attempt.outputAsset.id
          || approvedAsset.parentSourceShotId !== eligibility.shot.id) {
          throw new CinematicError('cinematic_previous_frame_stale', 'The selected previous Take changed.', 409);
        }
      }
    } else if (input.sourceType === 'previous_video_last_frame') {
      const project = await this.getProject(projectId, actorContext);
      const located = findShot(project, shotId);
      if (!located) throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
      const eligibility = previousVideoFrameEligibility(project, located.scene, located.shot);
      if (!eligibility.available) throw new CinematicError(eligibility.reason, 'A completed, approved previous Take is required.', 409);
      if (eligibility.crossScene && input.crossSceneConfirmed !== true) {
        throw new CinematicError('cinematic_previous_scene_confirmation_required', 'Confirm using a frame from the previous Scene.', 409);
      }
      if (!await this.#previousVideoAssetAvailable(projectId, eligibility, actorContext)) {
        throw new CinematicError('cinematic_previous_video_unavailable', 'The approved previous video is unavailable.', 409);
      }
      approvedAsset = await this.lastFrameService.resolve(input.frameAssetId, actorContext);
      if (approvedAsset.sourceAttemptId !== eligibility.attempt.id
        || approvedAsset.sourceVideoAssetId !== eligibility.attempt.outputAsset.id
        || approvedAsset.sourceShotId !== eligibility.shot.id || approvedAsset.sourceProjectId !== projectId) {
        throw new CinematicError('cinematic_previous_frame_stale', 'The selected previous Take changed. Prepare its final frame again.', 409);
      }
    } else {
      approvedAsset = await this.storyboardAssetService.approveGenerationResult(
        { jobId: input.jobId }, actorContext
      );
    }
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, project => {
      project.commandReceipts ||= [];
      const replay = project.commandReceipts.find(receipt => (
        receipt.idempotencyKey === idempotencyKey && receipt.operation === 'approve_storyboard_source'
      ));
      if (replay) return replay.result;
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const located = findShot(project, shotId);
      if (!located) throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
      const { scene, shot } = located;
      if (approvedAsset.sourceKind === 'previous_video_last_frame') {
        const eligibility = previousVideoFrameEligibility(project, scene, shot);
        if (eligibility.crossScene && input.crossSceneConfirmed !== true) {
          throw new CinematicError('cinematic_previous_scene_confirmation_required', 'Confirm using a frame from the previous Scene.', 409);
        }
        if (!eligibility.available || approvedAsset.sourceAttemptId !== eligibility.attempt.id
          || approvedAsset.sourceVideoAssetId !== eligibility.attempt.outputAsset.id
          || approvedAsset.sourceShotId !== eligibility.shot.id || approvedAsset.sourceProjectId !== projectId) {
          throw new CinematicError('cinematic_previous_frame_stale', 'The selected previous Take changed. Prepare its final frame again.', 409);
        }
      }
      if (approvedAsset.sourceKind === 'faceless_previs'
        && approvedAsset.parentSourceKind === 'previous_video_last_frame') {
        const eligibility = previousVideoFrameEligibility(project, scene, shot);
        if (eligibility.crossScene && input.crossSceneConfirmed !== true) {
          throw new CinematicError('cinematic_previous_scene_confirmation_required', 'Confirm using a frame from the previous Scene.', 409);
        }
        if (!eligibility.available
          || approvedAsset.parentSourceAttemptId !== eligibility.attempt.id
          || approvedAsset.parentSourceVideoAssetId !== eligibility.attempt.outputAsset.id
          || approvedAsset.parentSourceShotId !== eligibility.shot.id) {
          throw new CinematicError('cinematic_previous_frame_stale', 'The selected previous Take changed.', 409);
        }
      }
      if (Number(input.expectedShotVersion) !== Number(shot.version || 1)) {
        throw new CinematicError('cinematic_shot_version_conflict', 'The Shot changed in another session.', 409, {
          currentShotVersion: shot.version || 1,
          approvedStoryboardSource: shot.approvedStoryboardSource || null
        });
      }
      const previous = shot.approvedStoryboardSource || null;
      const assetBackedAttempt = ['uploaded_reference', 'previous_video_last_frame', 'faceless_previs'].includes(approvedAsset.sourceKind);
      let attempt = project.generationAttempts.find(item => (
        item.operation === 'cinematic_storyboard_still'
        && item.shotId === shot.id
        && (assetBackedAttempt
          ? item.approvedStoryboardAssetVersionId === approvedAsset.assetVersionId
          : item.generationJobId === approvedAsset.sourceJobId)
      ));
      if (attempt) {
        attempt.outputAssetIds = [approvedAsset.assetId];
        attempt.sourceKind = approvedAsset.sourceKind || 'generated_image';
        if (assetBackedAttempt) {
          attempt.outputAsset = { imageUrl: approvedAsset.imageUrl, thumbnailUrl: approvedAsset.thumbnailUrl };
        }
        attempt.approvedStoryboardAssetVersionId = approvedAsset.assetVersionId;
        attempt.sourceFingerprint = approvedAsset.sourceFingerprint;
        attempt.status = 'approved';
        attempt.reviewDecision = 'approved';
        attempt.reviewedAt = new Date().toISOString();
      } else {
        attempt = {
          id: createPrefixedId('cineattempt'),
          operation: 'cinematic_storyboard_still',
          sceneId: scene.id,
          shotId: shot.id,
          attemptNumber: project.generationAttempts.filter(item => (
            item.shotId === shot.id && item.operation === 'cinematic_storyboard_still'
          )).length + 1,
          parentAttemptId: shot.approvedStoryboardAttemptId || null,
          generationJobId: approvedAsset.sourceJobId || null,
          sourceKind: approvedAsset.sourceKind || 'generated_image',
          outputAssetIds: [approvedAsset.assetId],
          ...(assetBackedAttempt
            ? { outputAsset: { imageUrl: approvedAsset.imageUrl, thumbnailUrl: approvedAsset.thumbnailUrl } } : {}),
          approvedStoryboardAssetVersionId: approvedAsset.assetVersionId,
          sourceFingerprint: approvedAsset.sourceFingerprint,
          status: 'approved',
          reviewDecision: 'approved',
          createdAt: new Date().toISOString()
        };
        project.generationAttempts.push(attempt);
      }
      if (previous && previous.sourceFingerprint !== approvedAsset.sourceFingerprint) {
        for (const item of project.generationAttempts) {
          if (item.id !== attempt.id
            && item.operation === 'cinematic_storyboard_still'
            && item.shotId === shot.id
            && item.status === 'approved') {
            item.status = 'superseded';
            item.reviewDecision = 'superseded';
            item.supersededAt = new Date().toISOString();
          }
        }
      }
      shot.approvedStoryboardSource = approvedAsset;
      shot.approvedStoryboardAttemptId = attempt.id;
      if (normalizeStoryboardRenderStyle(approvedAsset.storyboardRenderStyle)
        && (!shot.videoReferenceMode || shot.videoReferenceMode === 'storyboard_only')) {
        shot.videoReferenceMode = 'storyboard_and_looks';
      }
      shot.storyboardStatus = 'approved';
      shot.version = Number(shot.version || 1) + 1;
      if (previous && previous.sourceFingerprint !== approvedAsset.sourceFingerprint) {
        markSourceChanged(project, shot, previous.sourceFingerprint);
      }
      project.status = allStoryboardShotsApproved(project) ? 'storyboard_ready' : 'planned';
      project.version += 1;
      const result = buildProduceContext(project, scene, shot, this.videoPacketCompiler);
      project.commandReceipts.push({
        idempotencyKey,
        operation: 'approve_storyboard_source',
        result: structuredClone(result),
        createdAt: new Date().toISOString()
      });
      project.commandReceipts = project.commandReceipts.slice(-100);
      return result;
    });
  }

  async preparePreviousVideoFrame(projectId, sceneId, shotId, input, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    assertExpectedVersion(project, input.expectedVersion);
    assertEditable(project);
    const located = findShot(project, shotId);
    if (!located || located.scene.id !== sceneId) throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
    if (Number(input.expectedShotVersion) !== Number(located.shot.version || 1)) {
      throw new CinematicError('cinematic_shot_version_conflict', 'The Shot changed in another session.', 409);
    }
    const eligibility = previousVideoFrameEligibility(project, located.scene, located.shot);
    if (!eligibility.available) throw new CinematicError(eligibility.reason, 'A completed, approved previous Take is required.', 409);
    if (!await this.#previousVideoAssetAvailable(projectId, eligibility, actorContext)) {
      throw new CinematicError('cinematic_previous_video_unavailable', 'The approved previous video is unavailable.', 409);
    }
    return this.lastFrameService.prepare({ videoAssetId: eligibility.attempt.outputAsset.id,
      attempt: eligibility.attempt, projectId, sceneId: eligibility.scene.id,
      shotId: eligibility.shot.id, actorContext });
  }

  async getFacelessPrevisCapability(_actorContext) {
    return this.facelessAssetService.processingClient.capabilities();
  }

  async prepareFacelessPrevis(projectId, sceneId, shotId, input, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    assertExpectedVersion(project, input.expectedVersion);
    assertEditable(project);
    const located = findShot(project, shotId);
    if (!located || located.scene.id !== sceneId) {
      throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
    }
    if (Number(input.expectedShotVersion) !== Number(located.shot.version || 1)) {
      throw new CinematicError('cinematic_shot_version_conflict', 'The Shot changed in another session.', 409);
    }
    if (!Number.isInteger(input.expectedFaces) || input.expectedFaces < 1 || input.expectedFaces > 8) {
      throw new CinematicError('faceless_expected_faces_invalid', 'Choose a visible face count from 1 to 8.', 400);
    }
    let source;
    if (input.sourceType === 'previous_video_last_frame') {
      const eligibility = previousVideoFrameEligibility(project, located.scene, located.shot);
      if (!eligibility.available || !await this.#previousVideoAssetAvailable(projectId, eligibility, actorContext)) {
        throw new CinematicError('cinematic_previous_video_unavailable', 'An approved previous Take is required.', 409);
      }
      source = await this.lastFrameService.resolve(input.frameAssetId, actorContext);
      if (source.sourceAttemptId !== eligibility.attempt.id
        || source.sourceVideoAssetId !== eligibility.attempt.outputAsset.id
        || source.sourceProjectId !== projectId) {
        throw new CinematicError('cinematic_previous_frame_stale', 'The selected previous Take changed.', 409);
      }
    } else if (input.sourceType === 'generation_job') {
      const attempt = project.generationAttempts.find(item => item.operation === 'cinematic_storyboard_still'
        && item.shotId === shotId && item.generationJobId === input.jobId);
      if (!attempt) {
        throw new CinematicError('faceless_source_unavailable', 'A completed Storyboard image for this Shot is required.', 409);
      }
      source = await this.storyboardAssetService.approveGenerationResult({ jobId: input.jobId }, actorContext);
    } else {
      throw new CinematicError('faceless_source_type_invalid', 'Choose a Storyboard image or previous Take frame.', 400);
    }
    return this.facelessAssetService.prepare({
      sourceAssetId: source.assetId, projectId, sceneId, shotId,
      expectedFaces: input.expectedFaces, actorContext
    });
  }

  async #previousVideoAssetAvailable(projectId, eligibility, actorContext) {
    const asset = await this.assetRepository.findByIdForOwner(eligibility.attempt.outputAsset.id, actorContext.userId);
    return Boolean(asset && asset.status !== 'deleted' && asset.assetType === 'cinematic_video_output'
      && asset.metadata?.technicalProbe?.status === 'passed'
      && asset.metadata.projectId === projectId && asset.metadata.sceneId === eligibility.scene.id
      && asset.metadata.shotId === eligibility.shot.id && asset.metadata.attemptId === eligibility.attempt.id);
  }

  async inspectStoryboardPrompts(projectId, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    const shots = project.scenes.flatMap(scene => scene.shots.map(shot => ({ scene, shot })));
    const items = shots.slice(0, 128).map(({ scene, shot }) => {
      try {
        const contract = this.keyframeContractCompiler.compile({ project, scene, shot });
        const prepared = cinematicStoryboardPromptComposer.prepare({ visualPrompt: contract.providerIndependentPrompt, context: {
          cinematicContainsPeople: resolveShotCastIds(scene, shot).length > 0,
          cinematicFaceless: shot.storyboardFaceless === true,
          cinematicFacialTreatment: shot.storyboardFacialTreatment || 'blank',
          cinematicManualStoryboard: shot.manualStoryboard === true && shot.manualStillAuthority !== false
        } });
        return { sceneId: scene.id, shotId: shot.id, title: shot.title, scope: 'provisional',
          promptBudget: prepared.promptBudget, errorCode: null };
      } catch (error) {
        return { sceneId: scene.id, shotId: shot.id, title: shot.title, scope: 'provisional',
          promptBudget: null, errorCode: error.code || 'cinematic_prompt_preflight_unavailable' };
      }
    });
    return { projectId: project.id, projectVersion: project.version, items, hasMore: shots.length > items.length };
  }

  async getProduceShotContext(projectId, sceneId, shotId, actorContext, referenceMode) {
    const project = await this.getProject(projectId, actorContext);
    const located = findShot(project, shotId);
    if (!located || (sceneId && located.scene.id !== sceneId)) {
      throw new CinematicError('cinematic_shot_not_found', 'Produce Shot not found.', 404);
    }
    const context = buildProduceContext(project, located.scene, located.shot, this.videoPacketCompiler, referenceMode);
    const attempts = (project.generationAttempts || []).filter(attempt => (
      attempt.shotId === located.shot.id && attempt.operation === 'cinematic_draft_clip'
    )).slice(-128);
    const attemptsById = new Map(attempts.map(attempt => [attempt.id, attempt]));
    const tasks = this.providerTaskRepository.findManyForActor
      ? await this.providerTaskRepository.findManyForActor(
        attempts.map(attempt => attempt.generationJobId).filter(Boolean), actorContext
      ) : [];
    const tasksById = new Map(tasks.map(task => [task.id, task]));
    const approvedStoryboardAttempt = project.generationAttempts.find(attempt => (
      attempt.id === located.shot.approvedStoryboardAttemptId && attempt.operation === 'cinematic_storyboard_still'
    ));
    const currentPacket = context.referenceMode === cinematicVideoReferenceMode(located.shot.videoReferenceMode)
      ? context.videoPacket
      : this.videoPacketCompiler.compile({ project, scene: located.scene, shot: located.shot,
        approvedStoryboardSource: located.shot.approvedStoryboardSource, storyboardAttempt: approvedStoryboardAttempt });
    const referenceChecks = new Map();
    context.videoAttempts = await Promise.all(context.videoAttempts.map(async row => {
      const attempt = attemptsById.get(row.id);
      if (!attempt) return row;
      const task = tasksById.get(attempt.generationJobId);
      let approvalReason = assessCinematicTake({ project, scene: located.scene, shot: located.shot,
        attempt, task, currentPacket, approvedStoryboardAttempt });
      if (['ready', 'duration_override_available'].includes(approvalReason) && attempt.referenceMode !== 'storyboard_only') {
        const key = attempt.referenceMode;
        if (!referenceChecks.has(key)) referenceChecks.set(key, this.videoReferencePlanService.prepare({
          project, ...located, source: located.shot.approvedStoryboardSource, mode: attempt.referenceMode,
          model: null, actorContext, reviewExistingTake: true
        }).then(plan => fingerprintVideoReferencePlan(plan.references, plan.inputMode)).catch(() => null));
        const currentReferenceFingerprint = await referenceChecks.get(key);
        if (!currentReferenceFingerprint) approvalReason = 'reference_unavailable';
        else if (currentReferenceFingerprint !== attempt.referencePlanFingerprint) approvalReason = 'reference_changed';
      }
      return { ...row, status: task?.status || (attempt.generationJobId ? 'missing' : row.status),
        outputAsset: task?.outputAsset || row.outputAsset, approvalReason,
        ...(approvalReason === 'duration_override_available' ? { durationOverride: describeCinematicDurationOverride({
          project, shot: located.shot, attempt, currentPacket
        }) } : {}) };
    }));
    return context;
  }

  async getSceneEnvironmentContext(projectId, sceneId, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    const scene = project.scenes.find(item => item.id === sceneId);
    if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
    return sceneEnvironmentContext(project, scene);
  }

  async proposeSceneEnvironment(projectId, sceneId, input, actorContext, { beforeDispatch } = {}) {
    if (!actorContext?.userId) throw new CinematicError('actor_context_required', 'Actor context is required.', 401);
    const project = await this.repository.findForActor(projectId, actorContext);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    assertExpectedVersion(project, input?.expectedVersion);
    const sceneIndex = project.scenes.findIndex(item => item.id === sceneId);
    const scene = project.scenes[sceneIndex];
    if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
    if (Number(input?.expectedSceneVersion) !== Number(scene.version || 1)) {
      throw new CinematicError('cinematic_scene_version_conflict', 'The Scene changed. Refresh before generating its description.', 409);
    }
    const activeFullStory = project.fullStoryVersions?.find(item => item.id === project.activeFullStoryVersionId) || null;
    const writingSettings = await this.projectWritingSettings(project, actorContext);
    await beforeDispatch?.();
    return this.fullStoryService.proposeSceneEnvironment({
      writingSettings,
      projectTitle: project.title,
      aspectRatio: project.aspectRatio,
      storyBrief: project.setup?.storyBrief,
      fullStory: activeFullStory?.content || '',
      storySettings: normalizeStoryIntent(project.setup || {}),
      chapterTitle: project.chapterTitle,
      chapterStory: project.chapterStory,
      scene,
      previousScene: project.scenes[sceneIndex - 1] || null,
      nextScene: project.scenes[sceneIndex + 1] || null,
      currentDirection: input?.currentDirection
    });
  }

  async listSceneEnvironmentImages(projectId, sceneId, actorContext, query = {}) {
    const project = await this.getProject(projectId, actorContext);
    if (!project.scenes.some(scene => scene.id === sceneId)) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
    const limit = Math.min(24, Math.max(1, Math.trunc(Number(query.limit) || 12)));
    const seen = new Set();
    const attempts = [...project.generationAttempts].reverse().filter(attempt => {
      if (attempt.operation !== 'cinematic_scene_environment' || !attempt.generationJobId || seen.has(attempt.generationJobId)) return false;
      seen.add(attempt.generationJobId);
      return true;
    });
    const cursorIndex = query.cursor ? attempts.findIndex(attempt => attempt.generationJobId === query.cursor) : -1;
    if (query.cursor && cursorIndex < 0) throw new CinematicError('cinematic_scene_cursor_invalid', 'Refresh the Scene image list.', 400);
    const page = attempts.slice(cursorIndex + 1, cursorIndex + 1 + limit);
    const items = [];
    for (const attempt of page) {
      const preview = await this.storyboardAssetService.getGenerationPreview(attempt.generationJobId, actorContext);
      if (preview) items.push({ ...preview, sceneId: attempt.sceneId,
        sceneTitle: project.scenes.find(scene => scene.id === attempt.sceneId)?.title || '', createdAt: attempt.createdAt || null });
    }
    return { items, nextCursor: cursorIndex + 1 + page.length < attempts.length ? page.at(-1).generationJobId : null };
  }

  saveSceneEnvironment(projectId, sceneId, input, actorContext) {
    if ((input.environmentPrompt === undefined && input.referenceEnabled === undefined)
      || (input.environmentPrompt !== undefined && (typeof input.environmentPrompt !== 'string' || input.environmentPrompt.length > 2500))
      || (input.referenceEnabled !== undefined && typeof input.referenceEnabled !== 'boolean')) {
      throw new CinematicError('cinematic_scene_environment_invalid', 'Scene direction must contain at most 2500 characters.');
    }
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const scene = project.scenes.find(item => item.id === sceneId);
      if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
      if (Number(input.expectedSceneVersion) !== Number(scene.version || 1)) {
        throw new CinematicError('cinematic_scene_version_conflict', 'The Scene changed. Refresh before saving.', 409);
      }
      if (input.environmentPrompt !== undefined) scene.environmentPrompt = input.environmentPrompt.trim();
      if (input.referenceEnabled !== undefined) scene.environmentReferenceEnabled = input.referenceEnabled;
      // Shot proposals compare the environment separately so edits preserve existing authored Shots.
      project.version += 1;
      return project;
    });
  }

  async approveSceneEnvironment(projectId, sceneId, input, actorContext) {
    const current = await this.getProject(projectId, actorContext);
    const scene = current.scenes.find(item => item.id === sceneId);
    const selectors = [input.jobId, input.referenceAssetId, input.reuseSceneId, input.selectedAssetId, input.editAssetId, input.removeAssetId];
    if (selectors.filter(id => id !== undefined).length !== 1 ||
        (input.reuseAssetId !== undefined && input.reuseSceneId === undefined)) {
      throw new CinematicError('cinematic_scene_source_unavailable', 'Select one scene image.', 400);
    }
    if ((input.location !== undefined && (typeof input.location !== 'string' || !input.location.trim() || input.location.length > 240)) ||
        (input.description !== undefined && (typeof input.description !== 'string' || input.description.length > 2000))) {
      throw new CinematicError('cinematic_scene_environment_invalid', 'Provide a location up to 240 characters and a description up to 2000 characters.', 400);
    }
    if (input.jobId === undefined) {
      assertExpectedVersion(current,input.expectedVersion);
      assertEditable(current);
      if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Scene not found.', 404);
      const local = input.selectedAssetId !== undefined || input.editAssetId !== undefined || input.removeAssetId !== undefined;
      let source;
      if (local) {
        source = sceneEnvironmentSources(scene).find(item => item.assetId === (input.selectedAssetId ?? input.editAssetId ?? input.removeAssetId));
      } else if (input.referenceAssetId !== undefined) {
        source = await this.storyboardAssetService.approveSceneUpload(input.referenceAssetId, actorContext);
      } else {
        const from = current.scenes.find(item => item.id === input.reuseSceneId && item.id !== sceneId);
        if (from) source = input.reuseAssetId === undefined ? from.approvedEnvironmentSource
          : sceneEnvironmentSources(from).find(item => item.assetId === input.reuseAssetId);
      }
      if (!source) throw new CinematicError('cinematic_scene_source_unavailable','The selected scene has no approved image.',404);
      if (input.reuseSceneId !== undefined || input.selectedAssetId !== undefined) await this.storyboardAssetService.resolveSceneReference(source,actorContext);
      return this.repository.mutateForActor(projectId,actorContext,project=>{
        assertExpectedVersion(project,input.expectedVersion);
        assertEditable(project);
        const target=project.scenes.find(item=>item.id===sceneId);
        if (!target) throw new CinematicError('cinematic_scene_not_found','Scene not found.',404);
        if (input.selectedAssetId === target.approvedEnvironmentSource?.assetId && input.selectedAssetId !== undefined &&
            input.location === undefined && input.description === undefined) return project;
        if (input.removeAssetId !== undefined) {
          target.environmentSources = sceneEnvironmentSources(target).filter(item => item.assetId !== input.removeAssetId);
          if (target.approvedEnvironmentSource?.assetId === input.removeAssetId) {
            target.approvedEnvironmentSource = target.environmentSources[0] ?? null;
          }
        } else {
          storeSceneEnvironmentSource(target, source, input, input.editAssetId === undefined);
        }
        if (!local && input.preserveReferenceSetting !== true) {
          target.environmentReferenceEnabled=true;
        }
        target.version=(target.version||1)+1;
        project.version++;
        return project;
      });
    }
    const attempt = current.generationAttempts?.find(item => item.operation === 'cinematic_scene_environment'
      && (input.reuse === true || item.sceneId === sceneId) && item.generationJobId === input.jobId);
    if (!scene || !attempt) throw new CinematicError('cinematic_scene_source_unavailable', 'This Scene source is unavailable.', 404);
    const approvedAsset = await this.storyboardAssetService.approveGenerationResult({ jobId: input.jobId }, actorContext);
    if (input.reuse === true) await this.storyboardAssetService.resolveSceneReference(approvedAsset, actorContext);
    return this.repository.mutateForActor(projectId, actorContext, project => {
      const target = project.scenes.find(item => item.id === sceneId);
      if (target?.approvedEnvironmentSource?.sourceJobId === input.jobId &&
          (target.environmentReferenceEnabled !== false || input.preserveReferenceSetting === true) &&
          (input.location === undefined || input.location.trim() === target.approvedEnvironmentSource.location) &&
          (input.description === undefined || input.description.trim() === (target.approvedEnvironmentSource.description || ''))) return project;
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const candidate = project.generationAttempts.find(item => item.id === attempt.id);
      if (!target || !candidate || (input.reuse !== true && candidate.promptFingerprint !== sceneEnvironmentContext(project, target).promptFingerprint)) {
        throw new CinematicError('cinematic_scene_environment_changed', 'The Scene direction changed. Generate a new Scene source.', 409);
      }
      storeSceneEnvironmentSource(target, approvedAsset, input);
      if (input.preserveReferenceSetting !== true) target.environmentReferenceEnabled = true;
      Object.assign(candidate, { status: 'approved', reviewDecision: 'approved', outputAssetIds: [approvedAsset.assetId] });
      project.version += 1;
      return project;
    });
  }

  async getStoryboardGenerationContext(projectId, sceneId, shotId, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    const located = findShot(project, shotId);
    if (!located || located.scene.id !== sceneId) {
      throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
    }
    const { scene, shot } = located;
    const castIds = resolveShotCastIds(scene, shot);
    const assignments = castIds.flatMap(assignmentId => {
      const assignment = project.castAssignments.find(item => item.id === assignmentId && item.active !== false);
      return assignment ? [assignment] : [];
    });
    const selectedLookIds = new Set(resolveShotLookIds(scene, shot));
    const selectedLooks = assignments.flatMap(assignment => (assignment.looks || [])
      .filter(look => selectedLookIds.has(look.id))
      .map(look => ({ ...look, assignmentId: assignment.id })));
    for (const look of selectedLooks) {
      if (look.mode !== 'character_look') continue;
      const assignment = assignments.find(item => item.id === look.assignmentId);
      const resolved = await this.lookService.resolveApprovedVersion(
        assignment.characterProfileId, look.characterLookId, look.characterLookVersionId, actorContext);
      assertCharacterLookIdentityVersion(assignment, resolved.look.sourceCharacterProfileVersionId);
    }
    const looksComplete = assignments.every(assignment => selectedLooks.filter(look => look.assignmentId === assignment.id).length === 1);
    const assetIds = [...new Set(selectedLooks.flatMap(look => look.assetIds || []))].slice(0, assignments.length > 1 ? 12 : 2);
    const wardrobeUrls = [];
    for (const assetId of assetIds) {
      const asset = await this.assetRepository.findByIdForOwner(assetId, project.ownerUserId);
      if (asset?.status !== 'deleted' && asset?.publicUrl) wardrobeUrls.push(asset.publicUrl);
    }
    const orderedShots = scene.shotOrder
      .map(id => scene.shots.find(item => item.id === id))
      .filter(Boolean);
    const shotIndex = orderedShots.findIndex(item => item.id === shot.id);
    const previousSource = shotIndex > 0 ? orderedShots[shotIndex - 1]?.approvedStoryboardSource || null : null;
    const previousFrameEligibility = previousVideoFrameEligibility(project, scene, shot);
    if (previousFrameEligibility.available
      && !await this.#previousVideoAssetAvailable(project.id, previousFrameEligibility, actorContext)) {
      previousFrameEligibility.available = false;
      previousFrameEligibility.reason = 'cinematic_previous_video_unavailable';
    }
    const multiCast = assignments.length > 1;
    const primary = multiCast ? null : assignments[0] || null;
    const cinematicCastReferences = [];
    if (multiCast) {
      for (const assignment of assignments) {
        const looks = selectedLooks.filter(look => look.assignmentId === assignment.id);
        if (looks.length !== 1 || looks[0].locked !== true) break;
        const base = { castAssignmentId: assignment.id, displayName: assignment.displayName };
        if (assignment.sourceType === 'generated_sheet') {
          const sheet = await this.generatedCastService.resolve(assignment, actorContext);
          cinematicCastReferences.push({ ...base, sourceType: 'generated_sheet', generationId: sheet.generationId, contentHash: sheet.contentHash });
        } else if (looks[0].mode === 'character_look' && looks[0].characterLookId && looks[0].characterLookVersionId) {
          const look = looks[0];
          const resolved = await this.lookService.resolveApprovedSheetReference(assignment.characterProfileId, look.characterLookId, look.characterLookVersionId, actorContext);
          assertCharacterLookIdentityVersion(assignment, resolved.characterProfileVersionId);
          cinematicCastReferences.push({ ...base, sourceType: 'character_look', characterProfileId: assignment.characterProfileId,
            characterLookId: look.characterLookId, characterLookVersionId: look.characterLookVersionId, contentHash: resolved.asset.contentHash });
        }
      }
    }
    const generatedSheet = primary?.sourceType === 'generated_sheet'
      ? await this.generatedCastService.resolve(primary, actorContext) : null;
    const missingLookReference = selectedLooks.some(look => (look.assetIds || []).length > 0)
      && wardrobeUrls.length === 0;
    const keyframeContract = this.keyframeContractCompiler.compile({
      project,
      scene,
      shot,
      referencePlan: {
        characterProfileVersionIds: assignments.map(item => item.characterProfileVersionId).filter(Boolean),
        lookAssetIds: assetIds,
        previousApprovedShotId: previousSource ? orderedShots[shotIndex - 1]?.id : null,
        previousApprovedSourceFingerprint: previousSource?.sourceFingerprint || null
      }
    });
    const blockingCompilerFinding = keyframeContract.findings.find(item => item.severity === 'blocking');
    const multiCastReady = !multiCast || cinematicCastReferences.length === assignments.length;
    const castComplete = assignments.length === castIds.length
      && castIds.every(id => scene.castAssignmentIds.includes(id));
    const generationEligible = multiCastReady && castComplete && looksComplete
      && assignments.every(assignment => assignment.identityReady === true)
      && selectedLooks.every(look => look.locked === true)
      && !missingLookReference
      && !blockingCompilerFinding;
    return {
      schemaVersion: 1,
      projectId: project.id,
      projectVersion: project.version,
      sceneId: scene.id,
      shotId: shot.id,
      shotVersion: shot.version,
      cinematicCastReferences,
      cinematicSceneReference: normalizeCinematicSceneReference(shotEnvironmentSource(scene, shot)),
      cinematicContainsPeople: castIds.length > 0,
      cinematicFaceless: shot.storyboardFaceless === true,
      cinematicFacialTreatment: shot.storyboardFacialTreatment || 'blank',
      cinematicManualStoryboard: shot.manualStoryboard === true && shot.manualStillAuthority !== false,
      characterProfileContext: primary && !generatedSheet ? {
        purpose: 'character_usage',
        characterProfileId: primary.characterProfileId,
        characterProfileVersionId: primary.characterProfileVersionId,
        useCase: 'cinematic',
        sourceType: 'scene_builder',
        sourceId: project.id
      } : null,
      references: {
        ...(generatedSheet ? { character_reference: generatedSheet.previewUrl } : {}),
        outfit_front: generatedSheet || multiCast ? null : wardrobeUrls[0] || null,
        outfit_back: generatedSheet || multiCast ? null : wardrobeUrls[1] || null,
        style_reference: previousSource?.imageUrl || null
      },
      cast: assignments.map(assignment => ({
        assignmentId: assignment.id,
        displayName: assignment.displayName,
        storyRole: assignment.storyRole,
        identityReady: assignment.identityReady === true
      })),
      looks: selectedLooks.map(look => ({
        lookId: look.id,
        assignmentId: look.assignmentId,
        name: look.name,
        locked: look.locked === true
      })),
      continuitySource: previousSource ? {
        shotId: orderedShots[shotIndex - 1].id,
        sourceFingerprint: previousSource.sourceFingerprint
      } : null,
      previousVideoFrame: previousVideoFramePublicContext(previousFrameEligibility),
      keyframeContract,
      generationEligible,
      blockingReason: !multiCastReady
        ? 'cinematic_storyboard_multi_character_unqualified'
        : !castComplete || assignments.some(assignment => assignment.identityReady !== true)
          ? 'cinematic_storyboard_character_not_ready'
          : !looksComplete || selectedLooks.some(look => look.locked !== true)
            ? 'cinematic_storyboard_look_not_ready'
            : missingLookReference
              ? 'cinematic_storyboard_look_asset_unavailable'
              : blockingCompilerFinding
                ? (shot.manualStoryboard && blockingCompilerFinding.code === 'look_authority_not_ready'
                  ? 'cinematic_storyboard_manual_look_required' : 'cinematic_storyboard_direction_incomplete')
                : null
    };
  }

  async registerStoryboardBatchAttempts(projectId, input, actorContext) {
    const batchId = String(input.batchId || '').trim();
    const children = Array.isArray(input.children) ? input.children : [];
    if (!batchId || !children.length) {
      throw new CinematicError(
        'cinematic_storyboard_batch_binding_invalid',
        'Storyboard batch bindings require a batch ID and child Jobs.',
        400
      );
    }
    return this.repository.mutateForActor(projectId, actorContext, project => {
      project.generationAttempts ||= [];
      const existing = project.generationAttempts.filter(attempt => attempt.batchId === batchId);
      if (existing.length === children.length) return project;
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const now = new Date().toISOString();
      for (const child of children) {
        if (project.generationAttempts.some(attempt => attempt.generationJobId === child.jobId)) continue;
        if (child.metadata?.purpose === 'scene_environment') {
          const scene = project.scenes.find(item => item.id === child.sceneId);
          if (!scene || Number(scene.version || 1) !== Number(child.metadata.expectedSceneVersion)
            || sceneEnvironmentContext(project, scene).promptFingerprint !== child.metadata.promptFingerprint) {
            throw new CinematicError('cinematic_scene_environment_changed', 'The Scene changed before generation.', 409);
          }
          project.generationAttempts.push({ id: createPrefixedId('cineattempt'), operation: 'cinematic_scene_environment',
            batchId, sceneId: scene.id, generationJobId: child.jobId, quoteId: child.estimateId,
            promptFingerprint: child.metadata.promptFingerprint, outputAssetIds: [], status: 'queued', reviewDecision: 'pending', createdAt: now });
          continue;
        }
        const located = findShot(project, child.shotId);
        if (!located || located.scene.id !== child.sceneId) {
          throw new CinematicError(
            'cinematic_shot_not_found',
            'A Storyboard batch Shot no longer exists.',
            404
          );
        }
        const { scene, shot } = located;
        if (Number(child.expectedShotVersion) !== Number(shot.version || 1)) {
          throw new CinematicError(
            'cinematic_shot_version_conflict',
            'A Storyboard Shot changed before the batch was registered.',
            409,
            { currentShotVersion: shot.version || 1 }
          );
        }
        // Generating creates a review candidate. The approved source remains
        // authoritative until the creator explicitly approves the new output.
        const replacingApprovedSource = Boolean(shot.approvedStoryboardSource);
        project.generationAttempts.push({
          id: createPrefixedId('cineattempt'),
          operation: 'cinematic_storyboard_still',
          batchId,
          sceneId: scene.id,
          shotId: shot.id,
          attemptNumber: project.generationAttempts.filter(item => (
            item.shotId === shot.id && item.operation === 'cinematic_storyboard_still'
          )).length + 1,
          parentAttemptId: shot.approvedStoryboardAttemptId || null,
          replacementOfSourceFingerprint: replacingApprovedSource
            ? shot.approvedStoryboardSource?.sourceFingerprint || null
            : null,
          generationJobId: child.jobId,
          quoteId: child.estimateId || null,
          keyframeContractFingerprint: child.metadata?.keyframeContractFingerprint || null,
          outputAssetIds: [],
          status: 'queued',
          reviewDecision: 'pending',
          createdAt: now
        });
        shot.storyboardStatus = 'generating';
      }
      project.status = allStoryboardShotsApproved(project) ? 'storyboard_ready' : 'planned';
      project.version += 1;
      return project;
    });
  }

  async quoteVideoAttempt(projectId, sceneId, shotId, input, actorContext) {
    const { project, scene, shot, source, videoPacket } = await this.#getCurrentProduceSource(
      projectId, sceneId, shotId, input, actorContext
    );
    try {
      const referencePlan = await this.videoReferencePlanService.prepare({ project, scene, shot, source,
        mode: input.referenceMode, model: this.videoCapabilities.resolve(input.providerId, input.modelId), actorContext });
      assertSelectedTakeDuration(input, this.videoCapabilities.resolve(input.providerId, input.modelId), referencePlan);
      const providerPrompt = renderProviderVideoPrompt(this.videoPacketCompiler, videoPacket, input, referencePlan);
      const preparedRequest = buildCinematicVideoRequest(input, project, shot, source, videoPacket, providerPrompt, referencePlan);
      const quote = await this.videoGenerationService.quote(
        preparedRequest,
        actorContext,
        buildCinematicWorkflow(project, scene, shot, null)
      );
      return {
        ...quote,
        usableRange: cinematicUsableRange(shot, videoPacket, input),
        referenceMode: referencePlan.mode,
        renderedPrompt: providerPrompt.prompt,
        promptBudget: providerPrompt.promptBudget,
        referenceSummary: referencePlan.references.map((reference, index) => ({
          imageNumber: index + 1, assetId: reference.assetId,
          purpose: reference.purpose || 'storyboard_opening',
          roleName: reference.roleName || null, lookName: reference.lookName || null,
          ...Object.fromEntries(['characterName', 'referenceSource', 'selectionScope', 'characterLookVersionId']
            .filter(key => reference[key] != null).map(key => [key, reference[key]])),
          previewUrl: reference.previewUrl || source?.imageUrl || null
        })),
        projectId: project.id,
        sceneId: scene.id,
        shotId: shot.id,
        shotVersion: shot.version || 1,
        sourceFingerprint: source?.sourceFingerprint || null,
        videoPacketFingerprint: videoPacket.packetFingerprint,
        promptStrategy: preparedRequest.promptStrategy,
        renderedPromptFingerprint: preparedRequest.renderedPromptFingerprint,
        approvedStoryboardAssetVersionId: source?.assetVersionId || null
      };
    } catch (error) {
      throw asCinematicError(error);
    }
  }

  async createVideoAttempt(projectId, sceneId, shotId, input, actorContext) {
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    const existingProject = await this.getProject(projectId, actorContext);
    const attemptId = deterministicCinematicAttemptId(actorContext.userId, existingProject.id, shotId, idempotencyKey);
    const existingAttempt = existingProject.generationAttempts.find(item => item.id === attemptId);
    if (existingAttempt?.generationJobId) {
      const task = await this.providerTaskRepository.findForActor(existingAttempt.generationJobId, actorContext);
      if (task) return { attemptId, task };
    }
    const { project, scene, shot, source, videoPacket } = await this.#getCurrentProduceSource(
      projectId, sceneId, shotId,
      existingAttempt ? { ...input, expectedVersion: existingProject.version } : input,
      actorContext
    );
    const referencePlan = await this.videoReferencePlanService.prepare({ project, scene, shot, source,
      mode: input.referenceMode, model: this.videoCapabilities.resolve(input.providerId, input.modelId), actorContext });
    assertSelectedTakeDuration(input, this.videoCapabilities.resolve(input.providerId, input.modelId), referencePlan);
    const providerPrompt = renderProviderVideoPrompt(this.videoPacketCompiler, videoPacket, input, referencePlan);
    const preparedRequest = buildCinematicVideoRequest(input, project, shot, source, videoPacket, providerPrompt, referencePlan);
    await this.repository.mutateForActor(project.id, actorContext, draft => {
      const replay = draft.generationAttempts.find(item => item.id === attemptId);
      if (replay) return draft;
      assertExpectedVersion(draft, input.expectedVersion);
      const located = findShot(draft, shot.id);
      if (!located || located.scene.id !== scene.id
        || (!['looks_only', 'text_only'].includes(referencePlan.mode)
          && located.shot.approvedStoryboardSource?.sourceFingerprint !== source?.sourceFingerprint)) {
        throw new CinematicError('cinematic_storyboard_source_changed', 'The approved Storyboard source changed before generation.', 409);
      }
      draft.generationAttempts.push({
        id: attemptId,
        operation: 'cinematic_draft_clip',
        commercialOperation: preparedRequest.commercialOperation,
        inputMode: preparedRequest.inputMode,
        sceneId: scene.id,
        shotId: shot.id,
        attemptNumber: draft.generationAttempts.filter(item => item.shotId === shot.id
          && item.operation === 'cinematic_draft_clip').length + 1,
        idempotencyKey,
        generationJobId: null,
        providerTaskId: null,
        quoteId: input.estimateId,
        reservationId: null,
        qualificationAuthorizationId: null,
        settlementStatus: null,
        developmentPocUnverified: false,
        developmentPocCredits: null,
        developmentPocWarningCode: null,
        outputAssetIds: [],
        approvedStoryboardAssetVersionId: source?.assetVersionId || null,
        sourceFingerprint: source?.sourceFingerprint || null,
        keyframeContractFingerprint: videoPacket.keyframeContractFingerprint,
        videoPacketFingerprint: videoPacket.packetFingerprint,
        videoPacketAuthorityFingerprint: fingerprintVideoPacketAuthority(videoPacket),
        promptStrategyId: providerPrompt.strategyId,
        promptStrategyVersion: providerPrompt.strategyVersion,
        renderedPromptFingerprint: providerPrompt.promptFingerprint,
        referencePlanFingerprint: preparedRequest.referencePlanFingerprint || null,
        referenceMode: referencePlan.mode,
        downstreamSourceStatus: 'current',
        usableRange: cinematicUsableRange(shot, videoPacket, input),
        status: 'preparing',
        reviewDecision: 'pending',
        createdAt: new Date().toISOString()
      });
      located.shot.videoReferenceMode = referencePlan.mode;
      if (!['looks_only', 'text_only'].includes(referencePlan.mode)) located.shot.lastFirstFrameMode = referencePlan.mode;
      draft.status = 'producing';
      draft.version += 1;
      return draft;
    });
    let task;
    try {
      task = await this.videoGenerationService.submit(
        {
          ...preparedRequest,
          idempotencyKey,
          estimateId: input.estimateId
        },
        actorContext,
        buildCinematicWorkflow(project, scene, shot, attemptId)
      );
    } catch (error) {
      await this.repository.mutateForActor(project.id, actorContext, draft => {
        const attempt = draft.generationAttempts.find(item => item.id === attemptId);
        if (attempt) {
          attempt.status = 'failed';
          attempt.failureCode = error?.code || 'cinematic_video_submit_failed';
        }
        draft.status = 'failed_recoverable';
        draft.version += 1;
        return draft;
      });
      throw asCinematicError(error);
    }
    await this.repository.mutateForActor(project.id, actorContext, draft => {
      const attempt = draft.generationAttempts.find(item => item.id === attemptId);
      if (!attempt) throw new CinematicError('cinematic_video_attempt_not_found', 'Video Attempt not found.', 404);
      attempt.generationJobId = task.id;
      attempt.providerTaskId = task.providerTaskId || null;
      attempt.reservationId = task.reservationId || null;
      attempt.qualificationAuthorizationId = task.qualificationAuthorizationId || null;
      attempt.developmentPocUnverified = task.developmentPocUnverified === true;
      attempt.developmentPocCredits = task.developmentPocCredits || null;
      attempt.developmentPocWarningCode = task.developmentPocWarningCode || null;
      attempt.quoteId = task.estimateId || input.estimateId;
      attempt.providerId = task.providerId;
      attempt.modelId = task.modelId;
      attempt.commercialOperation = task.commercialOperation || attempt.commercialOperation;
      attempt.inputMode = task.inputMode || attempt.inputMode;
      attempt.renderDurationMs = Math.round(Number(task.durationSeconds || input.durationSeconds || 0) * 1000);
      attempt.status = task.status;
      attempt.settlementStatus = task.billingStatus || null;
      if (task.outputAsset?.id) attempt.outputAssetIds = [task.outputAsset.id];
      if (['failed', 'reconciliation_required'].includes(task.status)) draft.status = 'failed_recoverable';
      draft.version += 1;
      return draft;
    });
    return { attemptId, task };
  }

  async prepareClipBundle(projectId, input, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    if (input.expectedVersion !== undefined) assertExpectedVersion(project, input.expectedVersion);
    const items = [], missing = [];
    for (const [sceneIndex, scene] of [...project.scenes].sort((a, b) => (a.orderKey || 0) - (b.orderKey || 0)).entries()) {
      const byId = new Map(scene.shots.map(shot => [shot.id, shot]));
      const ids = [...new Set([...(scene.shotOrder || []), ...[...scene.shots].sort((a, b) => (a.orderKey || 0) - (b.orderKey || 0)).map(shot => shot.id)])];
      const shots = ids.map(id => byId.get(id)).filter(Boolean);
      for (const [shotIndex, shot] of shots.entries()) {
        const takes = project.generationAttempts.filter(item => item.shotId === shot.id && ['cinematic_draft_clip', 'cinematic_final_clip', 'cinematic_motion_preview'].includes(item.operation));
        const attempt = takes.find(item => item.id === shot.approvedVideoAttemptId);
        const reason = !attempt ? 'no_selection'
          : ['packet_changed', 'source_changed'].includes(attempt.downstreamSourceStatus) ? 'source_changed'
          : attempt.downstreamSourceStatus === 'source_unavailable' || !attempt.outputAsset?.id ? 'source_unavailable'
          : attempt.status !== 'approved' ? 'not_ready' : null;
        if (reason) {
          missing.push({ sceneNumber: sceneIndex + 1, shotNumber: shotIndex + 1, sceneId: scene.id, shotId: shot.id, reason });
          continue;
        }
        items.push({ sceneNumber: sceneIndex + 1, shotNumber: shotIndex + 1, sceneId: scene.id, takeNumber: takes.indexOf(attempt) + 1,
          shotId: shot.id, attemptId: attempt.id, assetId: attempt.outputAsset.id,
          ...(attempt.usableRange ? { usableRange: structuredClone(attempt.usableRange), renderDurationMs: attempt.renderDurationMs || null } : {}) });
      }
    }
    const plan = await this.clipBundleService.prepare(items, actorContext, { allowUnavailable: true });
    missing.push(...(plan.missing || []));
    missing.sort((a, b) => a.sceneNumber - b.sceneNumber || a.shotNumber - b.shotNumber);
    const manifest = { projectId: project.id, projectVersion: project.version, missing,
      sizeBytes: plan.sizeBytes, clips: plan.files.map(({ filePath: _path, ...file }) => {
        const timing = items.find(item => item.attemptId === file.attemptId);
        return { ...file, ...(timing?.usableRange ? { usableRange: timing.usableRange, renderDurationMs: timing.renderDurationMs } : {}) };
      }) };
    return { plan, manifest };
  }

  async downloadClipBundle(projectId, input, actorContext, destination, onReady = () => {}) {
    if (!Number.isInteger(input.expectedVersion)) throw new CinematicError('cinematic_project_version_required', 'Refresh the clip list before downloading.');
    const { plan, manifest } = await this.prepareClipBundle(projectId, input, actorContext);
    if (!manifest.clips.length || (manifest.missing.length && input.allowPartial !== true)) throw new CinematicError('cinematic_clip_bundle_incomplete', 'Confirm downloading the ready subset of selected clips.', 409);
    onReady();
    this.clipBundleService.stream(plan, manifest, destination);
  }

  async approveVideoAttempt(projectId, sceneId, shotId, attemptId, input, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    const located = findShot(project, shotId);
    const attempt = project.generationAttempts.find(item => item.id === attemptId && item.shotId === shotId);
    if (!located || located.scene.id !== sceneId || !attempt) {
      throw new CinematicError('cinematic_video_attempt_not_found', 'Video Attempt not found.', 404);
    }
    let task;
    try {
      task = await this.videoGenerationService.getAndPoll(attempt.generationJobId, actorContext);
    } catch (error) {
      throw asCinematicError(error);
    }
    const settled = ['captured', 'qualification_no_charge'].includes(task.billingStatus);
    if (task.status !== 'completed' || !settled || !task.outputAsset) {
      throw new CinematicError('cinematic_video_attempt_not_ready', 'The Video Attempt is not completed and settled.', 409);
    }
    if (attempt.referenceMode && attempt.referenceMode !== 'storyboard_only') {
      const referencePlan = await this.videoReferencePlanService.prepare({ project, ...located,
        source: located.shot.approvedStoryboardSource, mode: attempt.referenceMode,
        model: null, actorContext, reviewExistingTake: true });
      if (fingerprintVideoReferencePlan(referencePlan.references, referencePlan.inputMode) !== attempt.referencePlanFingerprint) {
        throw new CinematicError('cinematic_video_source_stale', 'The selected Cast sheets changed after this Video Attempt.', 409);
      }
    }
    return this.seriesService.mutateWithCharacterProjection(projectId, actorContext, draft => {
      assertExpectedVersion(draft, input.expectedVersion);
      const current = findShot(draft, shotId);
      const target = draft.generationAttempts.find(item => item.id === attemptId && item.shotId === shotId);
      if (!current || current.scene.id !== sceneId || !target) {
        throw new CinematicError('cinematic_video_attempt_not_found', 'Video Attempt not found.', 404);
      }
      if ((!['looks_only', 'text_only'].includes(target.referenceMode)
          && target.sourceFingerprint !== current.shot.approvedStoryboardSource?.sourceFingerprint)
        || target.downstreamSourceStatus === 'source_changed') {
        throw new CinematicError('cinematic_video_source_stale', 'The Storyboard source changed after this Video Attempt.', 409);
      }
      const storyboardAttempt = (draft.generationAttempts || []).find(item => (
        item.id === current.shot.approvedStoryboardAttemptId
        && item.operation === 'cinematic_storyboard_still'
      )) || null;
      const currentPacket = this.videoPacketCompiler.compile({
        project: draft,
        scene: current.scene,
        shot: current.shot,
        approvedStoryboardSource: current.shot.approvedStoryboardSource,
        storyboardAttempt
      });
      const compatibility = assessCinematicTakeCompatibility({ project: draft, scene: current.scene, shot: current.shot,
        attempt: target, currentPacket, approvedStoryboardAttempt: storyboardAttempt });
      const durationOverride = compatibility === 'duration_override_available'
        ? describeCinematicDurationOverride({ project: draft, shot: current.shot, attempt: target, currentPacket }) : null;
      const confirmedOverride = input.manualOverride;
      if (compatibility !== 'ready' && !(durationOverride
        && confirmedOverride?.kind === 'planned_duration'
        && confirmedOverride.submittedDurationMs === durationOverride.submittedDurationMs
        && confirmedOverride.currentDurationMs === durationOverride.currentDurationMs)) {
        throw new CinematicError(
          durationOverride ? 'cinematic_video_manual_override_required' : 'cinematic_video_packet_stale',
          durationOverride ? 'Confirm the submitted and current Shot durations before using this Take.'
            : 'The Shot direction changed after this Video Attempt.',
          409
        );
      }
      if (compatibility === 'ready' && confirmedOverride) {
        throw new CinematicError('cinematic_video_manual_override_not_applicable', 'This Take does not require a duration override.', 400);
      }
      if (task.outputAsset.technicalProbe?.status !== 'passed') {
        throw new CinematicError(
          'cinematic_video_probe_required',
          'The Video Attempt has not passed technical media verification.',
          409
        );
      }
      for (const item of draft.generationAttempts) {
        if (item.shotId === shotId && item.operation === 'cinematic_draft_clip' && item.status === 'approved') {
          item.status = 'superseded';
          item.reviewDecision = 'superseded';
        }
      }
      target.status = 'approved';
      target.reviewDecision = 'approved';
      target.downstreamSourceStatus = 'current';
      if (durationOverride) target.approvalOverride = {
        ...durationOverride, approvedAt: new Date().toISOString(), approvedByUserId: actorContext.userId
      };
      target.outputAssetIds = [task.outputAsset.id || task.outputAsset.assetId || task.id];
      target.outputAsset = task.outputAsset;
      target.settlementStatus = task.billingStatus;
      target.renderDurationMs = Number(task.durationSeconds) > 0
        ? Math.round(Number(task.durationSeconds) * 1000)
        : Math.round(Number(target.renderDurationMs || current.shot.durationMs));
      target.videoSourceFingerprint = cinematicVideoSourceFingerprint(target);
      if (current.shot.approvedVideoAttemptId !== target.id) {
        for (const timeline of draft.timelineVersions || []) {
          for (const entry of timeline.entries || []) {
            if (entry.shotId !== shotId) continue;
            entry.downstreamSourceStatus = 'source_changed';
            timeline.status = 'stale';
            timeline.exportEligible = false;
          }
        }
      }
      const previousApprovedTakeId = current.shot.approvedVideoAttemptId;
      current.shot.approvedVideoAttemptId = target.id;
      current.shot.approvedVideoSourceFingerprint = target.sourceFingerprint;
      if (previousApprovedTakeId && previousApprovedTakeId !== target.id) {
        invalidateStoryboardFramesFromTake(draft, previousApprovedTakeId);
      }
      draft.status = 'review';
      draft.version += 1;
      return buildProduceContext(draft, current.scene, current.shot, this.videoPacketCompiler);
    });
  }

  async #getCurrentProduceSource(projectId, sceneId, shotId, input, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    assertExpectedVersion(project, input.expectedVersion);
    const located = findShot(project, shotId);
    if (!located || located.scene.id !== sceneId) {
      throw new CinematicError('cinematic_shot_not_found', 'Produce Shot not found.', 404);
    }
    const mode = cinematicVideoReferenceMode(input.referenceMode);
    const policyModel = this.videoCapabilities.resolve(input.providerId, input.modelId);
    const compositionReference = mode === 'storyboard_and_looks'
      && normalizeStoryboardRenderStyle(located.shot.approvedStoryboardSource?.storyboardRenderStyle);
    const policyMode = policyModel?.firstFrameEnabled === false && !compositionReference
      ? (resolveShotCastIds(located.scene, located.shot).length ? 'looks_only' : 'text_only') : null;
    if (located.shot.videoReferenceMode && mode !== located.shot.videoReferenceMode && mode !== policyMode) {
      throw new CinematicError('cinematic_video_reference_mode_changed', 'The Shot reference mode changed. Refresh the quote.', 409);
    }
    const source = ['looks_only', 'text_only'].includes(mode) ? null : located.shot.approvedStoryboardSource;
    if (!source && !['looks_only', 'text_only'].includes(mode)) throw new CinematicError('cinematic_storyboard_source_required', 'Approve a Storyboard source before generating video.', 409);
    if (Number(input.expectedShotVersion) !== Number(located.shot.version || 1)
      || String(input.sourceFingerprint || '') !== (source?.sourceFingerprint || '')) {
      throw new CinematicError('cinematic_storyboard_source_changed', 'The approved Storyboard source changed before generation.', 409);
    }
    const storyboardAttempt = (project.generationAttempts || []).find(item => (
      item.id === located.shot.approvedStoryboardAttemptId
      && item.operation === 'cinematic_storyboard_still'
    )) || null;
    const videoPacket = this.videoPacketCompiler.compile({
      project,
      scene: located.scene,
      shot: located.shot,
      approvedStoryboardSource: source,
      storyboardAttempt,
      referenceMode: mode
    });
    const blockingFinding = videoPacket.findings.find(finding => finding.severity === 'blocking');
    if (blockingFinding) {
      throw new CinematicError(
        blockingFinding.code,
        'The approved Storyboard source no longer matches the current video handoff.',
        409,
        { fieldPath: blockingFinding.fieldPath }
      );
    }
    if (String(input.videoPacketFingerprint || '') !== videoPacket.packetFingerprint) {
      throw new CinematicError(
        'cinematic_video_packet_changed',
        'The Shot video packet changed before pricing or generation.',
        409,
        { currentVideoPacketFingerprint: videoPacket.packetFingerprint }
      );
    }
    if (String(input.prompt || '').trim() !== videoPacket.providerIndependentPrompt) {
      throw new CinematicError(
        'cinematic_video_prompt_authority_mismatch',
        'The submitted video prompt does not match the current server video packet.',
        409
      );
    }
    return { project, scene: located.scene, shot: located.shot, source, videoPacket };
  }

  createSimpleScene(projectId, input, actorContext) {
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertEditable(project);
      if ((project.commandReceipts || []).some(receipt => receipt.operation === 'create_simple_scene'
        && receipt.idempotencyKey === idempotencyKey)) return project;
      assertExpectedVersion(project, input.expectedVersion);
      if (project.scenes.length >= 24) throw new CinematicError('cinematic_scene_limit', 'A Project supports at most 24 Scenes.');
      const scene = createManualStoryboardScene(project, createPrefixedId);
      project.scenes.push(scene);
      project.commandReceipts ||= [];
      project.commandReceipts.push({ operation: 'create_simple_scene', idempotencyKey, sceneId: scene.id });
      project.version += 1;
      return project;
    });
  }

  saveManualStoryboard(projectId, sceneId, shotId, input, actorContext) {
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const { scene, shot } = requireEditableShot(project, sceneId, shotId, input.expectedShotVersion);
      const next = normalizeManualStoryboard(input, project, CinematicError);
      const previousPrompt = extractAuthorDirection(shot.prompt) || shot.visibleMoment || '';
      const imageChanged = previousPrompt.trim() !== next.prompt.trim()
        || JSON.stringify(resolveShotCastIds(scene, shot)) !== JSON.stringify(next.castAssignmentIds)
        || JSON.stringify(resolveShotLookIds(scene, shot)) !== JSON.stringify(next.wardrobeLookIds);
      if (!imageChanged) next.prompt = shot.prompt;
      if (Object.entries(next).every(([key, value]) => JSON.stringify(value) === JSON.stringify(shot[key]))) return project;
      shot.manualStillAuthority = imageChanged || (shot.manualStoryboard === true && shot.manualStillAuthority !== false);
      Object.assign(shot, next);
      shot.version += 1;
      if (imageChanged) {
        shot.storyboardStatus = 'draft';
        if (shot.approvedStoryboardSource) markSourceChanged(project, shot, shot.approvedStoryboardSource.sourceFingerprint);
      }
      markVideoPacketChanged(project, shot);
      scene.castAssignmentIds = [...new Set([...scene.castAssignmentIds, ...next.castAssignmentIds])];
      if (next.castAssignmentIds.length && scene.castMode === 'none') scene.castMode = 'selected';
      scene.wardrobeLookIds = [...new Set([...(scene.wardrobeLookIds || []), ...next.wardrobeLookIds])];
      scene.durationMs = scene.shots.reduce((total, item) => total + item.durationMs, 0);
      if (scene.shots.length === 1) scene.title = next.title;
      project.version += 1;
      return project;
    });
  }

  updateStoryboardSettings(projectId, sceneId, shotId, input, actorContext) {
    if (input.storyboardFacialTreatment !== undefined && !['blank', 'white_previs'].includes(input.storyboardFacialTreatment)) throw new CinematicError('cinematic_storyboard_settings_invalid', 'Unknown facial treatment.');
    if (typeof input.storyboardFaceless !== 'boolean') throw new CinematicError('cinematic_storyboard_settings_invalid', 'Faceless must be a boolean.');
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const { shot } = requireEditableShot(project, sceneId, shotId, input.expectedShotVersion);
      const treatment = input.storyboardFacialTreatment ?? shot.storyboardFacialTreatment ?? 'blank';
      if ((shot.storyboardFaceless === true) === input.storyboardFaceless && (shot.storyboardFacialTreatment || 'blank') === treatment) return project;
      // Generation preference only: approved sources and all existing Takes stay authoritative.
      shot.storyboardFaceless = input.storyboardFaceless;
      shot.storyboardFacialTreatment = treatment;
      project.version += 1;
      return project;
    });
  }

  updateShotDirection(projectId, sceneId, shotId, input, actorContext) {
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const located = findShot(project, shotId);
      if (!located || located.scene.id !== sceneId) {
        throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
      }
      const { scene, shot } = located;
      if (Number(input.expectedShotVersion) !== Number(shot.version || 1)) {
        throw new CinematicError('cinematic_shot_version_conflict', 'The Shot changed in another session.', 409, {
          currentShotVersion: shot.version || 1
        });
      }
      const next = normalizeShotDirection(input, shot);
      const changed = SHOT_DIRECTION_FIELDS.some(field => next[field] !== shot[field]);
      if (!changed) return project;
      const previousSource = shot.approvedStoryboardSource || null;
      Object.assign(shot, next);
      shot.version = Number(shot.version || 1) + 1;
      shot.storyboardStatus = 'draft';
      if (previousSource) markSourceChanged(project, shot, previousSource.sourceFingerprint);
      markVideoPacketChanged(project, shot);
      scene.durationMs = scene.shots.reduce((total, item) => total + item.durationMs, 0);
      project.status = 'planned';
      project.version += 1;
      return project;
    });
  }

  updateShotMotionDirection(projectId, sceneId, shotId, input, actorContext) {
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const located = findShot(project, shotId);
      if (!located || located.scene.id !== sceneId) {
        throw new CinematicError('cinematic_shot_not_found', 'Produce Shot not found.', 404);
      }
      const { shot } = located;
      if (Number(input.expectedShotVersion) !== Number(shot.version || 1)) {
        throw new CinematicError('cinematic_shot_version_conflict', 'The Shot changed in another session.', 409, {
          currentShotVersion: shot.version || 1
        });
      }
      const additionalMotionDirection = normalizeAdditionalMotionDirection(input.additionalMotionDirection);
      if (additionalMotionDirection === String(shot.additionalMotionDirection || '')) return project;
      shot.additionalMotionDirection = additionalMotionDirection;
      shot.version = Number(shot.version || 1) + 1;
      markVideoPacketChanged(project, shot);
      project.version += 1;
      return project;
    });
  }

  async updateShotVideoReferences(projectId, sceneId, shotId, input, actorContext) {
    const mode = cinematicVideoReferenceMode(input.referenceMode);
    const snapshot = await this.getProject(projectId, actorContext);
    const terminalTasks = new Set();
    // Attempt projections can lag polling; the durable task owns terminal status.
    for (const attempt of snapshot.generationAttempts || []) {
      if (attempt.shotId !== shotId || attempt.operation !== 'cinematic_draft_clip'
        || !attempt.generationJobId || !isActiveVideoAttempt(attempt)) continue;
      const task = await this.providerTaskRepository.findForActor(attempt.generationJobId, actorContext);
      if (['completed', 'failed', 'cancelled', 'expired'].includes(task?.status)) terminalTasks.add(attempt.id);
    }
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const located = findShot(project, shotId);
      if (!located || located.scene.id !== sceneId) throw new CinematicError('cinematic_shot_not_found', 'Shot not found.', 404);
      const { shot } = located;
      if (Number(input.expectedShotVersion) !== Number(shot.version || 1)) {
        throw new CinematicError('cinematic_shot_version_conflict', 'The Shot changed in another session.', 409);
      }
      if ((project.generationAttempts || []).some(attempt => attempt.shotId === shotId
        && attempt.operation === 'cinematic_draft_clip'
        && isActiveVideoAttempt(attempt) && !terminalTasks.has(attempt.id))) {
        throw new CinematicError('cinematic_video_attempt_active', 'Wait for the active Video Attempt before changing references.', 409);
      }
      if (shot.videoReferenceMode === mode) return project;
      shot.lastFirstFrameMode = ['looks_only', 'text_only'].includes(mode)
        ? (shot.videoReferenceMode && !['looks_only', 'text_only'].includes(shot.videoReferenceMode) ? shot.videoReferenceMode : shot.lastFirstFrameMode || 'storyboard_only')
        : mode;
      shot.videoReferenceMode = mode;
      markVideoPacketChanged(project, shot);
      project.version += 1;
      return project;
    });
  }

  async reorderSceneShots(projectId, sceneId, input, actorContext) {
    await this.seriesService.mutateWithCharacterProjection(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const scene = project.scenes.find(item => item.id === sceneId);
      if (!scene) throw new CinematicError('cinematic_scene_not_found', 'Storyboard Scene not found.', 404);
      const touched = [scene];
      if (Object.hasOwn(input, 'removeShotId')) {
        if (input.move !== undefined || input.shotIds !== undefined) {
          throw new CinematicError('cinematic_shot_order_invalid', 'Choose a single Shot action.');
        }
        const shot = scene.shots.find(item => item.id === input.removeShotId);
        if (!shot) throw new CinematicError('cinematic_shot_not_found', 'Shot not found in this Scene.', 404);
        if (hasProductionEvidence(project, shot) || project.timelineVersions?.some(timeline => timeline.entries?.some(entry => entry.shotId === shot.id))) {
          throw new CinematicError('cinematic_shot_in_use', 'This shot is linked to a generation or timeline and cannot be deleted.', 409);
        }
        scene.shots = scene.shots.filter(item => item.id !== shot.id).sort((a,b) => a.orderKey - b.orderKey);
      } else if (input.move) {
        const ordered = [...project.scenes].sort((a, b) => a.orderKey - b.orderKey);
        const destination = ordered.find(item => item.id === input.move.destinationSceneId);
        const distance = destination ? ordered.indexOf(destination) - ordered.indexOf(scene) : 0;
        if (Math.abs(distance) !== 1 || input.shotIds !== undefined) {
          throw new CinematicError('cinematic_shot_order_invalid', 'Choose the previous or next Scene.');
        }
        const shot = scene.shots.find(item => item.id === input.move.shotId);
        if (!shot) throw new CinematicError('cinematic_shot_not_found', 'Shot not found in this Scene.', 404);
        if (destination.shots.length >= cinematicWorkflowPolicy.authoring.generatedShotMaximumPerScene) {
          throw new CinematicError('cinematic_shot_limit', 'The destination Scene has reached its Shot limit.', 409);
        }
        const cast = resolveShotCastIds(scene, shot);
        const looksFor = (parent, item) => {
          const visible = new Set(resolveShotCastIds(parent, item));
          const allowed = new Set(project.castAssignments.filter(member => visible.has(member.id))
            .flatMap(member => (member.looks || []).map(look => look.id)));
          return resolveShotLookIds(parent, item).filter(id => allowed.has(id));
        };
        shot.wardrobeLookIds = looksFor(scene, shot);
        shot.inheritSceneLooks = false;
        shot.castAssignmentIds = cast;
        shot.castMode = cast.length ? 'selected' : 'none';
        const requiredCast = [...cast, ...(shot.speakerBindings || []).map(item => item.castAssignmentId)];
        const currentCast = destination.castMode === 'none' ? [] : destination.castAssignmentIds || [];
        const currentLooks = destination.wardrobeLookIds || [];
        if (shot.wardrobeLookIds.some(id => !currentLooks.includes(id))) {
          for (const other of destination.shots) {
            if (!other.wardrobeLookIds?.length && !other.manualStoryboard && other.inheritSceneLooks !== false) {
              other.wardrobeLookIds = looksFor(destination, other);
              other.inheritSceneLooks = false;
            }
          }
          destination.wardrobeLookIds = [...new Set([...currentLooks, ...shot.wardrobeLookIds])];
        }
        if (requiredCast.some(id => !currentCast.includes(id))) {
          // A new Scene member must not appear in existing Shots through inheritance.
          for (const other of destination.shots) {
            const existing = resolveShotCastIds(destination, other);
            other.castAssignmentIds = existing;
            other.castMode = existing.length ? 'selected' : 'none';
          }
          destination.castAssignmentIds = [...new Set([...currentCast, ...requiredCast])];
          destination.castMode = 'selected';
        }
        scene.shots = scene.shots.filter(item => item.id !== shot.id).sort((a,b) => a.orderKey - b.orderKey);
        destination.shots.sort((a,b) => a.orderKey - b.orderKey);
        if (distance > 0) destination.shots.unshift(shot);
        else destination.shots.push(shot);
        shot.version = Number(shot.version || 1) + 1;
        shot.shotPlanningStatus = 'review_required';
        markVideoPacketChanged(project, shot);
        touched.push(destination);
      } else {
        const requested = input.shotIds;
        const byId = new Map(scene.shots.map(shot => [shot.id, shot]));
        if (!Array.isArray(requested) || requested.length !== byId.size ||
          new Set(requested).size !== byId.size || requested.some(id => !byId.has(id))) {
          throw new CinematicError('cinematic_shot_order_invalid', 'Shot order must contain every Scene Shot exactly once.');
        }
        scene.shots = requested.map(id => byId.get(id));
      }
      for (const updated of touched) {
        updated.shots.forEach((shot, index) => { shot.orderKey = index + 1; });
        updated.shotOrder = updated.shots.map(shot => shot.id);
        updated.version = Number(updated.version || 1) + 1;
        updated.durationMs = updated.shots.reduce((total, shot) => total + shot.durationMs, 0);
      }
      // The first Shot of a following Scene may also depend on the previous Scene's final frame.
      for (const current of project.scenes) {
        for (const candidate of current.shots) {
          const origin = previousVideoOrigin(candidate.approvedStoryboardSource);
          if (origin && origin.shotId !== previousVideoFrameEligibility(project, current, candidate).shot?.id) {
            invalidateStoryboardFrameShot(project, candidate);
          }
        }
      }
      project.version += 1;
      return project;
    });
    return this.getProject(projectId, actorContext);
  }

  saveTimeline(projectId, input, actorContext) {
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, input.expectedVersion);
      assertEditable(project);
      const timeline = this.timelineCompiler.compile(input, project, { createId: createPrefixedId });
      project.timelineVersions.forEach(version => {
        if (version.status === 'active') version.status = 'superseded';
      });
      project.timelineVersions.push(timeline);
      project.activeTimelineVersionId = timeline.id;
      // An incomplete edit timeline is normal authoring state, not a runtime failure.
      project.status = 'review';
      project.version += 1;
      return project;
    });
  }

  async getExportManifest(projectId, actorContext) {
    const project = await this.getProject(projectId, actorContext);
    const timeline = project.timelineVersions.find(item => item.id === project.activeTimelineVersionId);
    if (!timeline) throw new CinematicError('cinematic_timeline_required', 'An active Timeline is required.', 409);
    const readiness = this.timelineCompiler.reconcile(project, timeline);
    if (!readiness.exportEligible) {
      throw new CinematicError('cinematic_export_sources_incomplete', 'Every Timeline entry requires a current approved video source.', 409, {
        blockingEntries: readiness.entries.filter(entry => entry.downstreamSourceStatus !== 'current').map(entry => entry.shotId)
      });
    }
    return {
      exportId: createPrefixedId('cineexport'),
      projectId: project.id,
      projectVersion: project.version,
      timelineVersionId: readiness.id,
      timelineFingerprint: readiness.timelineFingerprint,
      aspectRatio: project.aspectRatio,
      durationMs: readiness.durationMs,
      targetDurationMs: readiness.targetDurationMs,
      durationDeltaMs: readiness.durationDeltaMs,
      entries: structuredClone(readiness.entries),
      assemblyStatus: 'qualification_blocked',
      blockingReason: 'cinematic_final_assembly_not_qualified',
      createdAt: new Date().toISOString()
    };
  }

  listOperationalProjects(query, actorContext) {
    this.backofficePolicy.assertCanAccessBackoffice(actorContext);
    return this.repository.searchOperational(query);
  }

  async getOperationalProject(projectId, actorContext) {
    this.backofficePolicy.assertCanAccessBackoffice(actorContext);
    const project = await this.repository.findOperational(projectId);
    if (!project) throw new CinematicError('cinematic_project_not_found', 'Cinematic Project not found.', 404);
    return sanitizeOperationalProject(project);
  }

  listOperationalVideoTasks(query, actorContext) {
    this.backofficePolicy.assertCanAccessBackoffice(actorContext);
    return this.providerTaskRepository.listOperationalPage(query);
  }

  getOperationalVideoCapabilities(actorContext) {
    this.backofficePolicy.assertCanAccessBackoffice(actorContext);
    return this.videoCapabilities.getPublicCatalog({
      includeResearch: true,
      workflow: 'cinematic.produce_video'
    });
  }

  archiveProject(projectId, expectedVersion, actorContext) {
    return this.repository.mutateForActor(projectId, actorContext, project => {
      assertExpectedVersion(project, expectedVersion);
      project.status = 'archived';
      project.archivedAt = new Date().toISOString();
      project.version += 1;
      return { success: true, projectId };
    });
  }
}

function scenePromptContext(scene, selected, language) {
  const ids = new Set(selected.map(shot=>shot.id));
  const ordered = [...scene.shots].sort((a,b)=>a.orderKey-b.orderKey);
  return {
    reviewLanguage:language === 'en' ? 'English' : 'Thai',
    scene:{opening:scene.entryState,focus:scene.objective,ending:scene.exitState,story:scene.synopsis,
      light:scene.lighting,sound:scene.audioIntent,blockingMap:scene.blockingMap},
    sequence:ordered.map((shot,index)=>({position:index+1,selected:ids.has(shot.id),title:shot.title,
      opening:shot.continuityEntry,ending:shot.continuityExit,cameraDirectionNotes:shot.cameraDirectionNotes})),
    selectedTiming:selected.map(({id,startMs,endMs}) => {
      const index = ordered.findIndex(shot => shot.id === id);
      return {position:index + 1,startMs:startMs ?? 0,endMs:endMs ?? ordered[index]?.durationMs};
    })
  };
}

function shotPlanningEnvironmentKey(scene) {
  const source = scene.environmentReferenceEnabled !== false && scene.approvedEnvironmentSource;
  return crypto.createHash('sha256').update(JSON.stringify([
    scene.environmentPrompt || '', source?.assetId || null, source?.contentHash || null,
    ...(source && sceneEnvironmentSources(scene).length > 1 ? [sceneEnvironmentSources(scene).map(({assetId, contentHash, location, description}) => [assetId, contentHash, location, description])] : []),
    ...(source?.description ? [source.description] : []),
    ...(source?.location && source.location !== (scene.location || scene.title) ? [source.location] : []),
    ...(scene.blockingMap ? [scene.blockingMap] : [])
  ])).digest('hex');
}

function canonBatch(project, chapters) {
  const baseline = project.syncedEpisodeDigests || {};
  const digests = Object.fromEntries(chapters.map(chapter => [chapter.id, characterSourcesKey(chapter)]));
  return {digests, changed:chapters.filter(chapter => baseline[chapter.id] !== digests[chapter.id]),
    key:characterSourcesKey([project.activeFullStoryVersionId,project.confirmedFullStoryVersionId,digests])};
}

function characterSourcesKey(sources) {
  return crypto.createHash('sha256').update(JSON.stringify(sources)).digest('hex');
}

function writingRequest(payload) {
  const { writingQuoteId: _quoteId, ...input } = payload.input || {};
  return { operation: payload.operation, input,
    sceneId: payload.sceneId || null, assignmentId: payload.assignmentId || null };
}

function hasCurrentApprovedStoryPlan(project) {
  const active = (project.storyPlanVersions || []).find(version => version.id === project.activeStoryPlanVersionId);
  return Boolean(active && active.status === 'approved' && active.storySourceVersionId === project.activeStorySourceVersionId);
}

function requireEditableShot(project, sceneId, shotId, expectedShotVersion) {
  const located = findShot(project, shotId);
  if (!located || located.scene.id !== sceneId) throw new CinematicError('cinematic_shot_not_found', 'Storyboard Shot not found.', 404);
  if (Number(expectedShotVersion) !== Number(located.shot.version || 1)) {
    throw new CinematicError('cinematic_shot_version_conflict', 'The Shot changed in another session.', 409);
  }
  return located;
}

function assertCharacterReferences(packet) {
  if (packet.missingCharacters?.length) throw new CinematicError('cinematic_character_reference_required',
    `Add a reference image in Characters for: ${packet.missingCharacters.join(', ')}.`, 400, {names:packet.missingCharacters});
}

function publicationText(value, limit) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
}

function validPublicationScene(project, sceneId) {
  return !sceneId || project.scenes?.some(scene => scene.id === sceneId);
}

function publicationSource(project) {
  const revision = project.chapterVersions?.find(item => item.id === project.activeChapterVersionId);
  const story = revision?.story || project.chapterStory || '';
  const sourceRevisionId = story.trim() ? revision?.id || crypto.createHash('sha256').update(story).digest('hex') : '';
  return {story, sourceRevisionId};
}

function publicationView(project) {
  return {version:project.version,sourceRevisionId:publicationSource(project).sourceRevisionId,
    publication:{cover:project.episodePublication?.cover || null,copy:{...project.episodePublication?.copy}}};
}

function publicationWritingInput(project,input) {
  const source = publicationSource(project);
  if (!source.sourceRevisionId) throw new CinematicError('cinematic_episode_script_required','Save an episode script first.',409);
  if (!['cover','facebook','tiktok'].includes(input.kind) || !publicationText(input.language,80) ||
      !validPublicationScene(project,input.sceneId) || (input.instruction && !publicationText(input.instruction,2000)))
    throw new CinematicError('cinematic_episode_publication_invalid','Review the publication settings.');
  const references = input.references || [];
  if (!Array.isArray(references) || references.length > 32 || !references.every(ref => ref && publicationText(ref.role,100) && publicationText(ref.label,500)))
    throw new CinematicError('cinematic_episode_publication_invalid','Review the reference list.');
  const scene = project.scenes?.find(item => item.id === input.sceneId);
  return {...source, title:project.chapterTitle || project.title,
    episodeNumber:project.seriesMembership?.chapterNumber ?? project.chapterOrigin?.chapterNumber ?? project.setup?.startingEpisode ?? 1,
    kind:input.kind,language:input.language,instruction:input.instruction || '', references:references.map(({role,label})=>({role,label})),
    direction:project.setup?.storyDirection, scene:scene && {title:scene.title,setting:scene.setting,synopsis:scene.synopsis}};
}

export class CinematicError extends Error {
  constructor(code, message, statusCode = 400, details = null) {
    super(message);
    this.name = 'CinematicError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

function normalizeFullStoryText(value) {
  const content = String(value || '').trim();
  if (!content || content.length > cinematicWorkflowPolicy.authoring.fullStoryMaximumCharacters) {
    throw new CinematicError(
      'cinematic_full_story_invalid',
      `Full Story is required and must not exceed ${cinematicWorkflowPolicy.authoring.fullStoryMaximumCharacters} characters.`
    );
  }
  return content;
}

function normalizeFullStoryInstruction(value) {
  const instruction = String(value || '').trim();
  if (instruction.length > cinematicWorkflowPolicy.authoring.fullStoryInstructionMaximumCharacters) {
    throw new CinematicError('cinematic_full_story_instruction_invalid', 'Full Story revision instruction is too long.');
  }
  return instruction;
}

function rotateFullStoryHistory(project) {
  const keepPrevious = cinematicWorkflowPolicy.authoring.storyRevisionHistoryLimit;
  const activeId = project.activeFullStoryVersionId;
  const confirmedId = project.confirmedFullStoryVersionId;
  const previous = project.fullStoryVersions
    .filter(item => item.id !== activeId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const retainedPrevious = [];
  if (confirmedId && previous.some(item => item.id === confirmedId)) retainedPrevious.push(confirmedId);
  for (const item of previous) {
    if (retainedPrevious.length >= keepPrevious) break;
    if (!retainedPrevious.includes(item.id)) retainedPrevious.push(item.id);
  }
  const retained = new Set([activeId, ...retainedPrevious].filter(Boolean));
  project.fullStoryVersions = project.fullStoryVersions.filter(item => retained.has(item.id));
}

function plannedChapterSequence(setup = {}) {
  const maximum = cinematicWorkflowPolicy.projectCreation.maximumChapterCount;
  if (setup.format !== 'mini-series') return [{ seasonNumber: 1, chapterNumber: 1 }];
  const perSeason = setup.seasonEnabled
    ? (Array.isArray(setup.chaptersPerSeason) ? setup.chaptersPerSeason : [setup.chapterCount || 1])
    : [setup.chapterCount || 1];
  const result = [];
  for (const [seasonIndex, countValue] of perSeason.entries()) {
    const count = Math.max(1, Number(countValue) || 1);
    for (let chapterIndex = 0; chapterIndex < count && result.length < maximum; chapterIndex += 1) {
      result.push({ seasonNumber: seasonIndex + 1, chapterNumber: chapterIndex + (seasonIndex === 0 ? setup.startingEpisode ?? 1 : 1) });
    }
  }
  return result.length ? result : [{ seasonNumber: 1, chapterNumber: 1 }];
}

function normalizeSetup(input = {}, { allowEmptyStory = false } = {}) {
  const title = String(input.title ?? input.projectName ?? '').trim();
  const storyBrief = String(input.storyBrief ?? '').trim();
  const creativeDirection = String(input.creativeDirection ?? '').trim();
  const videoDirection = String(input.videoDirection ?? '').trim();
  if (videoDirection.length > cinematicWorkflowPolicy.authoring.projectVideoDirectionMaximumCharacters) {
    throw new CinematicError('cinematic_video_direction_invalid', 'Project video direction exceeds the configured limit.', 400);
  }
  const durationSeconds = Number(input.durationSeconds);
  const seasonEnabled = input.format === 'mini-series' && input.seasonEnabled === true;
  const maximumSeasonCount = cinematicWorkflowPolicy.projectCreation.maximumSeasonCount;
  const maximumChapterCount = cinematicWorkflowPolicy.projectCreation.maximumChapterCount;
  const seasonCount = seasonEnabled ? Math.max(1, Math.min(maximumSeasonCount, Number(input.seasonCount) || 1)) : 1;
  const startingEpisode = input.startingEpisode ?? 1;
  const requestedEpisodeCount = input.format === 'mini-series' ? input.requestedEpisodeCount : undefined;
  if (requestedEpisodeCount !== undefined && (!Number.isInteger(requestedEpisodeCount) || requestedEpisodeCount < 1 ||
      requestedEpisodeCount > Math.min(maximumChapterCount,cinematicWorkflowPolicy.authoring.generatedChapterMaximum))) {
    throw new CinematicError('cinematic_chapter_target_invalid','Requested episode count is outside the supported range.',400);
  }
  const priorEpisodeSummary = String(input.priorEpisodeSummary ?? '').trim();
  if (!Number.isSafeInteger(startingEpisode) || startingEpisode < 0 || startingEpisode > Number.MAX_SAFE_INTEGER - maximumChapterCount) {
    throw new CinematicError('cinematic_chapter_target_invalid', 'Enter a valid non-negative whole starting episode number.', 400);
  }
  const summaryLimit = storyAuthoringConfiguration.limits.priorEpisodeSummary;
  if (priorEpisodeSummary.length > summaryLimit) {
    throw new CinematicError('cinematic_prior_episode_summary_too_long', `Previous episode summary exceeds ${summaryLimit} characters.`, 400);
  }
  const requestedPerSeason = Array.isArray(input.chaptersPerSeason) ? input.chaptersPerSeason : [];
  const chaptersPerSeason = Array.from({ length: seasonCount }, (_, index) => Math.max(1, Math.min(
    maximumChapterCount,
    Number(requestedPerSeason[index]) || (index === 0 ? Number(input.chapterCount) || 1 : 1)
  )));
  const chapterCount = input.format === 'short-film' ? 1 : seasonEnabled
    ? chaptersPerSeason.reduce((sum, value) => sum + value, 0)
    : requestedEpisodeCount ?? Math.max(1, Math.min(maximumChapterCount, Number(input.chapterCount) || 1));
  if (chapterCount > maximumChapterCount) throw new CinematicError('cinematic_chapter_target_invalid', `A Project supports at most ${maximumChapterCount} planned Chapters.`);
  if (!title || title.length > 120) throw new CinematicError('cinematic_title_invalid', 'Project title is required and must not exceed 120 characters.');
  if ((!allowEmptyStory && !storyBrief) || storyBrief.length > storyAuthoringConfiguration.limits.storyBrief) throw new CinematicError('cinematic_story_brief_invalid', `Story brief is required and must not exceed ${storyAuthoringConfiguration.limits.storyBrief} characters.`);
  if (creativeDirection.length > storyAuthoringConfiguration.limits.creativeDirection) throw new CinematicError('cinematic_creative_direction_invalid', `Creative direction must not exceed ${storyAuthoringConfiguration.limits.creativeDirection} characters.`);
  if (!DURATIONS.has(durationSeconds)) {
    throw new CinematicError(
      'cinematic_duration_invalid',
      `Chapter duration must be one of: ${[...DURATIONS].join(', ')} seconds.`
    );
  }
  const castPlanningMode = pick(input.castPlanningMode, ['ai-recommended', 'solo', 'duo', 'manual'], 'ai-recommended');
  const storyPreparation = input.creationIntent === 'prepare-story' && input.storyPreparation
    ? normalizeStoryPreparation(input.storyPreparation)
    : null;
  return {
    title,
    format: pick(input.format, ['short-film', 'mini-series'], 'short-film'),
    aspectRatio: pick(input.aspectRatio, ['9:16', '16:9', '1:1'], '9:16'),
    platform: pick(input.platform, ['tiktok', 'youtube-shorts', 'reels', 'multi-platform'], 'tiktok'),
    durationSeconds,
    seasonEnabled,
    seasonCount,
    chapterCount,
    chaptersPerSeason: seasonEnabled ? chaptersPerSeason : [chapterCount],
    ...(input.format === 'mini-series' ? { startingEpisode, priorEpisodeSummary } : {}),
    ...(requestedEpisodeCount !== undefined ? {requestedEpisodeCount} : {}),
    storyBrief,
    storyBriefImport: normalizeBriefImport(input.storyBriefImport),
    videoDirection,
    creativeDirection,
    ...normalizeStoryIntent(input),
    endingIntent: pick(input.endingIntent, ['resolved', 'hopeful', 'twist', 'cliffhanger'], 'resolved'),
    mode: pick(input.mode, ['simple', 'advanced'], 'simple'),
    castPlanningMode,
    storyRoleSlots: normalizeStoryRoleSlots(input.storyRoleSlots, castPlanningMode),
    ...(storyPreparation ? { storyPreparation } : {})
  };
}

function normalizeStoryPreparation(value) {
  const enhancementId = String(value?.enhancementId || '').trim();
  const provider = String(value?.provenance?.provider || '').trim();
  const model = String(value?.provenance?.model || '').trim();
  const responseId = value?.provenance?.responseId === null
    ? null
    : String(value?.provenance?.responseId || '').trim();
  if (!enhancementId || enhancementId.length > 160
    || !provider || provider.length > 120
    || !model || model.length > 160
    || (responseId !== null && (!responseId || responseId.length > 240))
    || value?.billingStatus !== 'qualification_no_charge') {
    throw new CinematicError(
      'cinematic_story_preparation_invalid',
      'Story preparation context is invalid.'
    );
  }
  return {
    enhancementId,
    provenance: { provider, model, responseId },
    billingStatus: 'qualification_no_charge'
  };
}

function normalizeStoryRoleSlots(value, mode) {
  const supplied = Array.isArray(value) ? value.slice(0, 4) : [];
  const normalized = supplied.map((role, index) => ({
    id: String(role?.id || `role_${index + 1}`).trim().slice(0, 80),
    label: String(role?.label || `Role ${index + 1}`).trim().slice(0, 80),
    importance: role?.importance === 'optional' ? 'optional' : 'required',
    storyFunction: String(role?.storyFunction || '').trim().slice(0, 240),
    relationshipHint: String(role?.relationshipHint || '').trim().slice(0, 160),
    objective: String(role?.objective || '').trim().slice(0, 240),
    emotionalArc: String(role?.emotionalArc || '').trim().slice(0, 240),
    personalityTraits: (Array.isArray(role?.personalityTraits) ? role.personalityTraits : []).slice(0, 6).map(value => String(value).trim().slice(0, 80)).filter(Boolean),
    performanceDirection: String(role?.performanceDirection || '').trim().slice(0, 320)
  })).filter(role => role.id && role.label);
  if (normalized.length) return normalized;
  if (mode === 'solo') return [emptyStoryRole('role_lead', 'Lead')];
  if (mode === 'duo') return [
    emptyStoryRole('role_lead', 'Lead'),
    emptyStoryRole('role_second', 'Second Character')
  ];
  return [];
}

function emptyStoryRole(id, label) {
  return {
    id, label, importance: 'required', storyFunction: '', relationshipHint: '',
    objective: '', emotionalArc: '', personalityTraits: [], performanceDirection: ''
  };
}

function preserveOmittedCastFields(normalized, existing, input) {
  for (const field of [
    'objective', 'motivation', 'pressure', 'personalityTraits', 'emotionalBaseline',
    'dialogueStyle', 'performanceDirection', 'apparentAgeRange', 'portraitUrl',
    'looks', 'active', 'storyRoleSlotId'
  ]) {
    if (!Object.hasOwn(input, field)) normalized[field] = structuredClone(existing[field]);
  }
}

function castSourceKey(assignment) {
  return assignment.sourceType === 'generated_sheet'
    ? `generated:${assignment.generatedSheet?.generationId}`
    : assignment.sourceType === 'dossier'
      ? `dossier:${assignment.storyRoleSlotId || assignment.id}`
      : `character:${assignment.characterProfileId}`;
}

function generatedCastLooks(id, sheet, name) {
  return [{ id: `${id}_sheet`, version: 1, name, mode: 'generated_sheet',
    trustedGenerationId: sheet.generationId, contentHash: sheet.contentHash,
    assetIds: [sheet.assetId], sourceAssetIds: [sheet.assetId],
    coverage: 'multi_view', locked: true, approved: true, assurance: 'user_confirmed' }];
}

function normalizeCast(input = {}, authorizedCharacter = null, generatedSheet = null, sourceType = input.sourceType || 'character') {
  const dossier = sourceType === 'dossier';
  const characterProfileId = generatedSheet || dossier ? null : String(input.characterProfileId || '').trim();
  const characterProfileVersionId = generatedSheet || dossier ? null : String(input.characterProfileVersionId || '').trim();
  if (!generatedSheet && !dossier && (!characterProfileId || !characterProfileVersionId)) {
    throw new CinematicError('cinematic_character_version_required', 'A pinned Character Profile Version is required.');
  }
  const id = String(input.assignmentId || '').trim() || `cinecast_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  return {
    id,
    sourceType: generatedSheet ? 'generated_sheet' : dossier ? 'dossier' : 'character',
    generatedSheet,
    characterProfileId,
    characterProfileVersionId,
    portraitUrl: generatedSheet?.previewUrl || authorizedCharacter?.authorizedCharacterFaceReferenceUrl
      || authorizedCharacter?.authorizedCharacterFrontReferenceUrl
      || null,
    displayName: String(input.displayName || authorizedCharacter?.displayNameSnapshot || '').trim() || 'Character',
    storyRole: String(input.storyRole || '').trim() || 'Supporting',
    storyRoleSlotId: String(input.storyRoleSlotId || '').trim() || null,
    storyImportance: pick(input.storyImportance, ['protagonist', 'supporting'], 'supporting'),
    objective: String(input.objective || '').trim(),
    motivation: String(input.motivation || '').trim(),
    pressure: String(input.pressure || '').trim(),
    personalityTraits: normalizeStringList(input.personalityTraits, 6),
    emotionalBaseline: String(input.emotionalBaseline || '').trim(),
    dialogueStyle: String(input.dialogueStyle || '').trim(),
    performanceDirection: String(input.performanceDirection || '').trim(),
    identityReady: Boolean(generatedSheet) || (!dossier && authorizedCharacter?.identityPack?.status === 'identity_pack_ready'),
    apparentAgeRange: input.apparentAgeRange || null,
    identityReadinessSnapshot: authorizedCharacter?.identityPack ? {
      status: authorizedCharacter.identityPack.status,
      ageRange: authorizedCharacter.identityPack.ageRange || null,
      presentationGender: authorizedCharacter.identityPack.presentationGender || null,
      characterType: authorizedCharacter.identityPack.characterType,
      outfitBehavior: authorizedCharacter.identityPack.outfitBehavior,
      identityPolicyVersion: authorizedCharacter.identityPack.identityPolicyVersion
    } : null,
    reuseAuthorization: authorizedCharacter?.attribution ? {
      ownerUserId: authorizedCharacter.attribution.ownerUserId,
      ownerUsername: authorizedCharacter.attribution.ownerUsername,
      validatedAt: new Date().toISOString()
    } : null,
    looks: generatedSheet ? generatedCastLooks(id, generatedSheet, input.displayName)
      : Array.isArray(input.looks) ? structuredClone(input.looks).slice(0, 12) : [],
    active: input.active !== false,
    updatedAt: new Date().toISOString()
  };
}

function reconcileCastIdentityReadiness(project) {
  const normalized = structuredClone(project);
  for (const assignment of normalized.castAssignments || []) {
    if (assignment.sourceType === 'generated_sheet') {
      assignment.identityReady = Boolean(assignment.generatedSheet?.contentHash);
      continue;
    }
    if (assignment.identityReadinessSnapshot?.status === 'identity_pack_ready') {
      assignment.identityReady = true;
    }
  }
  return normalized;
}

function normalizeStoryPlan(input = {}, project, contractVersion = normalizeStoryPlanContractVersion(input.contractVersion)) {
  const scenesInput = Array.isArray(input.scenes) ? input.scenes : [];
  if (!scenesInput.length || scenesInput.length > 24) {
    throw new CinematicError('cinematic_story_plan_invalid', 'A Story Plan requires between 1 and 24 Scenes.');
  }
  const existingScenes = new Map((project.scenes || []).map(scene => [scene.id, scene]));
  const beats = normalizeStoryBeats(input.beats);
  if (!beats.length) {
    beats.push({
      id: createPrefixedId('cinebeat'), orderKey: 1, type: 'development',
      title: 'Story', purpose: '', storyChange: '', emotionalStart: '', emotionalEnd: '',
      targetDurationMs: 0, sceneIds: []
    });
  }
  const beatIds = new Set(beats.map(beat => beat.id));
  const usedSceneIds = new Set();
  const usedShotIds = new Set();
  const scenes = scenesInput.map((sceneInput, sceneIndex) => {
    if (sceneInput.cinematicOpening === true && sceneIndex !== 0) throw new CinematicError('cinematic_opening_scene_order', 'The cinematic opening must remain the first Scene. Disable it before reordering.');
    const requestedSceneId = String(sceneInput.id || '').trim();
    const sceneId = requestedSceneId || createPrefixedId('cinescene');
    if (usedSceneIds.has(sceneId)) throw new CinematicError('cinematic_story_plan_invalid', 'Scene IDs must be unique.');
    usedSceneIds.add(sceneId);
    const existingScene = existingScenes.get(sceneId);
    const existingShots = new Map((existingScene?.shots || []).map(shot => [shot.id, shot]));
    const shotsInput = Array.isArray(sceneInput.shots) ? sceneInput.shots : [];
    if (!shotsInput.length || shotsInput.length > 40) {
      throw new CinematicError('cinematic_story_plan_invalid', 'Every Scene requires between 1 and 40 Shots.');
    }
    const shots = shotsInput.map((shotInput, shotIndex) => {
      const requestedShotId = String(shotInput.id || '').trim();
      const shotId = requestedShotId || createPrefixedId('cineshot');
      if (usedShotIds.has(shotId)) throw new CinematicError('cinematic_story_plan_invalid', 'Shot IDs must be unique.');
      usedShotIds.add(shotId);
      const existing = existingShots.get(shotId);
      const durationMs = normalizeDurationMs(shotInput.durationMs ?? Number(shotInput.durationSeconds) * 1000);
      if (shotInput.audioDirectionVersion === 1) validateAuthoredCues(shotInput, durationMs, project.castAssignments, resolveShotCastIds(sceneInput, shotInput));
      return {
        ...(existing ? structuredClone(existing) : {}),
        id: shotId,
        version: Number(existing?.version || 1),
        orderKey: shotIndex + 1,
        title: bounded(shotInput.title, 100, `Shot ${shotIndex + 1}`),
        purpose: bounded(shotInput.purpose, 500, ''),
        coverageRole: normalizeCoverageRole(shotInput.coverageRole, shotIndex),
        ...(shotInput.openingFrameVersion === 1 ? { openingFrameVersion: 1 } : {}),
        ...(shotInput.castMode !== undefined ? { castMode: normalizeCastMode(shotInput.castMode) } : {}),
        durationMs,
        visibleMoment: bounded(shotInput.visibleMoment, 800, ''),
        subjectAction: bounded(shotInput.subjectAction, 500, ''),
        emotionalTarget: bounded(shotInput.emotionalTarget, 240, ''),
        performanceCue: bounded(shotInput.performanceCue, 500, ''),
        framing: bounded(shotInput.framing, 120, 'medium shot'),
        cameraAngle: bounded(shotInput.cameraAngle, 120, 'eye level'),
        cameraMovement: bounded(shotInput.cameraMovement, 160, 'locked camera'),
        lensIntent: bounded(shotInput.lensIntent, 120, ''),
        blocking: bounded(shotInput.blocking, 500, ''),
        performance: bounded(shotInput.performance, 500, ''),
        gaze: bounded(shotInput.gaze, 240, ''),
        lighting: bounded(shotInput.lighting, 500, ''),
        environment: bounded(shotInput.environment, 500, ''),
        audioIntent: bounded(shotInput.audioIntent, 500, ''),
        prompt: bounded(shotInput.prompt, 4000, ''),
        additionalMotionDirection: normalizeAdditionalMotionDirection(
          shotInput.additionalMotionDirection ?? existing?.additionalMotionDirection
        ),
        continuityEntry: bounded(shotInput.continuityEntry, 500, ''),
        continuityExit: bounded(shotInput.continuityExit, 500, ''),
        transitionToNext: bounded(shotInput.transitionToNext, 240, ''),
        estimatedActionDurationMs: Math.max(0, Math.round(Number(shotInput.estimatedActionDurationMs) || 0)),
        ...(shotInput.audioDirectionVersion === 1 ? { audioDirectionVersion: 1 } : {}),
        dialogueCues: normalizeDialogueCues(shotInput.dialogueCues),
        audioCues: normalizeAudioCues(shotInput.audioCues),
        castAssignmentIds: shotInput.castMode === 'none' || sceneInput.castMode === 'none' ? [] : normalizeStringList(shotInput.castAssignmentIds, 6),
        wardrobeLookIds: shotInput.castMode === 'none' || sceneInput.castMode === 'none' ? [] : normalizeStringList(shotInput.wardrobeLookIds, 12),
        continuityNotes: normalizeStringList(shotInput.continuityNotes, 20),
        storyboardStatus: existing?.storyboardStatus || 'draft'
      };
    });
    return {
      id: sceneId,
      version: Number(existingScene?.version || 1),
      ...(existingScene?.environmentPrompt !== undefined ? { environmentPrompt: existingScene.environmentPrompt } : {}),
      ...(existingScene?.sceneEvents ? {sceneEvents:existingScene.sceneEvents} : {}),
      ...(existingScene?.blockingMap !== undefined ? {blockingMap:existingScene.blockingMap} : {}),
      ...(existingScene?.productionPlan && {productionPlan:existingScene.productionPlan}),
      ...(existingScene?.authorDirectedFields ? {authorDirectedFields:existingScene.authorDirectedFields} : {}),
      ...(existingScene?.approvedEnvironmentSource ? { approvedEnvironmentSource: structuredClone(existingScene.approvedEnvironmentSource) } : {}),
      ...(existingScene?.environmentSources ? { environmentSources: structuredClone(existingScene.environmentSources) } : {}),
      ...(existingScene?.environmentReferenceEnabled !== undefined ? { environmentReferenceEnabled: existingScene.environmentReferenceEnabled } : {}),
      orderKey: sceneIndex + 1,
      ...(sceneInput.cinematicOpening !== undefined ? { cinematicOpening: sceneInput.cinematicOpening === true } : {}),
      beatId: bounded(sceneInput.beatId, 100, beats[0]?.id || ''),
      title: bounded(sceneInput.title, 120, `Scene ${sceneIndex + 1}`),
      purpose: bounded(sceneInput.purpose, 800, ''),
      storyChange: bounded(sceneInput.storyChange, 800, ''),
      entryState: bounded(sceneInput.entryState, 800, ''),
      exitState: bounded(sceneInput.exitState, 800, ''),
      objective: bounded(sceneInput.objective, 500, ''),
      pressure: bounded(sceneInput.pressure, 500, ''),
      location: bounded(sceneInput.location, 300, ''),
      time: bounded(sceneInput.time, 120, ''),
      emotionalStart: bounded(sceneInput.emotionalStart, 240, ''),
      emotionalEnd: bounded(sceneInput.emotionalEnd, 240, ''),
      transitionIntent: bounded(sceneInput.transitionIntent, 160, 'cut'),
      ...(sceneInput.castMode !== undefined ? { castMode: normalizeCastMode(sceneInput.castMode) } : {}),
      ...(sceneInput.artDirection !== undefined ? { artDirection: bounded(sceneInput.artDirection, 1000, '') } : {}),
      castAssignmentIds: sceneInput.castMode === 'none' ? [] : normalizeStringList(sceneInput.castAssignmentIds, 6),
      wardrobeLookIds: sceneInput.castMode === 'none' ? [] : normalizeStringList(sceneInput.wardrobeLookIds, 12),
      blocking: bounded(sceneInput.blocking, 500, ''),
      lighting: bounded(sceneInput.lighting, 500, ''),
      performance: bounded(sceneInput.performance, 500, ''),
      audioIntent: bounded(sceneInput.audioIntent, 500, ''),
      propContinuity: bounded(sceneInput.propContinuity, 500, ''),
      screenDirection: bounded(sceneInput.screenDirection, 500, ''),
      continuityNotes: normalizeStringList(sceneInput.continuityNotes, 20),
      shots,
      shotOrder: shots.map(shot => shot.id),
      durationMs: shots.reduce((sum, shot) => sum + shot.durationMs, 0)
    };
  });
  for (const beat of beats) {
    beat.sceneIds = scenes.filter(scene => scene.beatId === beat.id).map(scene => scene.id);
    beat.targetDurationMs = beat.sceneIds.reduce(
      (sum, sceneId) => sum + (scenes.find(scene => scene.id === sceneId)?.durationMs || 0), 0
    );
  }
  if (beats.length && scenes.some(scene => !beatIds.has(scene.beatId))) {
    throw new CinematicError('cinematic_story_plan_invalid', 'Every Scene must reference a valid Beat.');
  }
  const plan = {
    objective: bounded(input.objective, 1000, ''),
    logline: bounded(input.logline, 500, ''),
    beats,
    emotionalArc: bounded(input.emotionalArc, 1000, ''),
    centralDramaticQuestion: bounded(input.centralDramaticQuestion, 500, ''),
    storyPromise: bounded(input.storyPromise, 500, ''),
    finalPayoff: bounded(input.finalPayoff, 500, ''),
    spokenLanguage: bounded(input.spokenLanguage, 80, ''),
    onScreenTextPolicy: bounded(input.onScreenTextPolicy, 240, ''),
    dialoguePolicy: pick(input.dialoguePolicy, ['none', 'sparse', 'normal', 'dialogue-led'], 'sparse'),
    characterAliases: normalizeCharacterAliases(input.characterAliases, project),
    directorOperation: pick(input.directorOperation, ['generate', 'review_current', 'manual'], input.source === 'generated' ? 'generate' : 'manual'),
    directorSummary: bounded(input.directorSummary, 1000, ''),
    directorFindings: normalizeDirectorFindings(input.directorFindings),
    sourceResolution: pick(input.sourceResolution, ['story_brief', 'creative_direction'], null),
    warningsAcknowledged: input.warningsAcknowledged === true,
    warnings: normalizeStringList(input.warnings, 20),
    scenes
  };
  if (contractVersion === 'story-plan-v3') {
    plan.dialogueReview = normalizeDialogueReview(input.dialogueReview, plan);
    const preflight = analyzeStoryPlanSource(project, { sourceResolution: plan.sourceResolution });
    plan.filmReadiness = evaluateStoryPlanFilmReadiness(project, plan, {
      preflight,
      aiFindings: plan.directorFindings,
      dialogueTiming: Boolean(plan.dialogueReview)
    });
    plan.scriptPreview = buildFilmScriptPreview(plan);
  } else {
    plan.filmReadiness = structuredClone(input.filmReadiness || filmReadinessNotEvaluated());
    plan.scriptPreview = Array.isArray(input.scriptPreview) ? structuredClone(input.scriptPreview) : [];
  }
  return plan;
}

function recordStoryPlanAuthoringState(
  { project, planVersion, input, completions, actorId, source, aiFieldKeys },
  authoringStateService,
  fieldManifestService
) {
  const fields = fieldManifestService.getPublicManifest().fields;
  const updatedAt = new Date().toISOString();
  const aiKeys = new Set(Array.isArray(aiFieldKeys) ? aiFieldKeys : []);
  const record = ({ entity, field, id = null, planId = null, sceneId = null, value, fieldSource = null }) => {
    if (!meaningfulAuthoringValue(value)) return;
    const key = cinematicFieldKey({ entity, field, id, planId, sceneId });
    const resolvedSource = fieldSource || (aiKeys.has(key) ? 'ai' : source);
    const definition = fieldManifestService.getField(`${entity}.${field}`);
    if (!definition?.authorities.includes(resolvedSource)) return;
    const current = authoringStateService.resolveFieldState(project, key);
    authoringStateService.recordFieldUpdate(
      project,
      key,
      {
        source: resolvedSource,
        locked: current.locked,
        sourceRevision: planVersion.id,
        updatedAt,
        updatedByActorId: actorId || null
      }
    );
  };

  for (const definition of fields.filter(item => item.path.startsWith('plan.'))) {
    const field = definition.path.slice('plan.'.length);
    record({ entity: 'plan', id: planVersion.id, field, value: input[field] });
  }
  (input.beats || []).forEach((beat, index) => {
    const normalized = planVersion.beats[index];
    if (!normalized) return;
    for (const definition of fields.filter(item => item.path.startsWith('beat.'))) {
      const field = definition.path.slice('beat.'.length);
      record({ entity: 'beat', planId: planVersion.id, id: normalized.id, field, value: beat?.[field] });
    }
  });
  (input.scenes || []).forEach((scene, sceneIndex) => {
    const normalizedScene = project.scenes[sceneIndex];
    if (!normalizedScene) return;
    for (const definition of fields.filter(item => item.path.startsWith('scene.'))) {
      const field = definition.path.slice('scene.'.length);
      record({ entity: 'scene', id: normalizedScene.id, field, value: scene?.[field] });
    }
    (scene?.shots || []).forEach((shot, shotIndex) => {
      const normalizedShot = normalizedScene.shots[shotIndex];
      if (!normalizedShot) return;
      for (const definition of fields.filter(item => item.path.startsWith('shot.'))) {
        const field = definition.path.slice('shot.'.length);
        record({
          entity: 'shot', sceneId: normalizedScene.id, id: normalizedShot.id,
          field, value: shot?.[field]
        });
      }
    });
  });

  for (const completion of completions || []) {
    const scene = project.scenes[completion.sceneIndex];
    const shot = completion.entity === 'shot' ? scene?.shots?.[completion.shotIndex] : null;
    if (!scene || (completion.entity === 'shot' && !shot)) continue;
    record({
      entity: completion.entity,
      id: completion.entity === 'scene' ? scene.id : shot.id,
      sceneId: completion.entity === 'shot' ? scene.id : null,
      field: completion.field,
      value: completion.entity === 'scene' ? scene[completion.field] : shot[completion.field],
      fieldSource: completion.source
    });
  }
}

function meaningfulAuthoringValue(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'string') return value.trim().length > 0;
  return value !== undefined && value !== null;
}

function normalizeStoryBeats(value) {
  const usedIds = new Set();
  return (Array.isArray(value) ? value : []).slice(0, 24).map((beat, index) => {
    const id = bounded(beat?.id, 100, '') || createPrefixedId('cinebeat');
    if (usedIds.has(id)) throw new CinematicError('cinematic_story_plan_invalid', 'Beat IDs must be unique.');
    usedIds.add(id);
    return {
      id,
      orderKey: index + 1,
      type: bounded(beat?.type, 60, 'development'),
      title: bounded(beat?.title, 120, `Beat ${index + 1}`),
      purpose: bounded(beat?.purpose ?? beat?.description, 500, ''),
      storyChange: bounded(beat?.storyChange, 500, ''),
      cause: bounded(beat?.cause, 500, ''),
      consequence: bounded(beat?.consequence, 500, ''),
      emotionalStart: bounded(beat?.emotionalStart, 240, ''),
      emotionalTurn: bounded(beat?.emotionalTurn, 240, ''),
      emotionalEnd: bounded(beat?.emotionalEnd, 240, ''),
      requiredElements: normalizeStringList(beat?.requiredElements, 8),
      targetDurationMs: Math.max(0, Math.round(Number(beat?.targetDurationMs) || 0)),
      sceneIds: normalizeStringList(beat?.sceneIds, 24)
    };
  });
}

function normalizeStoryPlanContractVersion(value) {
  return ['story-plan-v2', 'story-plan-v3'].includes(value) ? value : 'legacy';
}

function normalizeCharacterAliases(value, project) {
  const activeCastIds = new Set((project.castAssignments || [])
    .filter(item => item.active !== false)
    .map(item => item.id));
  const used = new Set();
  return (Array.isArray(value) ? value : []).slice(0, 6).flatMap(item => {
    const castAssignmentId = bounded(item?.castAssignmentId, 100, '');
    const storyCharacterName = bounded(item?.storyCharacterName, 100, '');
    if (!activeCastIds.has(castAssignmentId) || !storyCharacterName || used.has(castAssignmentId)) return [];
    used.add(castAssignmentId);
    return [{ castAssignmentId, storyCharacterName }];
  });
}

function validateAuthoredCues(shot, durationMs, cast = [], visibleCastIds = []) {
  const dialogue = shot.dialogueCues || [], audio = shot.audioCues || [];
  const validStart = cue => Number.isFinite(cue.startOffsetMs) && cue.startOffsetMs >= 0 && cue.startOffsetMs <= durationMs;
  if (!Array.isArray(dialogue) || !Array.isArray(audio) || dialogue.length > 12 || audio.length > 12
    || dialogue.some(cue => !cue || !String(cue.text || '').trim() || !validStart(cue)
      || (cue.speakerVisible === true && !visibleCastIds.includes(cue.speakerCastAssignmentId))
      || (cue.speakerCastAssignmentId ? !cast.some(item => item.active !== false && item.id === cue.speakerCastAssignmentId) : !String(cue.offscreenVoiceRole || '').trim()))
    || audio.some(cue => !cue || !String(cue.description || '').trim() || !validStart(cue))) {
    throw new CinematicError('cinematic_audio_cue_invalid', 'Complete each cue, its speaker and timing before saving.');
  }
}

function normalizeDialogueCues(value) {
  return (Array.isArray(value) ? value : []).slice(0, 12).map(cue => ({
    speakerCastAssignmentId: bounded(cue?.speakerCastAssignmentId, 100, ''),
    offscreenVoiceRole: bounded(cue?.offscreenVoiceRole, 100, ''),
    text: bounded(cue?.text, 600, ''),
    delivery: bounded(cue?.delivery, 240, ''),
    startOffsetMs: Math.max(0, Math.round(Number(cue?.startOffsetMs) || 0)),
    estimatedDurationMs: Math.max(0, Math.round(Number(cue?.estimatedDurationMs) || 0)),
    speakerVisible: cue?.speakerVisible === true
  })).filter(cue => cue.text);
}

function normalizeCoverageRole(value, shotIndex) {
  const normalized = String(value || '').trim().toLowerCase();
  return ['establishing', 'action', 'reaction', 'insert', 'transition', 'payoff'].includes(normalized)
    ? normalized
    : shotIndex === 0 ? 'establishing' : 'action';
}

function normalizeAudioCues(value) {
  return (Array.isArray(value) ? value : []).slice(0, 12).map(cue => ({
    kind: bounded(cue?.kind, 60, ''),
    source: bounded(cue?.source, 160, ''),
    description: bounded(cue?.description, 500, ''),
    startOffsetMs: Math.max(0, Math.round(Number(cue?.startOffsetMs) || 0)),
    durationMs: Math.max(0, Math.round(Number(cue?.durationMs) || 0))
  })).filter(cue => cue.description || cue.source);
}

function normalizeDirectorFindings(value) {
  return (Array.isArray(value) ? value : []).slice(0, 24).map(item => ({
    code: bounded(item?.code, 100, 'ai_director_note'),
    dimension: pick(item?.dimension, ['story', 'script', 'performance', 'visual', 'editorial', 'audio', 'continuity', 'production'], 'story'),
    severity: pick(item?.severity, ['warning', 'info'], 'warning'),
    summary: bounded(item?.summary, 500, ''),
    recommendation: bounded(item?.recommendation, 500, ''),
    beatId: bounded(item?.beatId, 100, '') || null,
    sceneId: bounded(item?.sceneId, 100, '') || null,
    shotId: bounded(item?.shotId, 100, '') || null
  })).filter(item => item.summary);
}

function provisionalDossiersEnabled() {
  return resolveCinematicRewampExposure()
    && cinematicWorkflowPolicy.authoring.storyPlanningRequiresFinalLooks === false;
}

function ensureProvisionalDossiers(project) {
  if (!provisionalDossiersEnabled()) return project;
  const assignments = project.castAssignments || (project.castAssignments = []);
  for (const role of project.setup?.storyRoleSlots || []) {
    if (assignments.some(item => item.active !== false && item.storyRoleSlotId === role.id)) continue;
    assignments.push({
      id: `cinedossier_${crypto.createHash('sha256').update(String(role.id)).digest('hex').slice(0, 16)}`,
      sourceType: 'dossier',
      generatedSheet: null,
      characterProfileId: null,
      characterProfileVersionId: null,
      portraitUrl: null,
      displayName: String(role.label || '').trim() || 'Character',
      storyRole: String(role.storyFunction || role.label || '').trim() || 'Supporting',
      storyRoleSlotId: role.id,
      storyImportance: role.importance === 'required' ? 'protagonist' : 'supporting',
      objective: String(role.objective || '').trim(),
      motivation: '',
      pressure: '',
      personalityTraits: normalizeStringList(role.personalityTraits, 6),
      emotionalBaseline: '',
      dialogueStyle: '',
      performanceDirection: String(role.performanceDirection || '').trim(),
      identityReady: false,
      apparentAgeRange: null,
      identityReadinessSnapshot: null,
      reuseAuthorization: null,
      looks: [],
      active: true,
      provisional: true,
      updatedAt: new Date().toISOString()
    });
  }
  return project;
}

function assertStoryPlanInputReady(project) {
  if (!project.activeStorySourceVersionId || !String(project.setup?.storyBrief || '').trim()) {
    throw new CinematicError('cinematic_story_source_required', 'Complete the Story source before generating a Story Plan.', 409);
  }
  const required = (project.setup?.storyRoleSlots || []).filter(role => role.importance === 'required');
  const assigned = new Set((project.castAssignments || [])
    .filter(item => item.active !== false && item.storyRoleSlotId)
    .map(item => item.storyRoleSlotId));
  const missingRoleIds = required.filter(role => !assigned.has(role.id)).map(role => role.id);
  if (missingRoleIds.length) {
    throw new CinematicError(
      'cinematic_required_cast_incomplete',
      'Assign a Character to every required story role before generating a Story Plan.',
      409,
      { missingRoleIds }
    );
  }
  const assignmentsByRole = new Map((project.castAssignments || [])
    .filter(item => item.active !== false && item.storyRoleSlotId)
    .map(item => [item.storyRoleSlotId, item]));
  if (provisionalDossiersEnabled()) return;
  const unreadyRoleIds = required.filter(role => {
    const assignment = assignmentsByRole.get(role.id);
    return assignment?.identityReady !== true || !(assignment.looks || []).some(isProductionReadyLook);
  }).map(role => role.id);
  if (unreadyRoleIds.length) {
    throw new CinematicError(
      'cinematic_required_cast_look_incomplete',
      'Prepare and bind an approved multi-view Character Look for every required story role.',
      409,
      { unreadyRoleIds }
    );
  }
}

function isProductionReadyLook(look) {
  if (look?.mode === 'generated_sheet') return Boolean(look.trustedGenerationId && look.contentHash
    && look.locked === true && look.assetIds?.length === 1);
  return look?.mode === 'character_look'
    && Boolean(look.characterLookId)
    && Boolean(look.characterLookVersionId)
    && look.coverage === 'multi_view'
    && look.locked === true
    && Array.isArray(look.assetIds)
    && look.assetIds.length > 0;
}

function assertStoryPlanApprovalReady(plan, project, contractVersion = 'story-plan-v2') {
  assertStoryPlanInputReady(project);
  if (!plan.beats.length) {
    throw new CinematicError('cinematic_story_plan_beats_required', 'At least one Story Beat is required before approval.', 409);
  }
  const linkedSceneIds = new Set(plan.beats.flatMap(beat => beat.sceneIds));
  const unlinkedSceneIds = plan.scenes.filter(scene => !linkedSceneIds.has(scene.id)).map(scene => scene.id);
  const emptyBeatIds = plan.beats.filter(beat => !beat.sceneIds.length).map(beat => beat.id);
  if (unlinkedSceneIds.length || emptyBeatIds.length) {
    throw new CinematicError(
      'cinematic_story_plan_links_incomplete',
      'Every Beat and Scene must be linked before Story Plan approval.',
      409,
      { unlinkedSceneIds, emptyBeatIds }
    );
  }
  const incompleteBeatIds = plan.beats
    .filter(beat => !beat.title || !beat.purpose || !beat.storyChange)
    .map(beat => beat.id);
  const incompleteSceneIds = plan.scenes
    .filter(scene => !scene.title || !scene.purpose || !scene.storyChange)
    .map(scene => scene.id);
  const incompleteShotIds = plan.scenes.flatMap(scene => scene.shots
    .filter(shot => !shot.title || !shot.purpose)
    .map(shot => shot.id));
  if (incompleteBeatIds.length || incompleteSceneIds.length || incompleteShotIds.length) {
    throw new CinematicError(
      'cinematic_story_plan_details_incomplete',
      'Every Beat, Scene and Shot requires its core Story Plan details before approval.',
      409,
      { incompleteBeatIds, incompleteSceneIds, incompleteShotIds }
    );
  }
  assertStoryPlanCastAndLookAuthority(plan, project);
  const plannedDurationMs = plan.scenes.reduce((sum, scene) => sum + scene.durationMs, 0);
  if (Math.abs(plannedDurationMs - project.durationTargetMs) > 1000) {
    throw new CinematicError(
      'cinematic_story_plan_duration_mismatch',
      'Story Plan duration must be within one second of the Project target.',
      409,
      { plannedDurationMs, targetDurationMs: project.durationTargetMs }
    );
  }
  if (contractVersion === 'story-plan-v3') {
    if (plan.filmReadiness?.status === 'not_ready') {
      throw new CinematicError(
        'cinematic_story_plan_film_not_ready',
        'Resolve Film Readiness blockers before Story Plan approval.',
        409,
        { findings: plan.filmReadiness.findings.filter(item => item.severity === 'blocking') }
      );
    }
    if (plan.filmReadiness?.status === 'ready_with_warnings' && plan.warningsAcknowledged !== true) {
      throw new CinematicError(
        'cinematic_story_plan_warnings_acknowledgement_required',
        'Review and acknowledge Film Readiness warnings before approval.',
        409,
        { findings: plan.filmReadiness.findings.filter(item => item.severity === 'warning') }
      );
    }
  }
}

function assertStoryPlanCastAndLookAuthority(plan, project) {
  const assignments = new Map((project.castAssignments || [])
    .filter(assignment => assignment.active !== false)
    .map(assignment => [assignment.id, assignment]));
  const lookOwners = new Map();
  for (const assignment of assignments.values()) {
    for (const look of assignment.looks || []) {
      if (look?.id) lookOwners.set(look.id, assignment.id);
    }
  }
  const invalidSceneCastIds = [];
  const unreadySceneCastIds = [];
  const invalidSceneLookIds = [];
  const unreadySceneLookIds = [];
  const invalidShotCastIds = [];
  const invalidShotLookIds = [];
  for (const scene of plan.scenes) {
    const sceneCast = new Set(scene.castAssignmentIds || []);
    for (const assignmentId of sceneCast) {
      if (!assignments.has(assignmentId)) invalidSceneCastIds.push(`${scene.id}:${assignmentId}`);
      else if (assignments.get(assignmentId)?.identityReady !== true) unreadySceneCastIds.push(`${scene.id}:${assignmentId}`);
    }
    for (const lookId of scene.wardrobeLookIds || []) {
      const ownerId = lookOwners.get(lookId);
      if (!ownerId || !sceneCast.has(ownerId)) invalidSceneLookIds.push(`${scene.id}:${lookId}`);
      else if (assignments.get(ownerId)?.looks?.find(look => look.id === lookId)?.locked !== true) {
        unreadySceneLookIds.push(`${scene.id}:${lookId}`);
      }
    }
    for (const shot of scene.shots || []) {
      const shotCast = new Set(shot.castAssignmentIds || []);
      for (const assignmentId of shotCast) {
        if (!assignments.has(assignmentId) || !sceneCast.has(assignmentId)) {
          invalidShotCastIds.push(`${shot.id}:${assignmentId}`);
        }
      }
      for (const lookId of shot.wardrobeLookIds || []) {
        const ownerId = lookOwners.get(lookId);
        if (!ownerId || !shotCast.has(ownerId) || !(scene.wardrobeLookIds || []).includes(lookId)) {
          invalidShotLookIds.push(`${shot.id}:${lookId}`);
        }
      }
    }
  }
  if (invalidSceneCastIds.length || unreadySceneCastIds.length || invalidSceneLookIds.length || unreadySceneLookIds.length || invalidShotCastIds.length || invalidShotLookIds.length) {
    throw new CinematicError(
      'cinematic_story_plan_cast_authority_invalid',
      'Scene and Shot Cast or Wardrobe references must belong to this Project and follow Scene authority.',
      409,
      { invalidSceneCastIds, unreadySceneCastIds, invalidSceneLookIds, unreadySceneLookIds, invalidShotCastIds, invalidShotLookIds }
    );
  }
}

function normalizeDurationMs(value) {
  const durationMs = Math.round(Number(value));
  if (!Number.isFinite(durationMs) || durationMs < 250 || durationMs > 60000) {
    throw new CinematicError('cinematic_shot_duration_invalid', 'Shot duration must be between 0.25 and 60 seconds.');
  }
  return durationMs;
}

function bounded(value, max, fallback) {
  const normalized = String(value || '').trim();
  if (normalized.length > max) throw new CinematicError('cinematic_story_plan_invalid', `A Story Plan field exceeds ${max} characters.`);
  return normalized || fallback;
}

function findShot(project, shotId) {
  for (const scene of project.scenes || []) {
    const shot = (scene.shots || []).find(item => item.id === shotId);
    if (shot) return { scene, shot };
  }
  return null;
}

function allStoryboardShotsApproved(project) {
  const shots = (project.scenes || []).flatMap(scene => scene.shots || []);
  return shots.length > 0 && shots.every(shot => Boolean(shot.approvedStoryboardSource));
}

function normalizeIdempotencyKey(value) {
  const key = String(value || '').trim();
  if (!key || key.length > 160) throw new CinematicError('cinematic_idempotency_key_required', 'A valid idempotency key is required.');
  return key;
}

function isActiveVideoAttempt(attempt) {
  return ['accepted', 'preparing', 'provider_submitting', 'provider_queued', 'provider_processing',
    'provider_succeeded', 'media_copying', 'media_retry_pending', 'pending', 'queued', 'processing', 'running'].includes(attempt.status);
}

function deterministicCinematicAttemptId(userId, projectId, shotId, idempotencyKey) {
  const digest = crypto.createHash('sha256')
    .update(`${userId}:${projectId}:${shotId}:${idempotencyKey}`)
    .digest('hex')
    .slice(0, 20);
  return `cineattempt_${digest}`;
}

function buildCinematicWorkflow(project, scene, shot, generationAttemptId) {
  return {
    capability: 'cinematic',
    generationMode: 'cinematic_video',
    projectId: project.id,
    sceneId: scene.id,
    shotId: shot.id,
    generationAttemptId
  };
}

function buildCinematicVideoRequest(input, project, shot, source, videoPacket, providerPrompt = null, referencePlan = null) {
  const usableRange = cinematicUsableRange(shot, videoPacket, input);
  const plannedDurationSeconds = (usableRange.usableDurationMs + usableRange.leadInMs) / 1000;
  const durationSeconds = Number(input.durationSeconds ?? plannedDurationSeconds);
  const references = referencePlan?.references || [{
    role: 'first_frame',
    assetId: source.assetId || null,
    assetVersionId: source.assetVersionId,
    sourceFingerprint: source.sourceFingerprint,
    referenceImageUrl: source.imageUrl
  }];
  return {
    providerId: String(input.providerId || ''),
    modelId: String(input.modelId || ''),
    operation: 'image_to_video',
    commercialOperation: 'cinematic_draft_clip',
    inputMode: referencePlan?.inputMode || 'image_to_video',
    prompt: providerPrompt?.prompt || videoPacket.providerIndependentPrompt,
    promptStrategy: providerPrompt ? {
      id: providerPrompt.strategyId,
      version: providerPrompt.strategyVersion,
      policyId: providerPrompt.policyId,
      policyVersion: providerPrompt.policyVersion
    } : null,
    renderedPromptFingerprint: providerPrompt?.promptFingerprint || videoPacket.renderedPromptFingerprint || null,
    aspectRatio: String(input.aspectRatio || project.aspectRatio || '9:16'),
    resolution: String(input.resolution || '720p'),
    durationSeconds,
    plannedDurationSeconds,
    audioMode: String(input.audioMode || 'none'),
    referenceImageUrl: ['looks_only', 'text_only'].includes(referencePlan?.mode) ? null : source?.imageUrl,
    referenceContainsPerson: Array.isArray(videoPacket.authority?.characters)
      && videoPacket.authority.characters.length > 0,
    references,
    referencePlanFingerprint: fingerprintVideoReferencePlan(references, referencePlan?.inputMode || 'image_to_video'),
    requestFingerprint: input.requestFingerprint || null,
    videoPacketFingerprint: videoPacket.packetFingerprint
  };
}

function assertSelectedTakeDuration(input, model, referencePlan) {
  if (input.durationSeconds === undefined) return;
  const duration = Number(input.durationSeconds);
  const supportedDurations = model ? eligibleDurations(model, {
    resolution: input.resolution,
    referenceImageCount: referencePlan?.inputMode === 'multimodal_reference' ? referencePlan.references.length : 0
  }) : [];
  if (!Number.isFinite(duration) || duration <= 0 || (model && !supportedDurations.includes(duration))) {
    throw new CinematicError('cinematic_take_duration_unsupported', 'Choose a supported Take duration for the selected model.', 400, { supportedDurations });
  }
}

function cinematicUsableRange(shot, packet, input = {}) {
  const leadInMs = Number(packet.timing?.leadInMs || 0);
  const usableDurationMs = input.durationSeconds === undefined ? Number(shot.durationMs) : Math.round(Number(input.durationSeconds) * 1000);
  if (!Number.isFinite(usableDurationMs) || usableDurationMs <= 0) {
    throw new CinematicError('cinematic_video_duration_invalid', 'Take duration must be positive.', 400);
  }
  return { leadInMs, usableDurationMs, trimInMs: leadInMs, trimOutMs: leadInMs + usableDurationMs };
}

function renderProviderVideoPrompt(compiler, videoPacket, input, referencePlan) {
  if (typeof compiler?.renderForProvider === 'function') {
    return compiler.renderForProvider(videoPacket, {
      providerId: String(input.providerId || ''),
      referencePlan,
      takeDurationSeconds: input.durationSeconds,
      modelId: String(input.modelId || '')
    });
  }
  return {
    prompt: videoPacket.providerIndependentPrompt,
    promptFingerprint: videoPacket.renderedPromptFingerprint || null,
    strategyId: 'legacy-provider-neutral',
    strategyVersion: 1,
    policyId: videoPacket.provenance?.policyId || 'legacy',
    policyVersion: videoPacket.provenance?.policyVersion || 1
  };
}

function cinematicVideoSourceFingerprint(attempt) {
  return crypto.createHash('sha256').update(JSON.stringify({
    attemptId: attempt.id,
    generationJobId: attempt.generationJobId || null,
    sourceFingerprint: attempt.sourceFingerprint || null,
    outputAssetIds: [...(attempt.outputAssetIds || [])],
    providerId: attempt.providerId || null,
    modelId: attempt.modelId || null
  })).digest('hex');
}

function asCinematicError(error) {
  if (error instanceof CinematicError) return error;
  return new CinematicError(
    error?.code || 'cinematic_video_operation_failed',
    error?.message || 'Cinematic Video operation failed.',
    error?.statusCode || 400,
    error?.details
  );
}

function assertRootLookBinding(project, root, assignmentId, lookId) {
  if (root.id !== project.id) throw new CinematicError('cinematic_shared_character_root_required', 'Manage shared Looks on the Story Project.', 409);
  const assignment = project.castAssignments.find(item => item.id === assignmentId && item.active !== false);
  if (!assignment?.looks?.some(item => item.id === lookId)) throw new CinematicError('cinematic_wardrobe_look_not_found', 'Project Look binding not found.', 404);
  return assignment;
}

function wardrobeLookRemovalImpact(projects, project, lookId) {
  const items = projects.map(member => ({
    projectId: member.id, title: member.title, version: member.version,
    sceneIds: (member.scenes || []).filter(scene => scene.wardrobeLookIds?.includes(lookId)).map(scene => scene.id),
    shotIds: (member.scenes || []).flatMap(scene => scene.shots.filter(shot => resolveShotLookIds(scene, shot).includes(lookId)).map(shot => shot.id))
  })).sort((a, b) => a.projectId.localeCompare(b.projectId));
  return { projectId: project.id, projectVersion: project.version,
    fingerprint: crypto.createHash('sha256').update(JSON.stringify([project.id, lookId, items])).digest('hex'),
    items: items.filter(item => item.sceneIds.length || item.shotIds.length) };
}

function markSourceChanged(project, shot, previousFingerprint) {
  const previousApprovedTakeId = shot.approvedVideoAttemptId;
  for (const attempt of project.generationAttempts || []) {
    if (attempt.shotId === shot.id
      && ['cinematic_motion_preview', 'cinematic_draft_clip', 'cinematic_final_clip'].includes(attempt.operation)
      && !['looks_only', 'text_only'].includes(attempt.referenceMode)
      && attempt.sourceFingerprint === previousFingerprint) {
      attempt.downstreamSourceStatus = 'source_changed';
    }
  }
  if (shot.approvedVideoSourceFingerprint === previousFingerprint && previousFingerprint) {
    shot.approvedVideoAttemptId = null;
    shot.approvedVideoSourceFingerprint = null;
    if (previousApprovedTakeId) invalidateStoryboardFramesFromTake(project, previousApprovedTakeId);
  }
  for (const timeline of project.timelineVersions || []) {
    for (const entry of timeline.entries || []) {
      if (entry.shotId === shot.id && entry.sourceFingerprint === previousFingerprint && previousFingerprint) {
        entry.downstreamSourceStatus = 'source_changed';
        timeline.status = 'stale';
        timeline.exportEligible = false;
      }
    }
  }
}

function previousVideoFrameEligibility(project, scene, shot) {
  const ordered = scene.shotOrder.map(id => scene.shots.find(item => item.id === id)).filter(Boolean);
  const index = ordered.findIndex(item => item.id === shot.id);
  let previousScene = scene;
  let crossScene = false;
  let previous = index > 0 ? ordered[index - 1] : null;
  if (!previous) {
    const sceneIndex = project.scenes.findIndex(item => item.id === scene.id);
    if (sceneIndex <= 0) return { available: false, reason: 'cinematic_previous_shot_required' };
    if (String(scene.transitionIntent || '').trim().toLowerCase() !== 'continuing_action') {
      return { available: false, reason: 'cinematic_previous_scene_transition_required' };
    }
    previousScene = project.scenes[sceneIndex - 1];
    previous = previousScene.shotOrder.map(id => previousScene.shots.find(item => item.id === id)).filter(Boolean).at(-1);
    crossScene = true;
    if (!previous) return { available: false, reason: 'cinematic_previous_shot_required' };
  }
  if (!previous.approvedVideoAttemptId) return { available: false, reason: 'cinematic_previous_video_not_approved', shot: previous };
  const attempt = (project.generationAttempts || []).find(item => item.id === previous.approvedVideoAttemptId
    && item.shotId === previous.id && item.operation === 'cinematic_draft_clip');
  if (!attempt || attempt.status !== 'approved' || attempt.downstreamSourceStatus === 'source_changed'
    || attempt.downstreamSourceStatus === 'packet_changed') {
    return { available: false, reason: 'cinematic_previous_video_stale', shot: previous };
  }
  if (!attempt.outputAsset?.id || attempt.outputAsset.technicalProbe?.status !== 'passed'
    || !['captured', 'qualification_no_charge'].includes(attempt.settlementStatus)) {
    return { available: false, reason: 'cinematic_previous_video_unavailable', shot: previous };
  }
  return { available: true, scene: previousScene, shot: previous, attempt, crossScene };
}

function previousVideoFramePublicContext(value) {
  return { available: value.available, reason: value.reason || null,
    previousShotId: value.shot?.id || null,
    previousShotTitle: value.shot?.title || null,
    previousSceneTitle: value.scene?.title || null,
    crossScene: value.crossScene === true,
    approvedTakeId: value.attempt?.id || null,
    posterUrl: value.attempt?.outputAsset?.posterUrl || null };
}

function invalidateStoryboardFramesFromTake(project, takeId) {
  for (const scene of project.scenes || []) {
    for (const shot of scene.shots || []) {
      const source = shot.approvedStoryboardSource;
      if (previousVideoOrigin(source)?.attemptId !== takeId) continue;
      invalidateStoryboardFrameShot(project, shot);
    }
  }
}

function invalidateStoryboardFrameShot(project, shot) {
  const source = shot.approvedStoryboardSource;
  if (!previousVideoOrigin(source)) return;
  markSourceChanged(project, shot, source.sourceFingerprint);
  shot.approvedStoryboardSource = undefined;
  shot.approvedStoryboardAttemptId = null;
  shot.storyboardStatus = 'draft';
  shot.version = Number(shot.version || 1) + 1;
  for (const item of project.generationAttempts || []) {
    if (item.shotId === shot.id && item.operation === 'cinematic_storyboard_still'
      && item.sourceFingerprint === source.sourceFingerprint && item.status === 'approved') {
      item.status = 'superseded';
      item.reviewDecision = 'superseded';
    }
  }
}

function previousVideoOrigin(source) {
  if (source?.sourceKind === 'previous_video_last_frame') {
    return { attemptId: source.sourceAttemptId, shotId: source.sourceShotId };
  }
  if (source?.sourceKind === 'faceless_previs'
    && source.parentSourceKind === 'previous_video_last_frame') {
    return { attemptId: source.parentSourceAttemptId, shotId: source.parentSourceShotId };
  }
  return null;
}

function markVideoPacketChanged(project, shot) {
  const previousApprovedTakeId = shot.approvedVideoAttemptId;
  for (const attempt of project.generationAttempts || []) {
    if (attempt.shotId === shot.id
      && ['cinematic_motion_preview', 'cinematic_draft_clip', 'cinematic_final_clip'].includes(attempt.operation)) {
      attempt.downstreamSourceStatus = 'packet_changed';
    }
  }
  shot.approvedVideoAttemptId = null;
  shot.approvedVideoSourceFingerprint = null;
  if (previousApprovedTakeId) invalidateStoryboardFramesFromTake(project, previousApprovedTakeId);
  for (const timeline of project.timelineVersions || []) {
    for (const entry of timeline.entries || []) {
      if (entry.shotId !== shot.id) continue;
      entry.downstreamSourceStatus = 'packet_changed';
      timeline.status = 'stale';
      timeline.exportEligible = false;
    }
  }
}

function assertCharacterLookIdentityVersion(assignment, sourceCharacterProfileVersionId) {
  if (!assignment.characterProfileVersionId || !sourceCharacterProfileVersionId
    || sourceCharacterProfileVersionId !== assignment.characterProfileVersionId) {
    throw new CinematicError('cinematic_look_identity_version_mismatch', 'Select a Look approved for the current Character identity version.', 409);
  }
}

function invalidateReplacedCastSources(project, assignment) {
  const lookIds = new Set((assignment.looks || []).map(look => look.id));
  for (const scene of project.scenes || []) {
    const sceneUsesAssignment = scene.castAssignmentIds?.includes(assignment.id);
    const previousSceneLookCount = scene.wardrobeLookIds?.length || 0;
    scene.wardrobeLookIds = (scene.wardrobeLookIds || []).filter(lookId => !lookIds.has(lookId));
    let sceneChanged = sceneUsesAssignment || scene.wardrobeLookIds.length !== previousSceneLookCount;

    for (const shot of scene.shots || []) {
      const shotUsesAssignment = resolveShotCastIds(scene, shot).includes(assignment.id);
      const previousShotLookCount = shot.wardrobeLookIds?.length || 0;
      shot.wardrobeLookIds = (shot.wardrobeLookIds || []).filter(lookId => !lookIds.has(lookId));
      const shotChanged = shotUsesAssignment || shot.wardrobeLookIds.length !== previousShotLookCount;
      if (!shotChanged) continue;
      markVideoPacketChanged(project, shot);

      const previousSource = shot.approvedStoryboardSource || null;
      if (previousSource?.sourceFingerprint) {
        markSourceChanged(project, shot, previousSource.sourceFingerprint);
      }
      for (const attempt of project.generationAttempts || []) {
        if (attempt.shotId === shot.id && attempt.operation === 'cinematic_storyboard_still') {
          attempt.downstreamSourceStatus = 'source_changed';
        }
      }
      shot.approvedStoryboardSource = undefined;
      shot.approvedStoryboardAttemptId = undefined;
      shot.storyboardStatus = 'draft';
      shot.version = Number(shot.version || 0) + 1;
      sceneChanged = true;
    }

    if (sceneChanged) scene.version = Number(scene.version || 0) + 1;
  }
  project.status = project.scenes?.length ? 'planned' : 'planning';
}

function buildProduceContext(project, scene, shot, videoPacketCompiler, requestedMode) {
  const referenceMode = cinematicVideoReferenceMode(requestedMode ?? shot.videoReferenceMode);
  const attempts = (project.generationAttempts || []).filter(attempt => (
    attempt.shotId === shot.id
    && ['cinematic_motion_preview', 'cinematic_draft_clip', 'cinematic_final_clip'].includes(attempt.operation)
  ));
  const approvedSource = shot.approvedStoryboardSource || null;
  const source = approvedSource?.providerOutputProvenance
    ? {
        ...approvedSource,
        videoCompatibility: deriveStoryboardVideoCompatibility({
          providerOutputProvenance: approvedSource.providerOutputProvenance
        })
      }
    : approvedSource;
  const activePlan = (project.storyPlanVersions || []).find(version => version.id === project.activeStoryPlanVersionId) || null;
  const storyboardAttempt = (project.generationAttempts || []).find(attempt => (
    attempt.id === shot.approvedStoryboardAttemptId
    && attempt.operation === 'cinematic_storyboard_still'
  )) || null;
  const videoPacket = videoPacketCompiler.compile({
    project,
    scene,
    shot,
    approvedStoryboardSource: source,
    storyboardAttempt,
    referenceMode
  });
  const blockingFinding = videoPacket.findings.find(finding => finding.severity === 'blocking');
  const timelineDependency = (project.timelineVersions || []).flatMap(timeline => timeline.entries || [])
    .find(entry => (
      entry.shotId === shot.id
      && ['source_changed', 'packet_changed'].includes(entry.downstreamSourceStatus)
    ));
  return {
    projectId: project.id,
    projectVersion: project.version,
    sceneId: scene.id,
    shotId: shot.id,
    shotVersion: shot.version || 1,
    approvedStoryboardSource: source,
    referenceMode,
    generationEligible: (['looks_only', 'text_only'].includes(referenceMode) || Boolean(source)) && !blockingFinding,
    blockingReason: blockingFinding?.code || null,
    videoPacket,
    directingContract: {
      visibleMoment: shot.visibleMoment || '',
      subjectAction: shot.subjectAction || shot.blocking || '',
      emotionalTarget: shot.emotionalTarget || '',
      performanceCue: shot.performanceCue || shot.performance || '',
      continuityEntry: shot.continuityEntry || '',
      continuityExit: shot.continuityExit || '',
      transitionToNext: shot.transitionToNext || scene.transitionIntent || '',
      dialogueCues: structuredClone(shot.dialogueCues || []),
      audioCues: structuredClone(shot.audioCues || []),
      characterAliases: structuredClone(activePlan?.characterAliases || [])
    },
    videoAttempts: attempts.map(attempt => ({
      id: attempt.id,
      operation: attempt.operation,
      status: attempt.status,
      generationJobId: attempt.generationJobId || null,
      providerTaskId: attempt.providerTaskId || null,
      providerId: attempt.providerId || null,
      modelId: attempt.modelId || null,
      quoteId: attempt.quoteId || null,
      reservationId: attempt.reservationId || null,
      qualificationAuthorizationId: attempt.qualificationAuthorizationId || null,
      developmentPocUnverified: attempt.developmentPocUnverified === true,
      developmentPocCredits: attempt.developmentPocCredits || null,
      developmentPocWarningCode: attempt.developmentPocWarningCode || null,
      keyframeContractFingerprint: attempt.keyframeContractFingerprint || null,
      videoPacketFingerprint: attempt.videoPacketFingerprint || null,
      videoSourceFingerprint: attempt.videoSourceFingerprint || null,
      renderDurationMs: Number(attempt.renderDurationMs || 0) || null,
      outputAsset: attempt.outputAsset || null,
      settlementStatus: attempt.settlementStatus || null,
      reviewDecision: attempt.reviewDecision || 'pending',
      downstreamSourceStatus: attempt.downstreamSourceStatus || (
        ['looks_only', 'text_only'].includes(attempt.referenceMode) || attempt.sourceFingerprint === source?.sourceFingerprint ? 'current' : 'source_changed'
      )
    })),
    timelineDependencyStatus: timelineDependency?.downstreamSourceStatus || 'current'
  };
}

const SHOT_DIRECTION_FIELDS = [
  'title', 'purpose', 'durationMs', 'framing', 'cameraAngle', 'cameraMovement',
  'lensIntent', 'blocking', 'performance', 'gaze', 'lighting', 'environment',
  'audioIntent', 'prompt', 'visibleMoment', 'subjectAction', 'emotionalTarget',
  'performanceCue', 'continuityEntry', 'continuityExit', 'transitionToNext'
];

function normalizeShotDirection(input, current) {
  const normalized = {};
  for (const field of SHOT_DIRECTION_FIELDS) {
    if (field === 'durationMs') {
      const value = Math.round(Number(input.durationMs ?? current.durationMs));
      if (!Number.isFinite(value) || value < 500 || value > 20000) {
        throw new CinematicError('cinematic_shot_duration_invalid', 'Shot duration must be between 0.5 and 20 seconds.');
      }
      normalized[field] = value;
      continue;
    }
    const value = String(input[field] ?? current[field] ?? '').trim();
    if (field === 'prompt' && !value
      && !String(input.visibleMoment ?? current.visibleMoment ?? '').trim()
      && !String(input.subjectAction ?? current.subjectAction ?? '').trim()) {
      throw new CinematicError('cinematic_shot_prompt_required', 'A Shot direction or opening/action description is required.');
    }
    normalized[field] = value;
  }
  return normalized;
}

function normalizeAdditionalMotionDirection(value) {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  if (Array.from(normalized).length > 300) {
    throw new CinematicError(
      'cinematic_motion_direction_too_long',
      'Additional motion direction cannot exceed 300 characters.'
    );
  }
  return normalized;
}

function sanitizeOperationalProject(project) {
  return {
    projectId: project.id,
    ownerUserId: project.ownerUserId,
    ownerUsername: project.ownerUsername,
    title: project.title,
    activeStage: project.activeStage,
    status: project.status,
    version: project.version,
    activeStoryPlanVersionId: project.activeStoryPlanVersionId,
    activeTimelineVersionId: project.activeTimelineVersionId,
    scenes: (project.scenes || []).map(scene => ({
      id: scene.id,
      title: scene.title,
      durationMs: scene.durationMs,
      shots: (scene.shots || []).map(shot => ({
        id: shot.id,
        version: shot.version,
        storyboardStatus: shot.storyboardStatus,
        approvedStoryboardAssetVersionId: shot.approvedStoryboardSource?.assetVersionId || null,
        storyboardSourceJobId: shot.approvedStoryboardSource?.sourceJobId || null
      }))
    })),
    attempts: (project.generationAttempts || []).map(attempt => ({
      id: attempt.id,
      sceneId: attempt.sceneId,
      shotId: attempt.shotId,
      operation: attempt.operation,
      status: attempt.status,
      generationJobId: attempt.generationJobId || null,
      providerTaskId: attempt.providerTaskId || null,
      quoteId: attempt.quoteId || null,
      reservationId: attempt.reservationId || null,
      settlementId: attempt.settlementId || null,
      downstreamSourceStatus: attempt.downstreamSourceStatus || 'current'
    })),
    timelineVersions: structuredClone(project.timelineVersions || []),
    updatedAt: project.updatedAt
  };
}

function normalizeStringList(value, max) {
  if (Array.isArray(value)) return [...new Set(value.map(item => String(item).trim()).filter(Boolean))].slice(0, max);
  return String(value || '').split(',').map(item => item.trim()).filter(Boolean).slice(0, max);
}

function assertExpectedVersion(project, expectedVersion) {
  if (Number(expectedVersion) !== project.version) {
    throw new CinematicError('cinematic_version_conflict', 'The Project changed in another session.', 409, { currentVersion: project.version });
  }
}

function updateStoryOutfitSelection(project, target, selected) {
  if (!selected || typeof selected !== 'object' || Array.isArray(selected)) {
    throw new CinematicError('cinematic_story_outfit_invalid', 'Choose outfits for the project cast.', 400);
  }
  const choices = Object.entries(selected);
  for (const [personId, outfitId] of choices) {
    const person = project.castAssignments.find(item => item.id === personId && item.active !== false);
    if (!person || typeof outfitId !== 'string' || (outfitId && !person.storyOutfits?.some(item => item.id === outfitId))) {
      throw new CinematicError('cinematic_story_outfit_invalid', 'Choose an outfit belonging to this character.', 400);
    }
  }
  if (choices.length === Object.keys(target.storyOutfitIds || {}).length
    && choices.every(([id,value]) => target.storyOutfitIds?.[id] === value)) return;
  target.storyOutfitIds = Object.fromEntries(choices);
  target.version = (target.version || 1) + 1;
  target.updatedAt = new Date().toISOString();
  project.version += 1;
}

function assertEditable(project) {
  if (!isCinematicProjectEditable(project)) {
    throw new CinematicError('cinematic_project_not_editable', 'This Cinematic Project is not editable.', 409);
  }
}

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

export const cinematicApplicationService = new CinematicApplicationService();
