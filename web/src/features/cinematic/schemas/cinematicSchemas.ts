import { z } from 'zod';

export const writingSkillTrace = {
  selectedSkillVersions:z.record(z.string(),z.number().int().positive()).optional(),
  selectionVersion:z.number().int().positive().optional()
};
export const cinematicLookRemovalImpactSchema = z.object({
  projectId: z.string(), projectVersion: z.number(), fingerprint: z.string(),
  items: z.array(z.object({ projectId: z.string(), title: z.string(), version: z.number(),
    sceneIds: z.array(z.string()), shotIds: z.array(z.string()) }))
});

export const storyboardRenderStyleSchema = z.enum(['concept_sketch_v1', 'photorealistic_storyboard_v1', 'faceless_previs_v1', 'white_previs_v1']);
export const isStoryboardCompositionStyle = (value: unknown) => storyboardRenderStyleSchema.safeParse(value).success;
import { cinematicCastReferenceSchema, promptBudgetSchema } from '../../generation/schemas/generationSchemas';
import { videoQuoteSchema, videoTaskSchema } from '../../generation/schemas/videoGenerationSchemas';

export const cinematicPromptPreflightSchema = z.object({
  projectId: z.string(), projectVersion: z.number(), hasMore: z.boolean(),
  items: z.array(z.object({ sceneId: z.string(), shotId: z.string(), title: z.string(),
    scope: z.literal('provisional'), promptBudget: promptBudgetSchema.nullable(), errorCode: z.string().nullable() }))
});

export const cinematicStageSchema = z.enum([
  'setup',
  'cast',
  'story-plan',
  'storyboard',
  'produce',
  'finish'
]);

export const cinematicChapterDurationValues = [20, 30, 45, 60, 90, 120] as const;
export const cinematicChapterDurationSchema = z.union([
  z.literal(20), z.literal(30), z.literal(45),
  z.literal(60), z.literal(90), z.literal(120)
]);

export const cinematicStoryRoleSlotSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(80),
  importance: z.enum(['required', 'optional']),
  storyFunction: z.string().max(240),
  relationshipHint: z.string().max(160),
  objective: z.string().max(240).optional(),
  emotionalArc: z.string().max(240).optional(),
  personalityTraits: z.array(z.string().max(80)).max(6).optional(),
  performanceDirection: z.string().max(320).optional()
});

export const cinematicSetupDraftSchema = z.object({
  clientDraftId: z.string().min(1),
  projectName: z.string().max(120),
  format: z.enum(['short-film', 'mini-series']).default('mini-series'),
  aspectRatio: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
  platform: z.enum(['tiktok', 'youtube-shorts', 'reels', 'multi-platform']),
  durationSeconds: cinematicChapterDurationSchema,
  seasonEnabled: z.boolean().default(false),
  seasonCount: z.number().int().min(1).max(8).default(1),
  chapterCount: z.number().int().min(1).max(24).default(1),
  chaptersPerSeason: z.array(z.number().int().min(1).max(24)).min(1).max(8).default([1]),
  storyBrief: z.string().max(10000),
  storyBriefImport: z.object({ fileName: z.string().min(1).max(255), edited: z.boolean() }).nullable().optional(),
  creativeDirection: z.string().max(10000),
  videoDirection: z.string().max(4000).optional(),
  genre: z.string().min(1).max(40),
  audienceFeeling: z.string().min(1).max(40),
  pacing: z.string().min(1).max(40),
  genres: z.array(z.string().max(40)).min(1).max(3).optional(),
  audienceFeelings: z.array(z.string().max(40)).min(1).max(3).optional(),
  pacingTraits: z.array(z.string().max(40)).min(1).max(3).optional(),
  storyCountryStyle: z.string().min(1).max(40).optional(),
  storyPeriod: z.string().min(1).max(40).default('contemporary'),
  endingIntent: z.enum(['resolved', 'hopeful', 'twist', 'cliffhanger']),
  mode: z.enum(['simple', 'advanced']),
  castPlanningMode: z.enum(['ai-recommended', 'solo', 'duo', 'manual']).default('ai-recommended'),
  storyRoleSlots: z.array(cinematicStoryRoleSlotSchema).max(4).default([]),
  activeStage: cinematicStageSchema,
  updatedAt: z.string()
});

export type CinematicSetupDraft = z.infer<typeof cinematicSetupDraftSchema>;

export const cinematicStoryEnhancementSchema = z.object({
  purpose: z.enum(['story', 'roles']).optional(),
  enhancementId: z.string().min(1),
  enhancedStoryBrief: z.string().min(1).max(10000),
  creativeDirection: z.string().max(10000),
  premise: z.string(),
  conflict: z.string(),
  emotionalArc: z.string(),
  ending: z.string(),
  candidateScenes: z.array(z.string()).max(5),
  recommendedRoles: z.array(cinematicStoryRoleSlotSchema).max(4),
  warnings: z.array(z.string()),
  provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }),
  billingStatus: z.enum(['qualification_no_charge', 'paid', 'settlement_pending']),
  writingOperationId: z.string().optional(), chargedCredits: z.number().nonnegative().optional()
});

export type CinematicStoryEnhancement = z.infer<typeof cinematicStoryEnhancementSchema>;

export const cinematicFullStoryRevisionSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().positive(),
  parentRevisionId: z.string().nullable(),
  content: z.string().min(1).max(50000),
  source: z.enum(['manual', 'ai', 'restore']),
  importFileName: z.string().max(255).optional(),
  importEdited: z.boolean().optional(),
  revisionInstruction: z.string().max(2000),
  status: z.enum(['active', 'confirmed', 'superseded']),
  provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }).nullable(),
  characterIds: z.array(z.string()).max(24).optional(),
  createdAt: z.string().datetime()
});

const characterEvidenceSchema = z.object({sourceIndex:z.number().int().nonnegative(), title:z.string(), quote:z.string()});
const storyCharacterDetailsSchema = z.object({
  aliases:z.array(z.string()).max(12),
  appearance:z.string().max(2000),
  wardrobe:z.string().max(2000),
  development:z.string().max(2000),
  mentionedOnly:z.boolean(),
  evidence:z.array(characterEvidenceSchema).max(6)
});
export type StoryCharacterDetails = z.infer<typeof storyCharacterDetailsSchema>;

export const missingShotPlansSchema = z.array(z.object({episode:z.string(),scene:z.string(),shot:z.string()}));
export const cinematicFullStoryProposalSchema = z.object({
  proposalId: z.string().min(1),
  fullStory: z.string().min(1).max(50000),
  characters: z.array(z.object({
    existingCharacterId: z.string().nullable(),
    displayName: z.string().min(1).max(120),
    storyRole: z.string().max(240),
    storyImportance: z.enum(['protagonist', 'supporting']),
    objective: z.string().max(1000),
    motivation: z.string().max(1000),
    pressure: z.string().max(1000),
    personalityTraits: z.array(z.string().max(120)).max(6),
    emotionalBaseline: z.string().max(500),
    dialogueStyle: z.string().max(500),
    performanceDirection: z.string().max(1000),
    ...storyCharacterDetailsSchema.partial().shape,
    suggestedAppearance:z.string().max(1000).optional()
  })).max(24).default([]),
  warnings: z.array(z.string()).max(8),
  sourceKey:z.string().optional(),
  sourceTitles:z.array(z.string()).optional(),
  missingShotPlans:missingShotPlansSchema.optional(),
  provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }),
  billingStatus: z.enum(['qualification_no_charge', 'free', 'paid', 'settlement_pending']),
  writingOperationId: z.string().optional(), chargedCredits: z.number().nonnegative().optional()
});

export type CinematicFullStoryRevision = z.infer<typeof cinematicFullStoryRevisionSchema>;
export type CinematicFullStoryProposal = z.infer<typeof cinematicFullStoryProposalSchema>;

export const cinematicChapterRevisionSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().positive(),
  parentRevisionId: z.string().nullable(),
  title: z.string().min(1).max(120),
  story: z.string().max(50000),
  source: z.enum(['manual', 'ai', 'regenerate', 'restore', 'legacy']),
  revisionInstruction: z.string().max(2000),
  sourceFullStoryRevisionId: z.string().nullable(),
  status: z.enum(['active', 'superseded']),
  provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }).nullable(),
  createdAt: z.string().datetime()
});

export const cinematicChapterProposalSchema = z.object({
  id: z.string().min(1),
  providerProposalId: z.string(),
  scope: z.enum(['all', 'selected']),
  status: z.enum(['pending_review', 'applied', 'discarded']),
  sourceFullStoryRevisionId: z.string().nullable(),
  targetProjectId: z.string().min(1),
  instruction: z.string().max(2000),
  baseChapterVersions: z.array(z.object({
    projectId: z.string().min(1), version: z.number().int().nonnegative(), activeChapterVersionId: z.string().nullable()
  })).max(120),
  chapters: z.array(z.object({
    projectId: z.string().nullable(), order: z.number().int().positive(),
    seasonNumber: z.number().int().positive().default(1), chapterNumber: z.number().int().nonnegative().default(1),
    title: z.string().min(1), story: z.string().max(50000)
  })).min(1).max(120),
  warnings: z.array(z.string()).max(8),
  provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }).nullable(),
  createdAt: z.string().datetime(),
  appliedAt: z.string().datetime().nullable(),
  discardedAt: z.string().datetime().nullable(),
  appliedProjectIds: z.array(z.string()).optional()
});

export type CinematicChapterRevision = z.infer<typeof cinematicChapterRevisionSchema>;
export type CinematicChapterProposal = z.infer<typeof cinematicChapterProposalSchema>;

export const cinematicProductionPlanSchema = z.object({
  importance: z.enum(['key','supporting']),
  reason: z.string().max(1000),
  kind: z.enum(['establishing','narrative','emotional','fight','effects']),
  model: z.enum(['standard','seedance-2.5']),
  modelReason: z.string().max(1000),
  establishingSuggestion: z.string().max(1000)
});
export type CinematicProductionPlan = z.infer<typeof cinematicProductionPlanSchema>;

export const cinematicSceneOutlineSchema = z.object({
  productionPlan: cinematicProductionPlanSchema.optional(),
  sceneEvents:z.array(z.string()).optional(), lighting:z.string().optional(), audioIntent:z.string().optional(),
  blockingMap:z.string().max(2000).optional(),
  sourceStartParagraph:z.number().int().positive().optional(),sourceEndParagraph:z.number().int().positive().optional(),
  title: z.string().min(1).max(120),
  synopsis: z.string().max(4000),
  purpose: z.enum(['dialogue', 'action', 'montage', 'establishing', 'atmosphere', 'transition', 'dramatic']),
  objective: z.string().max(1000),
  location: z.string().max(240),
  time: z.string().max(160),
  weather: z.string().max(160),
  environment: z.string().max(2500),
  entryState: z.string().max(1000),
  exitState: z.string().max(1000),
  emotionalStart: z.string().max(500),
  emotionalEnd: z.string().max(500),
  transitionIntent: z.string().max(500),
  targetDurationSeconds: z.number().int().min(5).max(120),
  dialogueTargetPercent: z.number().int().min(0).max(100),
  characterIds: z.array(z.string()).max(24)
});

export const cinematicSceneProposalSchema = z.object({
  id: z.string().min(1),
  providerProposalId: z.string(),
  status: z.enum(['pending_review', 'applied', 'discarded']),
  sourceChapterRevisionId: z.string().min(1),
  baseProjectVersion: z.number().int().nonnegative(),
  scenes: z.array(cinematicSceneOutlineSchema).min(1).max(24),
  warnings: z.array(z.string()).max(8),
  provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }).nullable(),
  createdAt: z.string().datetime(),
  appliedAt: z.string().datetime().nullable(),
  discardedAt: z.string().datetime().nullable()
});

export type CinematicSceneProposal = z.infer<typeof cinematicSceneProposalSchema>;

export const cinematicShotOutlineSchema = z.object({
  productionPlan: cinematicProductionPlanSchema.optional(),
  title: z.string().min(1).max(120),
  purpose: z.string().max(1000),
  durationMs: z.number().int().min(500).max(20000),
  shotDocument: z.string().min(1).max(50000),
  cameraDirectionNotes:z.string().max(2000).optional(),
  characterIds: z.array(z.string()).max(24)
});

export const cinematicShotProposalSchema = z.object({
  targetShotId: z.string().optional(),
  sourceShotVersion: z.number().int().positive().optional(),
  id: z.string().min(1),
  providerProposalId: z.string(),
  status: z.enum(['pending_review', 'applied', 'discarded']),
  sceneId: z.string().min(1),
  sourceSceneVersion: z.number().int().positive(),
  sourceChapterRevisionId: z.string().nullable(),
  baseProjectVersion: z.number().int().nonnegative(),
  shots: z.array(cinematicShotOutlineSchema).min(1).max(24),
  warnings: z.array(z.string()).max(8),
  provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }).nullable(),
  createdAt: z.string().datetime(),
  appliedAt: z.string().datetime().nullable(),
  discardedAt: z.string().datetime().nullable()
});

export type CinematicShotProposal = z.infer<typeof cinematicShotProposalSchema>;

export const cinematicWardrobeSuggestionSchema = z.object({
  lookName: z.string().min(1).max(100),
  wardrobeDirection: z.string().min(1).max(1200),
  garments: z.object({
    upper: z.string(), lower: z.string(), outerwear: z.string(), footwear: z.string(),
    accessories: z.array(z.string())
  }),
  palette: z.array(z.string()),
  materials: z.array(z.string()),
  sceneScope: z.enum(['film_wide', 'scene_specific']),
  recommendedSceneIds: z.array(z.string()),
  rationale: z.string(),
  movementConstraints: z.array(z.string()),
  continuityNotes: z.array(z.string()),
  warnings: z.array(z.string()),
  provenance: z.object({
    provider: z.string(), model: z.string(), responseId: z.string().nullable(),
    recipeId: z.string(), recipeVersion: z.number().int(), recipeFingerprint: z.string()
  }),
  billingStatus: z.enum(['qualification_no_charge', 'paid', 'settlement_pending']),
  writingOperationId: z.string().optional(), chargedCredits: z.number().nonnegative().optional()
});

export type CinematicWardrobeSuggestion = z.infer<typeof cinematicWardrobeSuggestionSchema>;

export const cinematicVideoCapabilitySchema = z.object({
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  displayName: z.string().min(1),
  resolutions: z.array(z.string()).min(1),
  aspectRatios: z.array(z.string()).min(1),
  durationsSeconds: z.array(z.number().int().positive()).min(1),
  audioModes: z.array(z.enum(['none', 'generated'])),
  paidRoutingEnabled: z.literal(false)
});

export const cinematicLifecycleEventSchema = z.object({
  eventId: z.string().min(1),
  requestId: z.string().min(1),
  correlationId: z.string().min(1),
  actorId: z.string().min(1),
  projectId: z.string().nullable(),
  sceneId: z.string().nullable(),
  shotId: z.string().nullable(),
  attemptId: z.string().nullable(),
  generationGroupId: z.string().nullable(),
  jobId: z.string().nullable(),
  providerOperationId: z.string().nullable(),
  providerTaskId: z.string().nullable(),
  quoteId: z.string().nullable(),
  reservationId: z.string().nullable(),
  settlementId: z.string().nullable(),
  assetId: z.string().nullable(),
  exportId: z.string().nullable(),
  supportCaseId: z.string().nullable(),
  supportCommandId: z.string().nullable(),
  eventType: z.string().min(1),
  occurredAt: z.string().datetime()
});

export const cinematicSeriesMembershipSchema = z.object({
  seriesId: z.string().min(1), seasonId: z.string().min(1), chapterNumber: z.number().int().nonnegative()
});

export const cinematicProjectSummarySchema = z.object({
  seriesMembership: cinematicSeriesMembershipSchema.optional(),
  projectId: z.string().min(1),
  ownerUserId: z.string().min(1),
  title: z.string().min(1),
  activeStage: cinematicStageSchema,
  durationSeconds: z.number().int().positive(),
  status: z.enum(['draft', 'planning', 'planned', 'storyboard_ready', 'production_ready', 'producing', 'review', 'finalizing', 'finishing', 'completed', 'failed_recoverable', 'archived']),
  updatedAt: z.string().datetime()
});

export const cinematicProjectLibrarySummarySchema = cinematicProjectSummarySchema.extend({
  sceneCount: z.number().int().nonnegative().optional(),
  productionProjectId: z.string().min(1),
  chapterId: z.string().min(1),
  productionUnitId: z.string().min(1),
  chapterTitle: z.string().min(1),
  chapterCount: z.number().int().positive(),
  thumbnailUrl: z.string().nullable(),
  progress: z.object({
    approvedClipCount: z.number().int().nonnegative(),
    totalClipCount: z.number().int().nonnegative()
  }),
  resumeContext: z.object({
    productionProjectId: z.string().min(1),
    chapterId: z.string().min(1),
    productionUnitId: z.string().min(1),
    stage: cinematicStageSchema
  })
});

export const cinematicProjectListResponseSchema = z.object({
  items: z.array(cinematicProjectLibrarySummarySchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  totalApprox: z.number().optional()
});

export const cinematicCastAssignmentSchema = z.object({
  id: z.string().min(1),
  sourceType: z.enum(['character', 'generated_sheet', 'dossier']).optional(),
  generatedSheet: z.object({
    generationId: z.string(), assetId: z.string(), contentHash: z.string(), previewUrl: z.string(),
    modelId: z.string(), expiresAt: z.string().nullable().optional(), sourceFingerprint: z.string(), assurance: z.literal('user_confirmed')
  }).nullable().optional(),
  characterProfileId: z.string().min(1).nullable(),
  characterProfileVersionId: z.string().min(1).nullable(),
  portraitUrl: z.string().nullable().optional(),
  storyReference: z.object({ assetId: z.string().min(1), imageUrl: z.string().startsWith('/outputs/references/') }).optional(),
  storyOutfits: z.array(z.object({id:z.string().min(1), name:z.string().min(1),
    assetId:z.string().optional(), imageUrl:z.string().startsWith('/outputs/references/').optional()})).optional(),
  storyCharacterDetails:storyCharacterDetailsSchema.optional(),
  displayName: z.string().min(1),
  storyRole: z.string(),
  storyRoleSlotId: z.string().nullable().optional(),
  storyImportance: z.enum(['protagonist', 'supporting']),
  objective: z.string(),
  motivation: z.string(),
  pressure: z.string(),
  personalityTraits: z.array(z.string()),
  emotionalBaseline: z.string(),
  dialogueStyle: z.string(),
  performanceDirection: z.string(),
  identityReady: z.boolean(),
  identityReadinessSnapshot: z.object({
    status: z.string(),
    ageRange: z.unknown().nullable().optional(),
    presentationGender: z.unknown().nullable().optional(),
    characterType: z.string().optional(),
    outfitBehavior: z.string().optional(),
    identityPolicyVersion: z.string().optional()
  }).nullable().optional(),
  apparentAgeRange: z.unknown().nullable(),
  looks: z.array(z.unknown()),
  active: z.boolean(),
  updatedAt: z.string().datetime()
}).superRefine((assignment, context) => {
  const sheet = assignment.sourceType === 'generated_sheet';
  const dossier = assignment.sourceType === 'dossier';
  const invalid = dossier
    ? Boolean(assignment.generatedSheet || assignment.characterProfileId || assignment.characterProfileVersionId)
    : sheet
      ? !assignment.generatedSheet || Boolean(assignment.characterProfileId || assignment.characterProfileVersionId)
      : !assignment.characterProfileId || !assignment.characterProfileVersionId || Boolean(assignment.generatedSheet);
  if (invalid) {
    context.addIssue({ code: 'custom', path: ['sourceType'], message: 'A Cast assignment requires exactly one identity source.' });
  }
});

const cinematicProviderOutputProvenanceSchema = z.object({
  kind: z.literal('provider_generated_image'),
  providerId: z.string().min(1),
  requestedModelId: z.string().min(1),
  resolvedModelId: z.string().min(1),
  providerRequestId: z.string().nullable(),
  credentialScope: z.string().nullable(),
  generatedAt: z.string().datetime(),
  responseFormat: z.string().nullable(),
  originalBytesPreserved: z.boolean()
});

const cinematicStoryboardVideoCompatibilitySchema = z.object({
  targetId: z.literal('modelark-seedance-2'),
  status: z.enum(['eligible_internal_testing', 'not_qualified']),
  reasonCode: z.string().nullable(),
  sourceProviderId: z.string().nullable(),
  sourceModelId: z.string().nullable(),
  generatedAt: z.string().datetime().nullable(),
  validUntil: z.string().datetime().nullable(),
  originalBytesPreserved: z.boolean()
});

export const cinematicApprovedStoryboardSourceSchema = z.object({
  sourceKind: z.enum(['previous_video_last_frame', 'faceless_previs', 'uploaded_reference']).optional(),
  parentAssetId: z.string().optional(),
  parentSourceKind: z.string().optional(),
  parentSourceAttemptId: z.string().nullable().optional(),
  parentSourceVideoAssetId: z.string().nullable().optional(),
  parentSourceShotId: z.string().nullable().optional(),
  expectedFaces: z.number().int().min(1).max(8).optional(),
  sourceProjectId: z.string().optional(),
  sourceShotId: z.string().optional(),
  sourceAttemptId: z.string().optional(),
  sourceVideoAssetId: z.string().optional(),
  timestampMs: z.number().int().nonnegative().optional(),
  storyboardRenderStyle: storyboardRenderStyleSchema.nullable().optional(),
  assetId: z.string().min(1),
  assetVersionId: z.string().min(1),
  sourceJobId: z.string().min(1).nullable(),
  imageUrl: z.string().min(1),
  thumbnailUrl: z.string().min(1),
  contentHash: z.string(),
  sourceFingerprint: z.string().min(1),
  providerOutputProvenance: cinematicProviderOutputProvenanceSchema.nullable().optional(),
  videoCompatibility: cinematicStoryboardVideoCompatibilitySchema.nullable().optional(),
  approvedAt: z.string().datetime()
});

const sceneEnvironmentSourceSchema = cinematicApprovedStoryboardSourceSchema.extend({
  location: z.string().optional(), description: z.string().optional()
});

export const cinematicStoryboardKeyframeContractSchema = z.object({
  contractVersion: z.string().min(1),
  projectId: z.string().min(1),
  projectVersion: z.number().int().positive(),
  storyPlanVersionId: z.string().nullable(),
  beatId: z.string().nullable(),
  sceneId: z.string().min(1),
  sceneVersion: z.number().int().positive(),
  shotId: z.string().min(1),
  shotVersion: z.number().int().positive(),
  currentState: z.object({
    projectIntent: z.string(), planObjective: z.string(), beatPurpose: z.string(),
    beatVisibleChange: z.string(), sceneEntryState: z.string(), sceneExitState: z.string(),
    exactVisibleMoment: z.string(), primaryPhysicalAction: z.string(),
    coverageRole: z.enum(['establishing', 'action', 'reaction', 'insert', 'transition', 'payoff']).optional()
  }),
  characterAuthority: z.array(z.object({
    assignmentId: z.string(), characterProfileId: z.string().nullable(),
    characterProfileVersionId: z.string().nullable(), displayName: z.string(),
    storyRole: z.string(), identityReady: z.boolean()
  })),
  lookAuthority: z.array(z.object({
    lookId: z.string(), assignmentId: z.string(), name: z.string(),
    garmentSummary: z.string(), accessorySummary: z.string(), locked: z.boolean(),
    assetIds: z.array(z.string())
  })),
  composition: z.object({
    aspectRatio: z.string().nullable(), framing: z.string(), cameraAngle: z.string(),
    lensIntent: z.string(), authoredMovement: z.string(), stillFramePosition: z.string(),
    blocking: z.string(), screenDirection: z.string()
  }),
  performance: z.object({
    emotionalTarget: z.string(), direction: z.string(), observableCue: z.string(), gaze: z.string()
  }),
  lightingEnvironment: z.object({
    location: z.string(), time: z.string(), lighting: z.string(), environment: z.string(),
    propContinuity: z.string()
  }),
  continuity: z.object({
    entryAnchor: z.string(), exitAnchor: z.string(), outgoingTransition: z.string(),
    notes: z.array(z.string()), previousApprovedSourceFingerprint: z.string().nullable()
  }),
  visualSpec: z.object({
    moment: z.object({
      description: z.string(), action: z.string(),
      coverageRole: z.enum(['establishing', 'action', 'reaction', 'insert', 'transition', 'payoff']),
      framePosition: z.string()
    }),
    subject: z.object({
      characters: z.array(z.object({ assignmentId: z.string(), displayName: z.string(), storyRole: z.string() })),
      approvedLooks: z.array(z.object({
        lookId: z.string(), assignmentId: z.string(), name: z.string(),
        garmentSummary: z.string(), accessorySummary: z.string()
      }))
    }),
    performance: z.object({
      emotion: z.string(), expressionAndPosture: z.string(), observableCue: z.string(), gaze: z.string()
    }),
    environment: z.object({
      location: z.string(), time: z.string(), requiredElements: z.array(z.string()), propState: z.string()
    }),
    composition: z.object({
      aspectRatio: z.string().nullable(), framing: z.string(), cameraAngle: z.string(),
      lensIntent: z.string(), blocking: z.string(), screenDirection: z.string()
    }),
    lighting: z.object({ sourceAndMotivation: z.string(), contrastAndFalloff: z.string() }),
    continuity: z.object({
      requiredVisibleConstraints: z.array(z.string()),
      previousApprovedSourceFingerprint: z.string().nullable()
    })
  }).optional(),
  prohibitions: z.array(z.string()),
  referencePlan: z.object({
    characterProfileVersionIds: z.array(z.string()), lookAssetIds: z.array(z.string()),
    previousApprovedShotId: z.string().nullable(),
    previousApprovedSourceFingerprint: z.string().nullable()
  }),
  provenance: z.object({
    policyId: z.string(), policyVersion: z.number().int().positive(),
    promptBudgetId: z.string(), promptBudgetVersion: z.number().int().positive(),
    captureProfileId: z.string(), captureProfileVersion: z.number().int().positive(),
    configurationFingerprint: z.string()
  }),
  authorDirection: z.string(),
  findings: z.array(z.object({
    severity: z.enum(['blocking', 'warning']), code: z.string(), fieldPath: z.string()
  })),
  sourceFingerprint: z.string().min(1),
  providerIndependentPrompt: z.string().min(1)
});

export const cinematicSceneEnvironmentContextSchema = z.object({
  projectId: z.string(), projectVersion: z.number().int().positive(), sceneId: z.string(), sceneVersion: z.number().int().positive(),
  environmentPrompt: z.string(), compiledPrompt: z.string(), looksheetPrompt: z.string(), promptFingerprint: z.string(),
  approvedSource: sceneEnvironmentSourceSchema.nullable(),
  referenceEnabled: z.boolean().optional().default(true)
});

export const cinematicSceneEnvironmentProposalSchema = z.object({
  proposalId: z.string().min(1),
  environmentPrompt: z.string().min(1).max(2500),
  warnings: z.array(z.string().max(500)).max(8),
  provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }),
  billingStatus: z.enum(['qualification_no_charge', 'paid', 'settlement_pending']),
  writingOperationId: z.string().optional(), chargedCredits: z.number().nonnegative().optional()
});

export const cinematicSceneEnvironmentImagesSchema = z.object({
  items: z.array(z.object({ jobId: z.string(), imageUrl: z.string(), thumbnailUrl: z.string(),
    sceneId: z.string(), sceneTitle: z.string(), createdAt: z.string().nullable() })).max(24),
  nextCursor: z.string().nullable()
});

export const cinematicStoryboardGenerationContextSchema = z.object({
  previousVideoFrame: z.object({
    available: z.boolean(), reason: z.string().nullable(), previousShotId: z.string().nullable(),
    previousShotTitle: z.string().nullable(), approvedTakeId: z.string().nullable(),
    previousSceneTitle: z.string().nullable().optional(), crossScene: z.boolean().optional(),
    posterUrl: z.string().nullable()
  }).optional(),
  cinematicSceneReference: z.object({ assetId: z.string().min(1), contentHash: z.string().regex(/^[a-f0-9]{64}$/) }).nullable().optional(),
  cinematicFacialTreatment: z.enum(['blank', 'white_previs']).optional(),
  cinematicManualStoryboard: z.boolean().optional(),
  cinematicFaceless: z.boolean().optional(),
  cinematicCastReferences: z.array(cinematicCastReferenceSchema).max(6).optional(),
  cinematicContainsPeople: z.boolean().optional(),
  schemaVersion: z.literal(1),
  projectId: z.string(),
  projectVersion: z.number().int().positive(),
  sceneId: z.string(),
  shotId: z.string(),
  shotVersion: z.number().int().positive(),
  characterProfileContext: z.record(z.string(), z.unknown()).nullable(),
  references: z.object({
    character_reference: z.string().nullable().optional(),
    outfit_front: z.string().nullable(),
    outfit_back: z.string().nullable(),
    style_reference: z.string().nullable()
  }),
  cast: z.array(z.object({
    assignmentId: z.string(), displayName: z.string(), storyRole: z.string(), identityReady: z.boolean()
  })),
  looks: z.array(z.object({
    lookId: z.string(), assignmentId: z.string(), name: z.string(), locked: z.boolean()
  })),
  continuitySource: z.object({ shotId: z.string(), sourceFingerprint: z.string() }).nullable(),
  keyframeContract: cinematicStoryboardKeyframeContractSchema,
  generationEligible: z.boolean(),
  blockingReason: z.string().nullable()
});

export const cinematicStoryboardBatchResponseSchema = z.object({
  batchId: z.string(),
  groupId: z.string(),
  status: z.string(),
  requestedOutputCount: z.number().int().positive(),
  acceptedCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  children: z.array(z.object({
    operationId: z.string().nullable(),
    sceneId: z.string().nullable(),
    shotId: z.string().nullable(),
    jobId: z.string(),
    status: z.string(),
    error: z.object({
      code: z.string().optional(),
      message: z.string().optional()
    }).nullable().optional()
  }))
});

const savedStoryPromptSchema = z.object({
  provenance:z.object(writingSkillTrace).optional(),
  text: z.string(), sourceFingerprint: z.string(),
  references: z.array(z.object({number:z.number().int().positive(), role:z.enum(['opening','location','character','continuity']),
    name:z.string(), description:z.string().optional(), assetId:z.string()})).optional()
});

export const cinematicShotSchema = z.object({
  productionPlan: cinematicProductionPlanSchema.optional(),
  storyContinuityFrame:z.object({sourceShotId:z.string(),imageUrl:z.string(),assetId:z.string()}).nullish(),
  storyOutfitIds: z.record(z.string(), z.string()).optional(),
  manualStoryboard: z.boolean().optional(),
  manualStillAuthority: z.boolean().optional(),
  storyboardFaceless: z.boolean().optional(),
  storyboardFacialTreatment: z.enum(['blank', 'white_previs']).optional(),
  videoActionTimeline: z.array(z.object({
    startMs: z.number().int().nonnegative(), endMs: z.number().int().positive(), description: z.string()
  })).max(12).optional(),
  castMode: z.enum(['none', 'selected', 'inherit']).optional(),
  openingFrameVersion: z.literal(1).optional(),
  audioDirectionVersion: z.literal(1).optional(),
  id: z.string().min(1),
  version: z.number().int().positive(),
  shotDocument: z.string().max(50000).optional(),
  cameraDirectionNotes:z.string().max(2000).optional(),
  summary: z.object({th:z.string(),en:z.string()}).optional(),
  artDirection: z.string().max(1500).optional(),
  shotDocumentVersion: z.number().int().positive().optional(),
  completed: z.boolean().optional(),
  speakerBindings: z.array(z.object({ alias: z.string(), castAssignmentId: z.string(), visible: z.boolean() })).max(24).optional(),
  videoPromptOverride: z.object({ text: z.string().max(50000), sourceFingerprint: z.string() }).nullable().optional(),
  storyPromptVariants: z.object({
    still: savedStoryPromptSchema.optional(),
    flow: savedStoryPromptSchema.optional(),
    seedance: savedStoryPromptSchema.optional()
  }).optional(),
  source: z.enum(['manual', 'ai_proposal', 'restored', 'legacy']).optional(),
  sourceShotProposalId: z.string().nullable().optional(),
  shotPlanningStatus: z.enum(['draft', 'ready', 'review_required']).optional(),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
  orderKey: z.number(),
  title: z.string(),
  purpose: z.string(),
  coverageRole: z.enum(['establishing', 'action', 'reaction', 'insert', 'transition', 'payoff']).optional(),
  visibleMoment: z.string().optional(),
  subjectAction: z.string().optional(),
  emotionalTarget: z.string().optional(),
  performanceCue: z.string().optional(),
  durationMs: z.number().int().positive(),
  framing: z.string(),
  cameraAngle: z.string(),
  cameraMovement: z.string(),
  lensIntent: z.string(),
  blocking: z.string(),
  performance: z.string(),
  gaze: z.string(),
  lighting: z.string(),
  environment: z.string(),
  audioIntent: z.string(),
  prompt: z.string(),
  additionalMotionDirection: z.string().max(300).optional(),
  continuityEntry: z.string().optional(),
  continuityExit: z.string().optional(),
  transitionToNext: z.string().optional(),
  estimatedActionDurationMs: z.number().int().nonnegative().optional(),
  dialogueCues: z.array(z.object({
    speakerCastAssignmentId: z.string(),
    offscreenVoiceRole: z.string(),
    text: z.string(),
    delivery: z.string(),
    startOffsetMs: z.number().int().nonnegative(),
    estimatedDurationMs: z.number().int().nonnegative(),
    speakerVisible: z.boolean()
  })).optional(),
  audioCues: z.array(z.object({
    kind: z.string(),
    source: z.string(),
    description: z.string(),
    startOffsetMs: z.number().int().nonnegative(),
    durationMs: z.number().int().nonnegative()
  })).optional(),
  castAssignmentIds: z.array(z.string()),
  wardrobeLookIds: z.array(z.string()),
  inheritSceneLooks: z.boolean().optional(),
  continuityNotes: z.array(z.string()),
  storyboardStatus: z.string(),
  approvedStoryboardSource: cinematicApprovedStoryboardSourceSchema.optional(),
  videoReferenceMode: z.enum(['storyboard_only', 'storyboard_and_looks', 'looks_only', 'text_only']).optional(),
  lastFirstFrameMode: z.enum(['storyboard_only', 'storyboard_and_looks']).optional(),
  approvedStoryboardAttemptId: z.string().optional(),
  approvedVideoAttemptId: z.string().nullable().optional(),
  approvedVideoSourceFingerprint: z.string().nullable().optional()
});

export const cinematicStoryBeatSchema = z.object({
  id: z.string().min(1),
  orderKey: z.number().optional().default(0),
  type: z.string().optional().default('development'),
  title: z.string(),
  purpose: z.string().optional().default(''),
  storyChange: z.string().optional().default(''),
  cause: z.string().optional(),
  consequence: z.string().optional(),
  emotionalStart: z.string().optional().default(''),
  emotionalTurn: z.string().optional(),
  emotionalEnd: z.string().optional().default(''),
  requiredElements: z.array(z.string()).optional(),
  targetDurationMs: z.number().int().nonnegative().optional().default(0),
  sceneIds: z.array(z.string()).optional().default([])
});

export const mergedStoryPromptSchema = z.object({
  provenance:z.object(writingSkillTrace).optional(),
  missingCharacters:z.array(z.string()).optional(),
  reviewNotes:z.array(z.string()).optional(),
  maximumPromptCharacters:z.number().int().positive().optional(),
  template:z.enum(['flow','seedance']), text:z.string(), sourceFingerprint:z.string(),
  shots:z.array(z.object({id:z.string(),title:z.string(),version:z.number(),sourceFingerprint:z.string(),
    startMs:z.number(),endMs:z.number()})),
  references:z.array(z.object({number:z.number(),role:z.enum(['opening','character','location','continuity']),name:z.string(),description:z.string().optional(),assetId:z.string(),imageUrl:z.string(),
    castAssignmentId:z.string().optional(),outfitId:z.string().optional()})),
  outdatedShotIds:z.array(z.string()).default([])
});

export const mergedStoryWritingResultSchema = mergedStoryPromptSchema.extend({
  billingStatus: z.enum(['paid', 'settlement_pending', 'free', 'qualification_no_charge']).optional(),
  writingOperationId: z.string().optional(),
  chargedCredits: z.number().nonnegative().optional()
});

export const cinematicSceneSchema = z.object({
  productionPlan: cinematicProductionPlanSchema.optional(),
  storyOutfitIds: z.record(z.string(), z.string()).optional(),
  completedExternally: z.boolean().optional(),
  sceneEvents:z.array(z.string()).optional(),
  blockingMap:z.string().max(2000).optional(),
  mergedPrompts:z.array(mergedStoryPromptSchema).optional(),
  sourceStartParagraph:z.number().int().positive().optional(),sourceEndParagraph:z.number().int().positive().optional(),
  environmentPrompt: z.string().max(2500).optional(),
  approvedEnvironmentSource: sceneEnvironmentSourceSchema.nullable().optional(),
  environmentSources: z.array(sceneEnvironmentSourceSchema).optional(),
  environmentReferenceEnabled: z.boolean().optional(),
  cinematicOpening: z.boolean().optional(),
  synopsis: z.string().max(4000).optional(),
  weather: z.string().max(160).optional(),
  dialogueTargetPercent: z.number().int().min(0).max(100).optional(),
  sourceChapterRevisionId: z.string().nullable().optional(),
  sourceSceneProposalId: z.string().nullable().optional(),
  planningStatus: z.enum(['draft', 'ready', 'review_required']).optional(),
  castMode: z.enum(['none', 'selected', 'inherit']).optional(),
  artDirection: z.string().max(1000).optional(),
  id: z.string().min(1),
  version: z.number().int().positive(),
  orderKey: z.number(),
  beatId: z.string().optional().default(''),
  title: z.string(),
  purpose: z.string(),
  storyChange: z.string().optional().default(''),
  entryState: z.string().optional(),
  exitState: z.string().optional(),
  objective: z.string().optional(),
  pressure: z.string().optional(),
  location: z.string(),
  time: z.string(),
  emotionalStart: z.string(),
  emotionalEnd: z.string(),
  transitionIntent: z.string(),
  castAssignmentIds: z.array(z.string()),
  wardrobeLookIds: z.array(z.string()).optional().default([]),
  blocking: z.string().optional().default(''),
  lighting: z.string().optional().default(''),
  performance: z.string().optional().default(''),
  audioIntent: z.string().optional().default(''),
  propContinuity: z.string().optional(),
  screenDirection: z.string().optional(),
  continuityNotes: z.array(z.string()).optional().default([]),
  shots: z.array(cinematicShotSchema),
  shotOrder: z.array(z.string()),
  durationMs: z.number().int().nonnegative()
});

// Historical director evidence is additive; only server-recomputed readiness gates approval.
export const cinematicDialogueReviewSchema = z.object({
  contractVersion: z.literal('cinematic-dialogue-timing-v1'),
  assessmentKind: z.literal('deterministic_estimate_and_model_self_review'),
  advisory: z.literal(true),
  before: z.record(z.string(), z.unknown()).optional(),
  proposal: z.record(z.string(), z.unknown()).optional(),
  afterAllocation: z.record(z.string(), z.unknown()).optional(),
  final: z.record(z.string(), z.unknown()),
  rounds: z.array(z.record(z.string(), z.unknown())).max(2).optional(),
  historySource: z.literal('submitted_review').optional(),
  historyOmitted: z.boolean().optional(),
  additionalBillableCalls: z.literal(0)
});

export const cinematicStoryPlanVersionSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().positive(),
  parentVersionId: z.string().nullable(),
  storySourceVersionId: z.string().min(1),
  objective: z.string(),
  logline: z.string(),
  beats: z.array(cinematicStoryBeatSchema),
  emotionalArc: z.string(),
  centralDramaticQuestion: z.string().optional(),
  storyPromise: z.string().optional(),
  finalPayoff: z.string().optional(),
  spokenLanguage: z.string().optional(),
  onScreenTextPolicy: z.string().optional(),
  dialoguePolicy: z.enum(['none', 'sparse', 'normal', 'dialogue-led']).optional(),
  characterAliases: z.array(z.object({ castAssignmentId: z.string(), storyCharacterName: z.string() })).optional(),
  directorOperation: z.enum(['generate', 'review_current', 'manual']).optional(),
  directorSummary: z.string().optional(),
  directorFindings: z.array(z.lazy(() => cinematicFilmReadinessFindingSchema)).optional(),
  sourceResolution: z.enum(['story_brief', 'creative_direction']).nullable().optional(),
  warningsAcknowledged: z.boolean().optional(),
  filmReadiness: z.lazy(() => cinematicFilmReadinessSchema).optional(),
  dialogueReview: cinematicDialogueReviewSchema.optional(),
  scriptPreview: z.array(z.lazy(() => cinematicFilmScriptEntrySchema)).optional(),
  sceneIds: z.array(z.string()),
  estimatedDurationMs: z.number().int().nonnegative(),
  estimatedShotCount: z.number().int().nonnegative(),
  warnings: z.array(z.string()),
  source: z.enum(['manual', 'generated']),
  status: z.enum(['draft', 'approved', 'superseded', 'source_changed']),
  contractVersion: z.enum(['story-plan-v3', 'story-plan-v2', 'legacy']).optional(),
  createdAt: z.string().datetime()
});

export const cinematicStoryPlanDraftSchema = z.object({
  objective: z.string(),
  logline: z.string(),
  emotionalArc: z.string(),
  centralDramaticQuestion: z.string().optional(),
  storyPromise: z.string().optional(),
  finalPayoff: z.string().optional(),
  spokenLanguage: z.string().optional(),
  onScreenTextPolicy: z.string().optional(),
  dialoguePolicy: z.enum(['none', 'sparse', 'normal', 'dialogue-led']).optional(),
  characterAliases: z.array(z.object({ castAssignmentId: z.string(), storyCharacterName: z.string() })).optional(),
  directorOperation: z.enum(['generate', 'review_current', 'manual']).optional(),
  directorSummary: z.string().optional(),
  directorFindings: z.array(z.lazy(() => cinematicFilmReadinessFindingSchema)).optional(),
  sourceResolution: z.enum(['story_brief', 'creative_direction']).nullable().optional(),
  warningsAcknowledged: z.boolean().optional(),
  filmReadiness: z.lazy(() => cinematicFilmReadinessSchema).optional(),
  dialogueReview: cinematicDialogueReviewSchema.optional(),
  scriptPreview: z.array(z.lazy(() => cinematicFilmScriptEntrySchema)).optional(),
  beats: z.array(cinematicStoryBeatSchema).min(1).max(24),
  scenes: z.array(cinematicSceneSchema).min(1).max(24),
  warnings: z.array(z.string()),
  source: z.enum(['manual', 'generated']),
  approved: z.boolean()
});

const cinematicAiProvenanceSchema = z.object({
  ...writingSkillTrace,
  provider: z.string(), model: z.string(), responseId: z.string().nullable(),
  recipeId: z.string(), recipeVersion: z.number().int(), recipeFingerprint: z.string(),
  fallbackUsed: z.boolean().optional(), fallbackReason: z.string().nullable().optional()
});

const cinematicVisualPlanFindingSchema = z.object({
  code: z.string(),
  severity: z.enum(['blocking', 'warning']),
  repairable: z.boolean(),
  sceneId: z.string(),
  sceneTitle: z.string(),
  shotId: z.string(),
  shotTitle: z.string(),
  fieldPaths: z.array(z.string()),
  summary: z.string(),
  recommendation: z.string()
});

const cinematicStoryPlanRepairSchema = z.object({
  round: z.number().int().positive(),
  sceneIndex: z.number().int().nonnegative().nullable(),
  shotIndex: z.number().int().nonnegative().nullable(),
  sceneTitle: z.string(),
  shotTitle: z.string(),
  fieldPath: z.string(),
  before: z.string(),
  after: z.string(),
  reasonCodes: z.array(z.string())
});

const cinematicStoryPlanRepairRoundSchema = z.object({
  round: z.number().int().positive(),
  status: z.enum(['accepted', 'no_change', 'no_progress', 'provider_timeout']),
  findingCountBefore: z.number().int().nonnegative(),
  findingCountAfter: z.number().int().nonnegative(),
  repairableCountBefore: z.number().int().nonnegative(),
  repairableCountAfter: z.number().int().nonnegative(),
  acceptedChangeCount: z.number().int().nonnegative(),
  provenance: cinematicAiProvenanceSchema.nullable(),
  failure: z.object({
    code: z.string(),
    message: z.string(),
    retryable: z.boolean(),
    stage: z.literal('visual_repair'),
    timeoutMs: z.number().int().positive()
  }).optional()
});

export const cinematicStoryPlanWorkflowStageSchema = z.object({
  id: z.enum([
    'source_preflight', 'plan_generation', 'director_review',
    'visual_validation', 'visual_repair', 'storyboard_readiness'
  ]),
  status: z.enum(['queued', 'processing', 'completed', 'skipped', 'stopped', 'blocked']),
  issueCount: z.number().int().nonnegative(),
  repairCount: z.number().int().nonnegative()
});

export const cinematicStoryPlanLiveProgressSchema = z.object({
  contractVersion: z.literal('cinematic-story-plan-live-progress-v1'),
  activeStageId: cinematicStoryPlanWorkflowStageSchema.shape.id.nullable(),
  stages: z.array(cinematicStoryPlanWorkflowStageSchema).length(6),
  updatedAt: z.string()
});

const cinematicStoryPlanWorkflowSchema = z.object({
  contractVersion: z.literal('cinematic-story-plan-workflow-v1'),
  status: z.enum(['ready', 'ready_with_warnings', 'blocked']),
  stages: z.array(cinematicStoryPlanWorkflowStageSchema),
  repairRoundCount: z.number().int().nonnegative(),
  initialFindings: z.array(cinematicVisualPlanFindingSchema),
  repairs: z.array(cinematicStoryPlanRepairSchema),
  repairRounds: z.array(cinematicStoryPlanRepairRoundSchema),
  remainingFindings: z.array(cinematicVisualPlanFindingSchema)
});

export const cinematicSourceDiagnosticSchema = z.object({
  code: z.string(),
  severity: z.enum(['blocking', 'warning', 'info']),
  fieldPath: z.string(),
  comparedPath: z.string().optional(),
  summary: z.string(),
  recoveryAction: z.string(),
  autoFixAvailable: z.boolean(),
  requiresConfirmation: z.boolean(),
  resolved: z.boolean(),
  entityId: z.string().optional()
});

export const cinematicStoryPlanPreflightSchema = z.object({
  status: z.enum(['ready', 'blocked']),
  diagnostics: z.array(cinematicSourceDiagnosticSchema),
  sourceResolution: z.enum(['story_brief', 'creative_direction']).nullable(),
  resolvedStoryBrief: z.string(),
  resolvedCreativeDirection: z.string(),
  storyLocations: z.array(z.string()),
  directionLocations: z.array(z.string())
});

export const cinematicFilmReadinessFindingSchema: z.ZodType<{
  code: string;
  dimension: 'story' | 'script' | 'performance' | 'visual' | 'editorial' | 'audio' | 'continuity' | 'production';
  severity: 'blocking' | 'warning' | 'info';
  summary: string;
  recommendation: string;
  beatId?: string | null;
  sceneId?: string | null;
  shotId?: string | null;
}> = z.object({
  code: z.string(),
  dimension: z.enum(['story', 'script', 'performance', 'visual', 'editorial', 'audio', 'continuity', 'production']),
  severity: z.enum(['blocking', 'warning', 'info']),
  summary: z.string(),
  recommendation: z.string(),
  beatId: z.string().nullable().optional(),
  sceneId: z.string().nullable().optional(),
  shotId: z.string().nullable().optional()
});

const cinematicReadinessStateSchema = z.enum(['ready', 'ready_with_warnings', 'not_ready', 'not_evaluated']);
export const cinematicFilmReadinessSchema = z.object({
  status: cinematicReadinessStateSchema,
  dimensions: z.record(z.string(), cinematicReadinessStateSchema),
  findings: z.array(cinematicFilmReadinessFindingSchema),
  dialogueAssessment: z.record(z.string(), z.unknown()).optional()
});

export const cinematicFilmScriptEntrySchema = z.object({
  sceneId: z.string(), sceneTitle: z.string(), shotId: z.string(), shotTitle: z.string(),
  startMs: z.number().int().nonnegative(), endMs: z.number().int().nonnegative(),
  visual: z.string(), action: z.string(), performance: z.string(),
  dialogue: z.array(cinematicShotSchema.shape.dialogueCues.unwrap().element),
  audio: z.array(cinematicShotSchema.shape.audioCues.unwrap().element),
  cut: z.string()
});

export const cinematicStoryPlanProposalSchema = z.object({
  proposalId: z.string().min(1),
  operation: z.enum(['cinematic_story_plan_generate', 'cinematic_story_plan_review']),
  mode: z.enum(['generate', 'review_current']).optional(),
  status: z.enum(['blocked', 'proposal']).optional(),
  expectedProjectVersion: z.number().int().positive(),
  storySourceVersionId: z.string().min(1),
  sourceResolution: z.enum(['story_brief', 'creative_direction']).nullable().optional(),
  preflight: cinematicStoryPlanPreflightSchema.optional(),
  plan: cinematicStoryPlanDraftSchema.nullable(),
  filmReadiness: cinematicFilmReadinessSchema.nullable().optional(),
  dialogueReview: cinematicDialogueReviewSchema.optional(),
  scriptPreview: z.array(cinematicFilmScriptEntrySchema).optional(),
  workflow: cinematicStoryPlanWorkflowSchema.optional(),
  provenance: cinematicAiProvenanceSchema.nullable(),
  billingStatus: z.enum(['qualification_no_charge', 'paid', 'settlement_pending', 'free']),
  writingOperationId: z.string().optional(), chargedCredits: z.number().nonnegative().optional()
});

export const cinematicSceneDirectionProposalSchema = z.object({
  proposalId: z.string().min(1),
  operation: z.literal('cinematic_scene_direction_generate'),
  expectedProjectVersion: z.number().int().positive(),
  storySourceVersionId: z.string().min(1),
  sceneId: z.string().min(1),
  scene: cinematicSceneSchema,
  dialogueReview: cinematicDialogueReviewSchema.optional(),
  fieldProposals: z.array(z.object({
    fieldKey: z.string().min(1),
    manifestPath: z.string().min(1),
    group: z.string().min(1),
    visibility: z.enum(['simple', 'advanced', 'system']),
    localizationKey: z.string().min(1),
    currentValue: z.unknown(),
    proposedValue: z.unknown(),
    outcome: z.enum(['proposed', 'locked', 'unchanged']),
    recommended: z.boolean()
  })).optional(),
  mergeSummary: z.object({
    requested: z.number().int().nonnegative(),
    proposed: z.number().int().nonnegative(),
    recommended: z.number().int().nonnegative(),
    locked: z.number().int().nonnegative(),
    unchanged: z.number().int().nonnegative()
  }).optional(),
  warnings: z.array(z.string()),
  provenance: cinematicAiProvenanceSchema,
  billingStatus: z.enum(['qualification_no_charge', 'paid', 'settlement_pending', 'free']),
  writingOperationId: z.string().optional(), chargedCredits: z.number().nonnegative().optional()
});

const cinematicAuthoringAuthoritySchema = z.enum(['user', 'ai', 'inherited', 'default', 'legacy_inferred']);
const cinematicAuthoringFieldStateSchema = z.object({
  source: cinematicAuthoringAuthoritySchema,
  status: z.enum(['current', 'stale', 'missing', 'conflict']),
  locked: z.boolean(),
  sourceRevision: z.string().nullable(),
  recipe: z.object({
    id: z.string().min(1),
    version: z.number().int().positive(),
    fingerprint: z.string().min(1)
  }).nullable(),
  updatedAt: z.string().datetime().nullable(),
  updatedByActorId: z.string().nullable()
});

const storyChoiceSchema = z.object({
  maxSelections: z.number().int().min(1).max(3), default: z.string(), ids: z.array(z.string()).max(40),
  incompatiblePairs: z.array(z.tuple([z.string(), z.string()])).optional()
});
export const cinematicStoryAuthoringSchema = z.object({
  schemaVersion: z.literal(1), version: z.number().int().positive(),
  limits: z.object({ storyBrief: z.number().int().positive().max(10000), creativeDirection: z.number().int().positive().max(10000) }),
  choices: z.object({ genres: storyChoiceSchema, audienceFeelings: storyChoiceSchema, pacingTraits: storyChoiceSchema }),
  countryStyles: z.object({ default: z.string(), options: z.array(z.object({
      id: z.string().min(1).max(40), flag: z.string().regex(/^[a-z]{2}$/).nullable(), guidance: z.string().max(1200)
    })).max(30) }).optional(),
  periods: z.object({ default: z.string(), options: z.array(z.object({
      id: z.string().min(1).max(40), guidance: z.string().max(1200)
    })).max(30) })
});
export type CinematicStoryAuthoring = z.infer<typeof cinematicStoryAuthoringSchema>;
const cinematicRewampSchema = z.object({
  enabled: z.boolean(),
  fingerprint: z.string().regex(/^[a-f0-9]{16}$/),
  workflow: z.object({
    schemaVersion: z.literal(1),
    id: z.literal('cinematic-workflow-policy-v1'),
    version: z.number().int().positive(),
    workspace: z.object({
      default: z.enum(['story', 'production', 'final']),
      ids: z.array(z.enum(['story', 'production', 'final'])).length(3),
      legacyStageMap: z.object({
        setup: z.literal('story'), cast: z.literal('story'), 'story-plan': z.literal('story'),
        storyboard: z.literal('production'), produce: z.literal('production'), finish: z.literal('final')
      })
    }),
    projectCreation: z.object({
      formats: z.array(z.enum(['short-film', 'mini-series'])).length(2),
      defaultFormat: z.enum(['short-film', 'mini-series']),
      aspectRatios: z.array(z.enum(['9:16', '16:9', '1:1'])).length(3),
      defaultAspectRatio: z.enum(['9:16', '16:9', '1:1']),
      chapterDurationsSeconds: z.array(cinematicChapterDurationSchema).length(6),
      defaultSeasonEnabled: z.boolean(),
      defaultSeasonCount: z.number().int().positive(),
      defaultChapterCount: z.number().int().positive(),
      maximumSeasonCount: z.number().int().positive(),
      maximumChapterCount: z.number().int().positive()
    }),
    storyImport: z.object({
      extensions: z.array(z.enum(['.md', '.txt'])).length(2),
      maximumBytes: z.number().int().positive(),
      fullStoryThresholdCharacters: z.number().int().positive()
    }).optional(),
    authoring: z.object({
      defaultChapterCount: z.number().int().positive(),
      defaultChapterDurationSeconds: z.number().int().positive(),
      storyRevisionHistoryLimit: z.number().int().min(1).max(100),
      fullStoryMaximumCharacters: z.number().int().positive().optional(),
      projectVideoDirectionMaximumCharacters: z.number().int().positive().optional(),
      fullStoryInstructionMaximumCharacters: z.number().int().positive().optional(),
      generatedChapterMaximum: z.number().int().positive().optional(),
      generatedSceneMaximum: z.number().int().min(1).max(24),
      sceneProposalHistoryLimit: z.number().int().min(1).max(50),
      generatedShotMaximumPerScene: z.number().int().min(1).max(24),
      shotProposalHistoryLimit: z.number().int().min(1).max(50),
      shotDocumentMaximumCharacters: z.number().int().min(1000).max(50000),
      videoPromptMaximumCharacters: z.number().int().min(1000).max(50000).optional(),
      storyPlanningRequiresFinalLooks: z.boolean(),
      recommendFirstFrame: z.boolean(),
      defaultAudioEnabled: z.boolean()
    }),
    dialogue: z.object({
      defaultTargetRatio: z.number().min(0).max(1),
      exemptScenePurposes: z.array(z.string().min(1))
    }),
    bounds: z.object({
      chapterPageSize: z.number().int().positive(), assetPageSize: z.number().int().positive(),
      assetPageSizeMaximum: z.number().int().positive(), takePageSize: z.number().int().positive(),
      retainedAssetPages: z.number().int().positive()
    })
  }),
  productionAssets: z.object({
    schemaVersion: z.literal(1),
    id: z.literal('cinematic-production-assets-v1'),
    version: z.number().int().positive(),
    expressionSheet: z.object({
      columns: z.number().int().positive(), rows: z.number().int().positive(),
      slots: z.array(z.object({ id: z.string().min(1), column: z.number().int().nonnegative(), row: z.number().int().nonnegative() }))
    }),
    environmentViews: z.object({ default: z.string().min(1), ids: z.array(z.string().min(1)) }),
    referencePriority: z.array(z.enum(['composition', 'character-look', 'hero-prop', 'expression', 'environment'])).length(5)
  })
});
const writingLocaleText = z.object({th:z.string().min(1),en:z.string().min(1)});
export const storyDirectionSchema = z.object({
  country:z.string(), period:z.string(), genre:z.string(), tone:z.string(), format:z.enum(['standalone','feature','series']),
  targetSeconds:z.number().int().positive(), aspectRatio:z.enum(['9:16','16:9','1:1']),
  destination:z.enum(['flow','seedance']), spokenLanguage:z.string().trim().min(1).max(80),
  visualStyle:z.string().optional()
});
export type StoryDirection = z.infer<typeof storyDirectionSchema>;
export const cinematicWritingSettingsCatalogSchema = z.object({
  defaultModelId: z.string().nullable(),
  taskSkills: z.record(z.string(),z.array(z.string())).optional(),
  recommendedSkillCount: z.number().int().positive().optional(),
  models: z.array(z.object({id:z.string().min(1),label:z.string().min(1)})),
  skills: z.array(z.object({id:z.string().min(1),label:writingLocaleText,description:writingLocaleText,instruction:z.string().optional()})),
});
const cinematicWritingSettingsSchema = z.object({
  customSkills:z.array(z.object({id:z.string(),name:z.string(),instruction:z.string(),tasks:z.array(z.string()),version:z.number().int().positive(),
    context:z.string().optional(),references:z.array(z.object({name:z.string(),text:z.string()})).optional()})).optional(),
  modelId:z.string().nullable(),skillIds:z.array(z.string().min(1)), direction:storyDirectionSchema.optional()
});
export type CinematicWritingSettings = z.infer<typeof cinematicWritingSettingsSchema>;
export type CinematicWritingSettingsCatalog = z.infer<typeof cinematicWritingSettingsCatalogSchema>;
export const cinematicAuthoringManifestSchema = z.object({
  writingSettings: cinematicWritingSettingsCatalogSchema.optional(),
  storyAuthoring: cinematicStoryAuthoringSchema.optional(),
  rewamp: cinematicRewampSchema.optional(),
  schemaVersion: z.literal(1),
  id: z.literal('cinematic-authoring-field-manifest'),
  version: z.number().int().positive(),
  fingerprint: z.string().regex(/^[a-f0-9]{16}$/),
  fields: z.array(z.object({
    path: z.string().regex(/^(setup|cast|plan|beat|scene|shot)\.[A-Za-z][A-Za-z0-9]*$/),
    group: z.string().min(1),
    visibility: z.enum(['simple', 'advanced', 'system']),
    requirement: z.enum(['required', 'optional', 'derived']),
    authorities: z.array(cinematicAuthoringAuthoritySchema).min(1),
    consumers: z.array(z.enum(['cast', 'story-plan', 'storyboard', 'produce', 'finish'])),
    localizationKey: z.string().min(1),
    maxLength: z.number().int().positive().optional()
  })),
  readiness: z.record(z.string(), z.object({
    requiredPaths: z.array(z.string().min(1))
  }))
});

const cinematicLineageStatusSchema = z.enum([
  'current', 'missing', 'stale', 'conflict', 'eligible', 'blocked', 'source_unavailable', 'source_changed'
]);
const cinematicLineageEntitySchema = z.object({
  id: z.string().nullable().optional(),
  status: cinematicLineageStatusSchema.optional()
}).passthrough();

export const cinematicDataLineageSchema = z.object({
  schemaVersion: z.literal(1),
  reportVersion: z.literal('cinematic-lineage-v1'),
  fingerprint: z.string().regex(/^[a-f0-9]{16}$/),
  project: z.object({
    id: z.string().min(1),
    version: z.number().int().positive(),
    activeStage: cinematicStageSchema,
    status: cinematicProjectSummarySchema.shape.status,
    aspectRatio: z.string().min(1),
    durationTargetMs: z.number().int().positive()
  }),
  setup: z.object({
    activeStorySourceVersionId: z.string().nullable(),
    storySourceVersion: z.number().int().positive().nullable(),
    status: z.enum(['current', 'missing'])
  }),
  storyRoles: z.array(cinematicLineageEntitySchema),
  castAssignments: z.array(cinematicLineageEntitySchema),
  lookBindings: z.array(cinematicLineageEntitySchema),
  storyPlan: cinematicLineageEntitySchema.nullable(),
  beats: z.array(cinematicLineageEntitySchema),
  scenes: z.array(cinematicLineageEntitySchema),
  shots: z.array(cinematicLineageEntitySchema),
  storyboardContracts: z.array(cinematicLineageEntitySchema),
  approvedStoryboardSources: z.array(cinematicLineageEntitySchema),
  videoPackets: z.array(cinematicLineageEntitySchema),
  approvedVideoSources: z.array(cinematicLineageEntitySchema),
  timelineEntries: z.array(cinematicLineageEntitySchema),
  exports: z.array(cinematicLineageEntitySchema),
  findings: z.array(z.object({
    code: z.string().min(1),
    severity: z.enum(['blocking', 'warning']),
    stage: z.string().min(1),
    entityType: z.string().min(1),
    entityId: z.string().nullable(),
    fieldPath: z.string().min(1),
    sourceId: z.string().nullable(),
    sourceVersion: z.number().int().positive().nullable(),
    consumerId: z.string().nullable(),
    consumerVersion: z.number().int().positive().nullable(),
    summaryKey: z.string().min(1),
    recoveryStage: z.string().min(1),
    recoveryTargetId: z.string().nullable()
  }))
});

export const cinematicChapterOutlineRowSchema = z.object({
  title: z.string().min(1).max(120), synopsis: z.string().min(1).max(2000),
  seasonNumber: z.number().int().min(1).max(8), chapterNumber: z.number().int().nonnegative().optional()
});
export const cinematicChapterOutlineSchema = z.object({
  id: z.string(), sourceRevisionId: z.string(), sourceKey: z.string(),
  settings: z.object({ format: z.string(), storyFormat:z.string().optional(), durationSeconds: z.number(), seasonEnabled: z.boolean(), seasonCount: z.number() }),
  limits: z.object({ maximumChapters: z.number().int().positive().max(24), synopsisMaximumCharacters: z.number().int().positive().max(2000) }).optional(),
  status: z.enum(['proposed', 'approved']), chapters: z.array(cinematicChapterOutlineRowSchema).min(1).max(24),
  rationale: z.string(), warnings: z.array(z.string()), createdAt: z.string(), approvedAt: z.string().optional()
});
const cinematicWritingEstimateSchema = z.object({
  operation: z.enum(['chapter_outline', 'chapters']), model: z.string(), credits: z.number().positive(),
  retailThb: z.number().positive(), chargeCredits: z.number().int().nonnegative(), costBasis: z.enum(['advisory_byte_estimate', 'service_price_preview']),
  policyVersion: z.string(), exceedsValueTarget: z.boolean()
});
export const cinematicChapterPlanningEstimateSchema = z.object({
  projectVersion: z.number(), billingStatus: z.literal('qualification_no_charge'),
  estimates: z.object({ chapter_outline: cinematicWritingEstimateSchema.nullable(), chapters: cinematicWritingEstimateSchema.nullable() })
});
export type CinematicChapterOutlineRow = z.infer<typeof cinematicChapterOutlineRowSchema>;
export type CinematicChapterPlanningEstimate = z.infer<typeof cinematicChapterPlanningEstimateSchema>;

export const cinematicProjectSchema = z.object({
  writingSettings: cinematicWritingSettingsSchema.optional(),
  billingStatus: z.enum(['paid', 'settlement_pending', 'free']).optional(),
  writingOperationId: z.string().optional(), chargedCredits: z.number().nonnegative().optional(),
  seriesMembership: cinematicSeriesMembershipSchema.optional(),
  chapterOrigin: z.object({ projectId: z.string(), projectVersion: z.number().int().positive(), copiedCast: z.boolean() }).optional(),
  id: z.string().min(1),
  projectId: z.string().min(1),
  schemaVersion: z.number().int().positive(),
  version: z.number().int().positive(),
  ownerUserId: z.string().min(1),
  ownerUsername: z.string().min(1),
  title: z.string().min(1),
  format: z.literal('short-film'),
  platformTargets: z.array(z.string()).min(1),
  aspectRatio: z.string().min(1),
  durationTargetMs: z.number().int().positive(),
  activeStage: cinematicStageSchema,
  status: cinematicProjectSummarySchema.shape.status,
  authoringContractVersion: z.literal('cinematic-authoring-v1').optional(),
  authoringState: z.object({
    inferenceMode: z.enum(['explicit', 'legacy']),
    fieldStates: z.record(z.string(), cinematicAuthoringFieldStateSchema)
  }).optional(),
  setup: z.object({
    title: z.string(),
    format: cinematicSetupDraftSchema.shape.format,
    aspectRatio: cinematicSetupDraftSchema.shape.aspectRatio,
    platform: cinematicSetupDraftSchema.shape.platform,
    durationSeconds: cinematicSetupDraftSchema.shape.durationSeconds,
    seasonEnabled: cinematicSetupDraftSchema.shape.seasonEnabled,
    seasonCount: cinematicSetupDraftSchema.shape.seasonCount,
    chapterCount: cinematicSetupDraftSchema.shape.chapterCount,
    chaptersPerSeason: cinematicSetupDraftSchema.shape.chaptersPerSeason,
    storyBrief: z.string(),
    storyBriefImport: cinematicSetupDraftSchema.shape.storyBriefImport,
    creativeDirection: z.string(),
    videoDirection: z.string().max(4000).optional(),
    genre: cinematicSetupDraftSchema.shape.genre,
    audienceFeeling: cinematicSetupDraftSchema.shape.audienceFeeling,
    pacing: cinematicSetupDraftSchema.shape.pacing,
    genres: cinematicSetupDraftSchema.shape.genres,
    audienceFeelings: cinematicSetupDraftSchema.shape.audienceFeelings,
    pacingTraits: cinematicSetupDraftSchema.shape.pacingTraits,
    storyCountryStyle: cinematicSetupDraftSchema.shape.storyCountryStyle,
    storyPeriod: cinematicSetupDraftSchema.shape.storyPeriod,
    endingIntent: cinematicSetupDraftSchema.shape.endingIntent,
    mode: cinematicSetupDraftSchema.shape.mode,
    castPlanningMode: cinematicSetupDraftSchema.shape.castPlanningMode,
    storyRoleSlots: cinematicSetupDraftSchema.shape.storyRoleSlots
  }),
  storySourceVersions: z.array(z.unknown()),
  activeStorySourceVersionId: z.string().min(1),
  fullStoryVersions: z.array(cinematicFullStoryRevisionSchema).default([]),
  activeFullStoryVersionId: z.string().nullable().default(null),
  confirmedFullStoryVersionId: z.string().nullable().default(null),
  chapterTitle: z.string().default(''),
  chapterStory: z.string().default(''),
  chapterVersions: z.array(cinematicChapterRevisionSchema).default([]),
  activeChapterVersionId: z.string().nullable().default(null),
  chapterProposals: z.array(cinematicChapterProposalSchema).default([]),
  chapterOutline: cinematicChapterOutlineSchema.nullable().optional(),
  chapterCharacterIds: z.array(z.string()).default([]),
  sceneProposals: z.array(cinematicSceneProposalSchema).default([]),
  shotProposals: z.array(cinematicShotProposalSchema).default([]),
  chapterReviewState: z.object({
    required: z.boolean(), reason: z.string(), proposalId: z.string(), createdAt: z.string().datetime()
  }).optional(),
  chapterGeneration: z.object({
    proposalId: z.string(), confirmedRevisionId: z.string(),
    provenance: z.object({ ...writingSkillTrace, provider: z.string(), model: z.string(), responseId: z.string().nullable() }).nullable(),
    createdAt: z.string().datetime()
  }).optional(),
  castAssignments: z.array(cinematicCastAssignmentSchema),
  storyPlanVersions: z.array(cinematicStoryPlanVersionSchema),
  scenes: z.array(cinematicSceneSchema),
  generationAttempts: z.array(z.unknown()),
  timelineVersions: z.array(z.unknown()),
  commandReceipts: z.array(z.unknown()).optional(),
  activeStoryPlanVersionId: z.string().nullable().optional(),
  activeTimelineVersionId: z.string().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  archivedAt: z.string().datetime().nullable()
});

export const cinematicArchiveResponseSchema = z.object({
  success: z.literal(true),
  projectId: z.string().min(1)
});

export const cinematicVideoPacketSchema = z.object({
  contractVersion: z.string().min(1),
  projectId: z.string().min(1),
  projectVersion: z.number().int().positive(),
  sceneId: z.string().min(1),
  sceneVersion: z.number().int().positive(),
  shotId: z.string().min(1),
  shotVersion: z.number().int().positive(),
  keyframeContractFingerprint: z.string().min(1),
  approvedKeyframeContractFingerprint: z.string().nullable(),
  approvedStoryboardSourceFingerprint: z.string().nullable(),
  storyboardRenderStyle: storyboardRenderStyleSchema.optional(),
  referenceMode: z.enum(['looks_only', 'text_only']).optional(),
  composition: cinematicStoryboardKeyframeContractSchema.shape.composition.optional(),
  timing: z.object({ plannedDurationMs: z.number().nonnegative(), estimatedActionDurationMs: z.number().nonnegative(), leadInMs: z.number().int().nonnegative().optional() }),
  referenceStrategy: z.object({
    mode: z.enum(['first_frame', 'composition_reference', 'unavailable', 'looks_only', 'text_only']),
    firstFrameAssetVersionId: z.string().nullable(),
    firstFrameSourceFingerprint: z.string().nullable(),
    lastFrameAssetVersionId: z.string().nullable(),
    additionalReferenceAssetIds: z.array(z.string())
  }),
  authority: z.object({
    characters: cinematicStoryboardKeyframeContractSchema.shape.characterAuthority,
    looks: cinematicStoryboardKeyframeContractSchema.shape.lookAuthority
  }),
  motion: z.object({
    timeline: z.array(z.object({ startMs: z.number().int().nonnegative(), endMs: z.number().int().positive(), description: z.string() })).max(12).optional(),
    visibleStart: z.string(), primaryAction: z.string(), visibleEnd: z.string(),
    additionalDirection: z.string().optional(),
    cameraMovement: z.string(), blocking: z.string(), screenDirection: z.string()
  }),
  performance: z.object({
    emotionalTarget: z.string(), direction: z.string(), observableCue: z.string(), gaze: z.string()
  }),
  environment: z.object({
    location: z.string(), time: z.string(), lighting: z.string(), environment: z.string(), propContinuity: z.string()
  }),
  continuity: z.object({
    entry: z.string(), exit: z.string(), transitionToNext: z.string(), notes: z.array(z.string())
  }),
  audio: z.object({
    directionVersion: z.literal(1).optional(),
    intent: z.string(),
    dialogueCues: z.array(z.object({
      speaker: z.string(), text: z.string(), delivery: z.string(),
      startOffsetMs: z.number().nonnegative(), estimatedDurationMs: z.number().nonnegative(), speakerVisible: z.boolean()
    })),
    audioCues: z.array(z.object({
      kind: z.string(), source: z.string(), description: z.string(),
      startOffsetMs: z.number().nonnegative(), durationMs: z.number().nonnegative()
    }))
  }),
  authorDirection: z.string(),
  prohibitions: z.array(z.string()),
  provenance: z.object({
    policyId: z.string(),
    policyVersion: z.number().int().positive(),
    promptStrategyId: z.string().optional(),
    promptStrategyVersion: z.number().int().positive().optional()
  }),
  findings: z.array(z.object({ severity: z.enum(['blocking', 'warning']), code: z.string(), fieldPath: z.string() })),
  packetFingerprint: z.string().min(1),
  renderedPromptFingerprint: z.string().min(1).optional(),
  providerIndependentPrompt: z.string().min(1)
});

export const cinematicProduceShotContextSchema = z.object({
  referenceMode: z.enum(['storyboard_only', 'storyboard_and_looks', 'looks_only', 'text_only']).optional(),
  projectId: z.string().min(1),
  projectVersion: z.number().int().positive(),
  sceneId: z.string().min(1),
  shotId: z.string().min(1),
  shotVersion: z.number().int().positive(),
  approvedStoryboardSource: cinematicApprovedStoryboardSourceSchema.nullable(),
  generationEligible: z.boolean(),
  blockingReason: z.string().nullable(),
  videoPacket: cinematicVideoPacketSchema,
  directingContract: z.object({
    visibleMoment: z.string(),
    subjectAction: z.string(),
    emotionalTarget: z.string(),
    performanceCue: z.string(),
    continuityEntry: z.string(),
    continuityExit: z.string(),
    transitionToNext: z.string(),
    dialogueCues: cinematicShotSchema.shape.dialogueCues.unwrap(),
    audioCues: cinematicShotSchema.shape.audioCues.unwrap(),
    characterAliases: z.array(z.object({ castAssignmentId: z.string(), storyCharacterName: z.string() }))
  }),
  videoAttempts: z.array(z.object({
    id: z.string(), operation: z.string(), status: z.string(),
    generationJobId: z.string().nullable().optional(),
    providerTaskId: z.string().nullable().optional(),
    providerId: z.string().nullable().optional(),
    modelId: z.string().nullable().optional(),
    quoteId: z.string().nullable().optional(),
    reservationId: z.string().nullable().optional(),
    qualificationAuthorizationId: z.string().nullable().optional(),
    developmentPocUnverified: z.boolean().optional(),
    developmentPocCredits: z.number().int().positive().nullable().optional(),
    developmentPocWarningCode: z.string().nullable().optional(),
    keyframeContractFingerprint: z.string().nullable().optional(),
    videoPacketFingerprint: z.string().nullable().optional(),
    videoSourceFingerprint: z.string().nullable().optional(),
    renderDurationMs: z.number().nullable().optional(),
    settlementStatus: z.string().nullable().optional(),
    outputAsset: z.object({
      publicUrl: z.string(),
      posterUrl: z.string().nullable().optional()
    }).passthrough().nullable().optional(),
    reviewDecision: z.string().optional(),
    approvalReason: z.enum(['ready', 'processing', 'task_unavailable', 'task_failed', 'settlement_pending',
      'media_unavailable', 'probe_failed', 'reference_changed', 'reference_unavailable', 'source_changed', 'keyframe_changed',
      'shot_changed', 'authority_unverified', 'duration_override_available']).optional(),
    durationOverride: z.object({
      kind: z.literal('planned_duration'), submittedDurationMs: z.number().int().positive(),
      currentDurationMs: z.number().int().positive(), submittedPacketFingerprint: z.string(),
      receiptCreatedAt: z.string()
    }).nullable().optional(),
    downstreamSourceStatus: z.enum(['current', 'source_changed', 'source_unavailable', 'packet_changed'])
  })),
  timelineDependencyStatus: z.enum(['current', 'source_changed', 'source_unavailable', 'packet_changed'])
});

export const cinematicClipBundleSchema = z.object({
  projectId: z.string(), projectVersion: z.number().int(), sizeBytes: z.number().nonnegative(),
  missing: z.array(z.object({ sceneNumber: z.number(), shotNumber: z.number(), shotId: z.string(), sceneId: z.string().optional(),
    reason: z.enum(['no_selection', 'not_ready', 'source_changed', 'source_unavailable']).default('no_selection') })),
  clips: z.array(z.object({ name: z.string(), sizeBytes: z.number(), assetId: z.string(), shotId: z.string(), attemptId: z.string(),
    usableRange: z.object({ leadInMs: z.number().nonnegative(), usableDurationMs: z.number().positive(), trimInMs: z.number().nonnegative(), trimOutMs: z.number().positive() }).optional(),
    renderDurationMs: z.number().nullable().optional() }))
});

export const cinematicVideoQuoteSchema = videoQuoteSchema.extend({
  usableRange: z.object({ leadInMs: z.number().nonnegative(), usableDurationMs: z.number().positive(), trimInMs: z.number().nonnegative(), trimOutMs: z.number().positive() }).optional(),
  referenceMode: z.enum(['storyboard_only', 'storyboard_and_looks', 'looks_only', 'text_only']).optional(),
  renderedPrompt: z.string().optional(),
  promptBudget: promptBudgetSchema.optional(),
  referenceSummary: z.array(z.object({
    imageNumber: z.number().int().positive(), assetId: z.string().nullable(),
    purpose: z.enum(['storyboard_opening', 'sketch_composition', 'storyboard_composition', 'character_look', 'generated_look']),
    roleName: z.string().nullable(), lookName: z.string().nullable(), previewUrl: z.string(),
    characterName: z.string().nullable().optional(),
    referenceSource: z.enum(['uploaded', 'generated', 'library']).nullable().optional(),
    selectionScope: z.enum(['scene', 'shot']).nullable().optional(),
    characterLookVersionId: z.string().nullable().optional()
  })).optional(),
  projectId: z.string(),
  sceneId: z.string(),
  shotId: z.string(),
  shotVersion: z.number().int().positive(),
  sourceFingerprint: z.string().nullable(),
  videoPacketFingerprint: z.string(),
  promptStrategy: z.object({
    id: z.string(), version: z.number().int().positive(),
    policyId: z.string(), policyVersion: z.number().int().positive()
  }).nullable().optional(),
  renderedPromptFingerprint: z.string().nullable().optional(),
  approvedStoryboardAssetVersionId: z.string().nullable()
});

export const cinematicVideoAttemptResponseSchema = z.object({
  attemptId: z.string(),
  task: videoTaskSchema
});

export type CinematicVideoCapability = z.infer<typeof cinematicVideoCapabilitySchema>;
export type CinematicProject = z.infer<typeof cinematicProjectSchema>;
export type CinematicAuthoringManifest = z.infer<typeof cinematicAuthoringManifestSchema>;
export type CinematicDataLineage = z.infer<typeof cinematicDataLineageSchema>;
export type CinematicCastAssignment = z.infer<typeof cinematicCastAssignmentSchema>;
export type CinematicScene = z.infer<typeof cinematicSceneSchema>;
export type CinematicShot = z.infer<typeof cinematicShotSchema>;
export type CinematicStoryboardGenerationContext = z.infer<typeof cinematicStoryboardGenerationContextSchema>;
export type CinematicVideoPacket = z.infer<typeof cinematicVideoPacketSchema>;
export type CinematicStoryBeat = z.infer<typeof cinematicStoryBeatSchema>;
export type CinematicStoryPlanDraft = z.infer<typeof cinematicStoryPlanDraftSchema>;
export type CinematicStoryPlanProposal = z.infer<typeof cinematicStoryPlanProposalSchema>;
export type CinematicStoryPlanLiveProgress = z.infer<typeof cinematicStoryPlanLiveProgressSchema>;
export type CinematicSceneDirectionProposal = z.infer<typeof cinematicSceneDirectionProposalSchema>;
export type CinematicProduceShotContext = z.infer<typeof cinematicProduceShotContextSchema>;
