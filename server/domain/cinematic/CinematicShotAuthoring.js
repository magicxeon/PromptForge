import { createPrefixedId } from '../../repositories/schemaVersioning.js';
import {storySkillProvenance} from './StorySkillProvenance.js';
import { cinematicWorkflowPolicy } from '../../config/cinematicRewampConfiguration.js';
import { resolveShotCastIds } from './CinematicCastCoverage.js';
import {productionPlanFields} from './CinematicProductionPlan.js';

const SOURCES = new Set(['manual', 'ai_proposal', 'restored', 'legacy']);
const SHOT_DOCUMENT_MAXIMUM = cinematicWorkflowPolicy.authoring.shotDocumentMaximumCharacters;

export function ensureShotAuthoring(project) {
  if (!Array.isArray(project.shotProposals)) project.shotProposals = [];
  if (!Array.isArray(project.scenes)) project.scenes = [];
  for (const scene of project.scenes) {
    if (!Array.isArray(scene.shots)) scene.shots = [];
    if (!Array.isArray(scene.shotOrder)) scene.shotOrder = scene.shots.map(shot => shot.id);
  }
  return project;
}

export function createShotProposal(input, now = new Date().toISOString()) {
  const allowedCharacterIds = new Set(input.allowedCharacterIds || []);
  const maximumShots = integer(input.maximumShots, 1, 24, 20);
  const shots = (Array.isArray(input.shots) ? input.shots : []).slice(0, maximumShots)
    .map((shot, index) => normalizeShotOutline(shot, index, allowedCharacterIds));
  if (!shots.length) fail('cinematic_shots_invalid', 'At least one complete Shot proposal is required.');
  return {
    id: createPrefixedId('cineshotproposal'),
    providerProposalId: text(input.providerProposalId, 160),
    status: 'pending_review',
    sceneId: requiredId(input.sceneId, 'A Scene is required.'),
    ...(input.targetShotId ? { targetShotId: input.targetShotId, sourceShotVersion: input.sourceShotVersion } : {}),
    sourceSceneVersion: integer(input.sourceSceneVersion, 1, Number.MAX_SAFE_INTEGER, 1),
    sourceChapterRevisionId: nullableId(input.sourceChapterRevisionId),
    baseProjectVersion: Number(input.baseProjectVersion) || 0,
    shots,
    warnings: list(input.warnings, 8, 500),
    provenance: normalizeProvenance(input.provenance),
    createdAt: now,
    appliedAt: null,
    discardedAt: null
  };
}

export function applyShotProposal(project, sceneId, proposalId, now = new Date().toISOString()) {
  ensureShotAuthoring(project);
  const scene = findScene(project, sceneId);
  const proposal = project.shotProposals.find(item => item.id === proposalId && item.sceneId === sceneId);
  if (!proposal) fail('cinematic_shot_proposal_not_found', 'Shot proposal not found.', 404);
  if (proposal.status === 'applied') return { proposal, scene };
  if (proposal.status !== 'pending_review') fail('cinematic_shot_proposal_unavailable', 'This Shot proposal is no longer available.', 409);
  if (proposal.sourceSceneVersion !== Number(scene.version || 1)
    || proposal.sourceChapterRevisionId !== (project.activeChapterVersionId || null)
    || (scene.sourceChapterRevisionId && proposal.sourceChapterRevisionId !== scene.sourceChapterRevisionId)) {
    fail('cinematic_shot_proposal_stale', 'The Scene changed after these Shots were proposed. Review or regenerate the Shots.', 409);
  }

  if (proposal.targetShotId) {
    const current = scene.shots.find(item => item.id === proposal.targetShotId);
    if (!current || current.version !== proposal.sourceShotVersion) fail('cinematic_shot_proposal_stale', 'The Shot changed after this revision was proposed.', 409);
    const outline = proposal.shots[0];
    const speakerBindings = outline.characterIds?.length ? [
      ...outline.characterIds.map(id => {
        const existing = current.speakerBindings?.find(binding => binding.castAssignmentId === id);
        const person = project.castAssignments.find(item => item.id === id);
        return existing || {castAssignmentId:id,alias:person?.displayName || id,visible:true};
      }),
      ...(current.speakerBindings || []).filter(binding => !binding.visible && !outline.characterIds.includes(binding.castAssignmentId))
    ] : undefined;
    updateShotDocument(project, sceneId, current.id, { ...outline, speakerBindings, expectedShotVersion: current.version, source: 'ai_proposal' }, now);
    current.environmentAssetId = outline.environmentAssetId || null;
    if (proposal.shots[0].summary) current.summary = proposal.shots[0].summary;
    else delete current.summary;
    current.sourceShotProposalId = proposal.id;
    proposal.status = 'applied'; proposal.appliedAt = now;
    return { proposal, scene };
  }

  const existing = [...scene.shots].sort((left, right) => Number(left.orderKey) - Number(right.orderKey));
  const accepted = proposal.shots.map((outline, index) => {
    const current = existing[index];
    if (!current) return shotFromOutline(outline, index, proposal, scene, now);
    if (current.completed === true) return current;
    const {summary: priorSummary, ...retainedFields} = current;
    return {
      ...retainedFields,
      ...shotDocumentFields(outline, index, proposal),
      ...(current.authorDirectedFields?.includes('cameraDirectionNotes') && {cameraDirectionNotes:current.cameraDirectionNotes}),
      ...(current.authorDirectedFields?.includes('productionPlan') && {productionPlan:current.productionPlan}),
      id: current.id,
      version: Number(current.version || 1) + 1,
      shotDocumentVersion: Number(current.shotDocumentVersion || 0) + 1,
      shotPlanningStatus: hasProductionEvidence(project, current) ? 'review_required' : 'ready',
      updatedAt: now
    };
  });
  for (const retained of existing.slice(proposal.shots.length)) {
    if (retained.completed === true) { accepted.push(retained); continue; }
    accepted.push({
      ...retained,
      orderKey: accepted.length + 1,
      shotPlanningStatus: 'review_required',
      updatedAt: now
    });
  }
  scene.shots = accepted;
  scene.shotOrder = accepted.map(shot => shot.id);
  scene.durationMs = accepted.reduce((total, shot) => total + Number(shot.durationMs || 0), 0);
  scene.version = Number(scene.version || 1) + 1;
  scene.planningStatus = accepted.some(shot => shot.shotPlanningStatus === 'review_required') ? 'review_required' : 'ready';
  scene.updatedAt = now;
  proposal.status = 'applied';
  proposal.appliedAt = now;
  project.status = 'planning';
  return { proposal, scene };
}

export function discardShotProposal(project, sceneId, proposalId, now = new Date().toISOString()) {
  ensureShotAuthoring(project);
  findScene(project, sceneId);
  const proposal = project.shotProposals.find(item => item.id === proposalId && item.sceneId === sceneId);
  if (!proposal) fail('cinematic_shot_proposal_not_found', 'Shot proposal not found.', 404);
  if (proposal.status === 'pending_review') {
    proposal.status = 'discarded';
    proposal.discardedAt = now;
  }
  return proposal;
}

export function createManualShot(project, sceneId, { maximumShots = 20, establishing = false, draft } = {}, now = new Date().toISOString()) {
  ensureShotAuthoring(project);
  const scene = findScene(project, sceneId);
  const suggestion = establishing ? scene.productionPlan?.establishingSuggestion : '';
  if (establishing && (!suggestion || scene.shots.some(item => item.productionPlan?.kind === 'establishing'))) {
    fail('cinematic_establishing_shot_unavailable', 'This Scene has no pending establishing Shot suggestion.', 409);
  }
  if (scene.shots.length >= maximumShots) fail('cinematic_shot_limit', `A Scene supports at most ${maximumShots} Shots.`, 409);
  const index = scene.shots.length;
  const durationMs = wholeShotDuration(Number(scene.durationMs || 5000) / (index + 1));
  if (draft !== undefined && (establishing || typeof draft?.title !== 'string' || !draft.title.trim() || draft.title.length > 120
    || typeof draft.shotDocument !== 'string' || !draft.shotDocument.trim() || !Array.isArray(draft.characterIds)
    || !Number.isInteger(draft.durationMs) || draft.durationMs < 1000 || draft.durationMs > 20000 || draft.durationMs % 1000)) {
    fail('cinematic_shots_invalid', 'A Shot needs a title, a document and a whole-second duration between 1 and 20 seconds.');
  }
  const outline = normalizeShotOutline(draft ?? {
    title: suggestion ? suggestion.slice(0, 120) : `Shot ${index + 1}`,
    purpose: suggestion || scene.objective || scene.synopsis || scene.storyChange || '',
    durationMs,
    shotDocument: createShotDocumentTemplate(scene, durationMs, suggestion),
    ...(establishing && {productionPlan:{
      importance:'supporting', reason:'The opening orients the viewer after the change of place or time.',
      kind:'establishing', model:'standard', modelReason:'The opening can establish the setting in a single view.',
      establishingSuggestion:''
    }}),
    characterIds: scene.castMode === 'none' ? [] : scene.castAssignmentIds || []
  }, index, new Set(scene.castAssignmentIds || []));
  const shot = shotFromOutline(outline, index, { id: null }, scene, now);
  shot.source = 'manual';
  shot.shotPlanningStatus = 'draft';
  if (establishing) {
    scene.shots.sort((left, right) => left.orderKey - right.orderKey);
    scene.shots.unshift(shot);
    scene.shots.forEach((item, position) => { item.orderKey = position + 1; });
    scene.productionPlan = {...scene.productionPlan, establishingSuggestion:''};
  } else scene.shots.push(shot);
  scene.shotOrder = scene.shots.map(item => item.id);
  scene.durationMs = scene.shots.reduce((total, item) => total + Number(item.durationMs || 0), 0);
  scene.version = Number(scene.version || 1) + 1;
  scene.planningStatus = 'draft';
  scene.updatedAt = now;
  project.status = 'planning';
  return { scene, shot };
}

export function writeShotPromptOverride(shot, value) {
  shot.videoPromptOverride = value === null ? null : validatedShotPrompt(value);
}

export function validatedShotPrompt(value, template) {
  const {firstFramePromptMaximumCharacters, videoPromptMaximumCharacters} = cinematicWorkflowPolicy.authoring;
  const limit = template === 'still' ? firstFramePromptMaximumCharacters : videoPromptMaximumCharacters;
  if (typeof value?.text !== 'string' || !value.text.trim()
    || value.text.length > limit
    || !/^[a-f0-9]{64}$/.test(value.sourceFingerprint || '')) {
    fail('cinematic_video_prompt_invalid', 'Video Prompt or its source revision is invalid.');
  }
  const trace = storySkillProvenance(value.provenance);
  return { text: value.text, sourceFingerprint: value.sourceFingerprint, ...(trace.selectionVersion && {provenance:trace}) };
}

export function updateShotDocument(project, sceneId, shotId, input, now = new Date().toISOString()) {
  ensureShotAuthoring(project);
  const scene = findScene(project, sceneId);
  const shot = scene.shots.find(item => item.id === shotId);
  if (!shot) fail('cinematic_shot_not_found', 'Shot not found.', 404);
  if (Number(input?.expectedShotVersion) !== Number(shot.version || 1)) {
    fail('cinematic_shot_version_conflict', 'The Shot changed in another session.', 409);
  }
  const title = text(input?.title, 120);
  const durationMs = wholeShotDuration(input?.durationMs ?? shot.durationMs);
  const shotDocument = withShotDuration(checkedShotDocument(input?.shotDocument), durationMs);
  if (!title) fail('cinematic_shot_title_required', 'Shot title is required.');
  if (!shotDocument.trim()) fail('cinematic_shot_document_required', 'Shot direction is required.');
  if (input.cameraDirectionNotes !== undefined && (typeof input.cameraDirectionNotes !== 'string' || input.cameraDirectionNotes.length > 2000)) {
    fail('cinematic_camera_direction_invalid', 'Use up to 2000 characters for Shot camera direction.');
  }
  if (input.speakerBindings !== undefined) {
    if (!Array.isArray(input.speakerBindings) || input.speakerBindings.length > 24) {
      fail('cinematic_shot_cast_invalid', 'Choose at most 24 Scene Characters.');
    }
    const allowed = new Set(scene.castMode === 'none' ? [] : scene.castAssignmentIds || []);
    const aliases = new Set();
    const ids = new Set();
    shot.speakerBindings = input.speakerBindings.map(binding => {
      const alias = text(binding.alias, 120);
      const id = String(binding.castAssignmentId || '');
      if (!alias || aliases.has(alias) || ids.has(id) || !allowed.has(id)
        || !(project.castAssignments || []).some(item => item.id === id && item.active !== false)
        || typeof binding.visible !== 'boolean') {
        fail('cinematic_shot_cast_invalid', 'Each speaker needs a unique name and an active Scene Character.');
      }
      aliases.add(alias); ids.add(id);
      return { alias, castAssignmentId: id, visible: binding.visible };
    });
    shot.castAssignmentIds = shot.speakerBindings.filter(item => item.visible).map(item => item.castAssignmentId);
    shot.castMode = shot.castAssignmentIds.length ? 'selected' : 'none';
  } else if (!shot.speakerBindings) {
    shot.speakerBindings = resolveShotCastIds(scene, shot).map(id => ({
      castAssignmentId: id, alias: (project.castAssignments || []).find(item => item.id === id)?.displayName || id, visible: true
    }));
  }
  if (input.videoPromptOverride !== undefined) writeShotPromptOverride(shot, input.videoPromptOverride);
  if (input.productionPlan !== undefined) {
    const {productionPlan} = productionPlanFields(input.productionPlan);
    const authored = shot.authorDirectedFields || [];
    if (input.source !== 'ai_proposal' && JSON.stringify(productionPlan) !== JSON.stringify(shot.productionPlan)) {
      shot.authorDirectedFields = [...new Set([...authored, 'productionPlan'])];
    }
    if (input.source !== 'ai_proposal' || !authored.includes('productionPlan')) shot.productionPlan = productionPlan;
  }
  if (input.cameraDirectionNotes !== undefined) {
    const notes = input.cameraDirectionNotes.trim();
    const authored = shot.authorDirectedFields || [];
    if (input.source !== 'ai_proposal' && notes !== (shot.cameraDirectionNotes || '') && !authored.includes('cameraDirectionNotes')) {
      shot.authorDirectedFields = [...authored, 'cameraDirectionNotes'];
    }
    if (input.source !== 'ai_proposal' || !authored.includes('cameraDirectionNotes')) {
      shot.cameraDirectionNotes = notes;
    }
  }
  shot.title = title;
  shot.durationMs = durationMs;
  if (shotDocument !== shot.shotDocument) delete shot.summary;
  shot.shotDocument = shotDocument;
  shot.manualStoryboard = false;
  shot.shotDocumentVersion = Number(shot.shotDocumentVersion || 0) + 1;
  shot.source = SOURCES.has(input?.source) ? input.source : (SOURCES.has(shot.source) ? shot.source : 'manual');
  shot.shotPlanningStatus = 'ready';
  shot.version = Number(shot.version || 1) + 1;
  shot.updatedAt = now;
  scene.durationMs = scene.shots.reduce((total, item) => total + Number(item.durationMs || 0), 0);
  scene.version = Number(scene.version || 1) + 1;
  scene.planningStatus = scene.shots.some(item => item.shotPlanningStatus === 'review_required') ? 'review_required' : 'ready';
  scene.updatedAt = now;
  return { scene, shot };
}

export function resolveShotDocument(shot, scene, cast = []) {
  if (typeof shot?.shotDocument === 'string' && shot.shotDocument.trim()) return shot.shotDocument;
  const durationMs = integer(shot?.durationMs, 500, 20000, 5000);
  const parts = [
    'ระยะเวลาช็อต',
    `${formatSeconds(durationMs)} วินาที`,
    '',
    'ฉาก',
    text(scene?.synopsis || scene?.storyChange || shot?.purpose, 4000),
    '',
    'ภาพเปิด',
    text(shot?.visibleMoment || shot?.continuityEntry, 2000),
    '',
    'กล้อง',
    [shot?.framing, shot?.cameraAngle, shot?.cameraMovement, shot?.lensIntent].map(value => text(value, 1000)).filter(Boolean).join('. '),
    '',
    'การแสดงตามช่วงเวลา',
    `[0.0-${formatSeconds(durationMs)} sec]`,
    [shot?.blocking, shot?.performance, shot?.gaze, shot?.prompt].map(value => text(value, 4000)).filter(Boolean).join('\n'),
    '',
    'บทพูดและสีหน้า',
    dialogueText(shot?.dialogueCues, cast),
    '',
    'เสียง',
    text(shot?.audioIntent, 2000),
    '',
    'ความต่อเนื่องและข้อกำหนด',
    (Array.isArray(shot?.continuityNotes) ? shot.continuityNotes : []).map(value => text(value, 500)).filter(Boolean).join('\n')
  ];
  return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function createShotDocumentTemplate(scene, durationMs, opening = '') {
  const duration = formatSeconds(durationMs);
  return [
    'ระยะเวลาช็อต', `${duration} วินาที`, '',
    'ฉาก', text(scene?.synopsis || scene?.storyChange, 4000), '',
    'ภาพเปิด', opening, '',
    'กล้อง', '', '',
    'สไตล์ภาพและแสง', '', '',
    'การแสดงตามช่วงเวลา', `[0.0-${duration} sec]`, '', '',
    'บทพูดและสีหน้า', '', '',
    'เสียง', '', '',
    'ความต่อเนื่องและข้อกำหนด',
    [scene?.entryState, scene?.exitState, scene?.transitionIntent].map(value => text(value, 1000)).filter(Boolean).join('\n')
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function shotFromOutline(outline, index, proposal, scene, now) {
  return {
    id: createPrefixedId('cineshot'),
    version: 1,
    ...shotDocumentFields(outline, index, proposal),
    framing: '', cameraAngle: '', cameraMovement: '', lensIntent: '', blocking: '', performance: '', gaze: '',
    lighting: '', environment: scene.environmentPrompt || '', audioIntent: '', prompt: '', wardrobeLookIds: [],
    continuityNotes: [], storyboardStatus: 'draft', approvedVideoAttemptId: null,
    shotDocumentVersion: 1,
    shotPlanningStatus: 'ready',
    createdAt: now,
    updatedAt: now
  };
}

function shotDocumentFields(outline, index, proposal) {
  const durationMs = wholeShotDuration(outline.durationMs);
  return {
    orderKey: index + 1,
    title: outline.title,
    purpose: outline.purpose,
    environmentAssetId: outline.environmentAssetId || null,
    ...(outline.summary && {summary:outline.summary}),
    durationMs,
    shotDocument: withShotDuration(outline.shotDocument, durationMs),
    ...(outline.cameraDirectionNotes !== undefined && {cameraDirectionNotes:outline.cameraDirectionNotes}),
    ...productionPlanFields(outline.productionPlan),
    source: 'ai_proposal',
    sourceShotProposalId: proposal.id || null,
    castAssignmentIds: outline.characterIds
  };
}

function normalizeShotOutline(value, index, allowedCharacterIds) {
  if ((value?.characterIds || []).some(id => !allowedCharacterIds.has(id))) {
    fail('cinematic_shot_cast_invalid', 'The proposed Shot includes a Character outside this Scene.');
  }
  const durationMs = wholeShotDuration(value?.durationMs);
  const shotDocument = withShotDuration(checkedShotDocument(value?.shotDocument), durationMs) || `ระยะเวลาช็อต\n${durationMs / 1000} วินาที`;
  return {
    title: text(value?.title, 120) || `Shot ${index + 1}`,
    purpose: text(value?.purpose, 1000),
    environmentAssetId: text(value?.environmentAssetId, 160),
    ...(value?.cameraDirectionNotes !== undefined && {cameraDirectionNotes:text(value.cameraDirectionNotes,2000)}),
    ...productionPlanFields(value?.productionPlan),
    summary: value?.summary?.th && value?.summary?.en
      ? {th:text(value.summary.th,600),en:text(value.summary.en,600)} : undefined,
    durationMs,
    shotDocument,
    characterIds: [...new Set((Array.isArray(value?.characterIds) ? value.characterIds : [])
      .map(id => String(id || '').trim()).filter(id => allowedCharacterIds.has(id)))].slice(0, 24)
  };
}

export function hasProductionEvidence(project, shot) {
  return Boolean(shot.approvedStoryboardSource || shot.approvedStoryboardAttemptId || shot.approvedVideoAttemptId
    || (project.generationAttempts || []).some(attempt => attempt.shotId === shot.id));
}
function findScene(project, sceneId) {
  const scene = project.scenes.find(item => item.id === sceneId);
  if (!scene) fail('cinematic_scene_not_found', 'Scene not found.', 404);
  return scene;
}
function dialogueText(cues, cast) {
  return (Array.isArray(cues) ? cues : []).map(cue => {
    const speaker = cast.find(item => item.id === cue.speakerCastAssignmentId)?.displayName
      || cue.offscreenVoiceRole || cue.speakerCastAssignmentId || 'Character';
    const start = Number(cue.startOffsetMs || 0) / 1000;
    const end = start + Math.max(0.5, Number(cue.estimatedDurationMs || 1000) / 1000);
    return `[${start}-${end} sec] ${speaker}${cue.delivery ? ` (${cue.delivery})` : ''}: ${String(cue.text || '')}`;
  }).join('\n');
}
function normalizeProvenance(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    ...storySkillProvenance(value),
    provider: text(value.provider, 80),
    model: text(value.model, 120),
    responseId: nullableId(value.responseId),
    fallbackUsed: Boolean(value.fallbackUsed),
    fallbackReason: nullableId(value.fallbackReason)
  };
}
function wholeShotDuration(value) {
  const durationMs = Number(value);
  return Number.isFinite(durationMs) && durationMs > 0
    ? Math.min(20000, Math.ceil(durationMs / 1000) * 1000)
    : 5000;
}
function withShotDuration(document, durationMs) {
  return document.replace(/^((?:SHOT DURATION|ระยะเวลาช็อต)(?:[ \t]*:[ \t]*|[ \t]*\r?\n[ \t]*))\d+(?:\.\d+)?(?=[ \t]*(?:s(?:ec(?:onds?)?)?\b|วินาที|$))/im,
    (_, heading) => heading + durationMs / 1000);
}
function formatSeconds(durationMs) { return (Math.round(durationMs / 100) / 10).toFixed(durationMs % 1000 === 0 ? 0 : 1); }
function requiredId(value, message) { const id = nullableId(value); if (!id) fail('cinematic_scene_required', message, 409); return id; }
function nullableId(value) { const normalized = text(value, 180); return normalized || null; }
function checkedShotDocument(value) {
  const document = String(value || '');
  if (document.length > SHOT_DOCUMENT_MAXIMUM) {
    fail('cinematic_shot_document_too_long', `Shot direction must not exceed ${SHOT_DOCUMENT_MAXIMUM} characters.`);
  }
  return document;
}
function text(value, maximum) { return String(value || '').trim().slice(0, maximum); }
function list(value, maximum, length) { return (Array.isArray(value) ? value : []).slice(0, maximum).map(item => text(item, length)).filter(Boolean); }
function integer(value, minimum, maximum, fallback) { const parsed = Math.round(Number(value)); return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback; }
function fail(code, message, statusCode = 400) { const error = new Error(message); error.code = code; error.statusCode = statusCode; throw error; }
