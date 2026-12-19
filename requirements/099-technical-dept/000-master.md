# Technical Debt & Code Quality Master Plan (099-technical-dept)

Web Next Utilities owns the [subtitle cleanup workflow](../Utilitites-Requirements/subtitle-cleanup.md) at `/utilities`. Its UI lives in `web-next/src/features/utilities/`. The private job API at `/api/utilities/subtitle-cleanup/jobs` delegates selection, local repair, silent clip extraction and result assembly to `server/domain/subtitle-cleanup/`. Its owner-only AI confirmation endpoint delegates Omni quotes and dispatch through `server/domain/generation/SubtitleCleanupOmniGeneration.js`. Generation and Credits own provider operations and settlement.

The optional Web Next home launcher delegates paired mobile HTTPS access to [web-next-home.mjs](../../scripts/web-next-home.mjs). Pairing material lives under the current user's local application data in `ModelPromptForge/home-pairing`. The API and Vite development server retain loopback listeners.
**ID**: 099-technical-dept-master
**Application**: `ModelPromptForge`

Web Next is the active workspace. The former Vanilla entry in `client/` is retired. Its assets, translations and outputs remain runtime-owned data. Legacy React still supplies shared modules and linked screens including login and history. Scene template draft sharing and publishing use the Community share-draft API. See [Web Next delivery](../024-frontend-rebuild/004-delivery-migration-and-acceptance.md).

Dub & Sub scene transcription keeps validated part results in the actor-private project receipt file `scene-previews.json`. The project transcription endpoint accepts an optional `range` with project-relative `startMs` and `endMs`. The project service validates the uncovered interval and scopes its receipts separately from whole-clip requests. GET `/api/dub-sub/projects/:id/transcribe/:requestId/progress` exposes counts and status. The Dub language service owns audio clipping, speech analysis and offset mapping. Generation owns Gemini dispatch. [Workflow and acceptance](../024-frontend-rebuild/008-dub-sub-studio.md)

The [Story prompt formatter](../../server/domain/cinematic/StoryPromptFormatting.js) owns the shared Seedance sequence clock, whole-second display and legacy merged reference formatting for Cinematic and the web-next prompt dialogs. A sequence retains millisecond precision when rounding would erase a selected shot.

Web-next story authoring is owned by `web-next/src/features/story/` at `/story` and `/story/:id`. It uses Cinematic's existing identity-aware project, series, revision, proposal and writing-quote clients. The Cinematic project library supplies saved scene and shot counts. Its confirmed delete operation at `DELETE /api/cinematic/production-projects/:id` removes owned story records with one series-workspace mutation. Shared assets and generation history retain their existing owners. Display settings belong to `web-next/src/features/story/story-config.json`. See [Story & Shots](../024-frontend-rebuild/013-story-scene-shot.md).

Within that feature, `StoryStudio.tsx` owns the project library and loads `StoryEditor.tsx` when a project opens. The `data/` directory owns actor-scoped query keys and writing-result updates. The `scenes/` directory owns paragraph review, scene staging, the shot list and prompt dialogs. [Story direction](../../server/config/cinematic/story-direction.v1.json) holds genres, formats, ratios and destinations. Cinematic stores shared direction in the root project's writing settings, paragraph ranges on scenes and reviewed prompt variants on shots.

[Story prompt templates](../../server/config/cinematic/story-shot-templates.v1.json) feed the [Cinematic shot compiler](../../server/domain/cinematic/CinematicStoryPromptPacket.js). Cinematic checks saved variants through the per-scene `story-prompt-status` read. Reference Assets own private uploaded scene images and the Cinematic storyboard asset service verifies file ownership and content for visual shot planning. Image Playground returns a selected result to a specific scene or shot through its existing image workflow.

Story character management lives in `web-next/src/features/story/characters/`. The Cinematic shared dossier stores the owned reference Asset ID and its guarded media URL. The existing Asset upload and delivery services own the image file. Cinematic Shot Writer preparation provides the Story prompt draft and the existing Shot document mutation stores the reviewed prompt. The app loads the Comparison and Video route modules when their routes open.

Whole-story cast review uses the existing Cinematic Writing `characters` operation. Cinematic Application assembles the saved manuscript and chapter sources. Cinematic Series persists accepted details on the existing dossier. [StoryLooksheetDialog](../../web-next/src/features/story/StoryLooksheetDialog.tsx) serves character and scene looksheets through the Image workspace generation hook. The character workflow attaches a result to the shared dossier. Scene staging loads the multi-view looksheet prompt from [Cinematic scene environment](../../server/domain/cinematic/CinematicSceneEnvironment.js), isolates the browser draft and job receipt by actor, project and scene, and attaches a selected result through the owned reference upload and scene environment approval. The environment context retains the original single-view prompt and its fingerprint for the registered Cinematic environment generation workflow.

Scene staging keeps location-labelled alternatives on the scene and resolves its active setting through the existing environment approval contract. The shot reference mapping consumes that selection.

The Story direction catalog also owns the spoken-language selector. Explicit prompt builds use the existing Cinematic shots writing operation. [Story writing settings](../../server/config/storyWritingSettings.js) resolve the provider and model for quotes and dispatch from the project catalog and server-side Astra locks. The Gemini writer uses the existing Gemini Interactions transport and shares the Structured Output instructions and schemas with the OpenAI writer. [Story prompt language](../../server/domain/cinematic/StoryPromptLanguage.js) separates dialogue from English directions and reassembles the template. Opening an existing draft uses read-only writer preparation.

[Merged video prompts](../../server/domain/cinematic/CinematicMergedStoryPrompt.js) combine saved prompts for the selected destination on one scene timeline. The shots writing operation also handles time-scoped revisions. The existing scene PATCH saves the reviewed text and ordered source snapshots under `scene.mergedPrompts`. The project read identifies changed or removed source shots.

Episode covers and Facebook Reels/TikTok captions belong to the selected Cinematic episode. Story & Shots reads and saves its publication settings through `GET/PATCH /api/cinematic/projects/:projectId/episode-publication`. Image creation uses the existing Generation workflow.

Story & Shots stores visual style in project direction and accepted art direction on the shot. The scene mutation owns moving and reordering shots. Saved single-shot variants include the ordered asset identifiers and roles produced by the prompt compiler. The prompt viewer resolves available thumbnails from actor-scoped preparation. The web-next staging configuration owns the Seedance shot-density guidance.

Cinematic scene and shot authoring also owns the optional production plan used by Story & Shots for editorial importance, establishing-shot suggestions and shot-level model recommendations. The generation workflow remains responsible for the model actually submitted.

Cinematic's shared character dossier owns named outfit references alongside the primary reference. Scene and shot mutations own the scoped selections. Story prompt preparation resolves a shot override first, then the scene selection, then the primary reference. Uploaded and generated images use the existing actor-owned reference storage.

This directory tracks refactoring tasks, technical debt payments, and modularization requirements designed to keep the codebase maintainable, performant, and clean.

Story & Shots runs its draft and refinement as separate requests through the existing shots writing operation. The Cinematic application rebuilds the approved source for each request. StoryPromptLanguage owns the editable direction-line contract. The web-next prompt dialogs keep the first draft for fallback and retry until the author saves or closes.

## Agent Start Here

The [cinematic directing skill library](../../server/config/cinematic/story-directing-skills.v1.json) holds authoring instructions and task, event and destination rules. [Story directing skills](../../server/config/storyDirectingSkills.js) selects them for existing scene, environment, shot and art proposals. The story direction catalog owns event IDs and localized labels. Accepted events, lighting and sound live on the scene. The saved shot document carries shot-specific direction into each provider template.

Dub & Sub resolves the default font, configured presets, language mapping, font files and wrapping metrics from [dub-subtitle-fonts.json](../../server/config/dub-subtitle-fonts.json) through the shared `subtitleFonts.js` resolver. The Editor and export use that catalog. Other track typography and lock defaults come from [dub-subtitle-defaults.json](../../server/config/dub-subtitle-defaults.json) and apply on track reset.

Dub & Sub export uses `server/domain/dub-sub/sceneAudio.js` and `separateScene.py` for local BandIt v2 inference. Shared model assets resolve through `BANDIT_RUNTIME_DIR` in server configuration. The derived `scene-bandit-v2.wav` belongs to the existing private, immutable project media folder and shares its lifecycle. [Export setup](../024-frontend-rebuild/011-dub-sub-operations.md)

This file is the central architecture and ownership index, not an exhaustive
file tree. Start here, select the relevant capability, then inspect only its
owning requirement, public entry point, nearby code and tests. Current code wins
over stale documentation; correct the affected map when a discrepancy is found.

| Question | Start here |
|---|---|
| Where do server bootstrap, HTTP, domain and storage code belong? | [Server architecture](#3-current-server-architecture-after-step-2) and [server ownership](#41-server) |
| Where do browser features, shared UI, state and navigation belong? | [Frontend ownership](#42-frontend) |
| Where do assets, tests, scripts, roles and Skills belong? | [Supporting ownership](#43-assets-scripts-tests-and-requirements) |
| Which public workflow must a caller reuse? | [Capability entry-point rules](../009-migration-to-react/016-capability-ownership-and-single-workflow-entry-points.md) |
| Who owns caches, polling, invalidation and performance evidence? | [Performance ownership](../009-migration-to-react/017-performance-ownership-observability-and-tuning.md) |
| What changed recently or is still planned? | [Capability addenda](#current-capability-addendum); distinguish implemented behavior from plans |
| How are agents and Skills routed? | [Agent orchestration](../015-professional-agent-orchestration/000-master-professional-agent-orchestration.md) and its [artifact registry](../015-professional-agent-orchestration/agent-artifact-map.json) |
| Where is the separate post-processing API documented? | [Service instructions](../../post-processing-service/AGENTS.md) and [service README](../../post-processing-service/README.md) |

The normal application dependency direction is React feature -> shared API
client -> HTTP route -> owning application/domain facade -> repository. Provider
dispatch stays behind Generation; wallet mutations stay behind Credits;
reference authority stays behind Reference Processing. A caller must not bypass
another capability's facade to write its repository. The standalone
post-processing service has its own API/domain/adapters and service instructions.

### Central Map Maintenance Contract

Documentation-only clarification, 2026-10-10. Owner: architecture governance.
Scope: this index and repository agent instructions; no runtime or ownership
change, new agent runtime, generated inventory or full-repository audit.

1. On every task, check whether capability ownership, a public entry point,
   dependency direction, configuration owner or runtime data location changed.
   Adding, moving, renaming or retiring an architectural boundary also triggers
   this check, including deletion of obsolete paths.
2. Update the affected ownership rows in this file in the same change set.
   Link the owning requirement and mark planned versus implemented behavior.
   An addendum may explain a change but must not leave the canonical map stale.
3. Update affected consumers, local instructions and registries as needed. Keep
   detailed feature contracts in their owning requirement; link instead of
   copying them here. Do not list every component, fixture or generated file.
4. For changes inside an already documented boundary, record "architecture map
   unchanged" in the task evidence rather than making timestamp-only edits.
5. Before handoff, verify new/changed local links and mapped source paths, review
   the scoped diff and report architecture updates or remaining discrepancies.
   Proposed runtime data files need not exist before their first valid write.

Delivery sequence for this clarification: add the quick navigation above, bind
root instructions to this maintenance contract, then check the added links and
diff. Acceptance: an agent can locate the relevant owner without a full tree
scan, and structural changes explicitly require a same-change map update.
This is a required workflow gate, not an implemented automatic drift detector.

## Current Capability Addendum

### Separate Frontend Rebuild — Image, Comparison and Video Preview (2026-11-20)

[Dub & Sub Studio](../024-frontend-rebuild/008-dub-sub-studio.md) adds a sibling workspace at `/dub-sub` in FE24. `web-next/src/features/dub-sub/` owns Projects, the timed subtitle/dub editor and its JSON presentation defaults. The retired `/dub-sub/voice` bookmark redirects to Projects. `/dub-sub/setup/voices` opens the shared DubbingVoiceSetup; `/dub-sub/projects/:id/setup/voices` returns to the project's SpeakerReview. Dub projects own speaker profiles and per-language character assignments. The Voice Studio facade owns saved presets, their private references, and quoted cue-level dubbing. Project requests use the canonical identity-aware API client. `server/app/routes/dubSubRoutes.js` calls `server/domain/dub-sub/DubProjectService.js`; `server/repositories/dub-sub/DubProjectRepository.js` owns revisioned project metadata and resolves actor-scoped private media inside `DUB_SUB_DATA_DIR`. Take references use the Voice Studio facade and its durable take pins. Private uploads, renders and peaks are served through project routes. Public OFL subtitle font assets live under `client/assets/dub-sub/fonts/`. FFmpeg rendering and OCR orchestration live in the Dub domain. Preview and burned-in video share the pure word/grapheme formatter in `server/domain/dub-sub/subtitleLayout.js`. FastAPI supports local OCR through `post-processing-service/api/routes.py` and `post-processing-service/domain/dub_language_manager.py`. [Operator guide](../024-frontend-rebuild/011-dub-sub-operations.md) The project-owned `DubBatchService` persists per-language run manifests inside the private project record. `dubbing-batches` prepare, advance and read routes return public progress, while `BatchControls.tsx` resumes through `dubBatchApi.ts`. Per-line generation and take ownership stay behind Voice Studio; the editor applies speaker detection to existing cue IDs through `detectCueSpeakers.ts`.

Dub & Sub and Audio Scripts share the pure PCM16 measurement and gain functions in `server/domain/voice-studio/speechLoudness.js` and the targets in `server/config/voice-studio/speech-loudness.json`. Project and audio-script records own optional `loudness` preferences. Web Next uses `web-next/src/features/dub-sub/Loudness.tsx` for controls and per-take WAV playback/download. DubExportService applies compensation before mixing and limits the final mix.

Dub & Sub series organization belongs to `server/domain/dub-sub/series.js` through DubProjectService and DubProjectRepository. GET/PATCH `/api/dub-sub/projects/series` use actor-local `series.json` beside projects.json with independent version checks. GET `/api/dub-sub/projects/voice-history` aggregates timeline usage through VoiceStudioApplicationService.dubVoiceIndex. Web Next shares `web-next/src/features/dub-sub/Series.tsx` between projects, casting and voice setup.

The [Audio Scripts workflow](../024-frontend-rebuild/008-dub-sub-studio.md) at `/dub-sub/audio-scripts` and `/dub-sub/audio-scripts/:id` lives in `web-next/src/features/dub-sub/audio-scripts/`. The Voice Studio application service owns typed `audio-script` documents, actor-scoped casting, row revisions and selected takes. Its shared API and Zod schemas live in `web/src/features/voice-studio/`. The Seed catalog under `server/config/voice-studio/` defines the supported audio controls. Preview and WAV export read private take media through the authenticated client. `scriptWav.ts` assembles selected PCM samples and authored pauses in document order.

Audio Scripts store optional row `modelId` overrides. Dub projects and cues store `voiceModelId`. Generation resolves the quoted model through `SpeechGenerationService`, using `server/providers/SeedSpeechProvider.js` for 1.0 and `server/providers/ModelArkSpeechProvider.js` for 1.5. ModelArk retrieves signed WAV output directly into the existing private asset pipeline. Rates remain in `server/config/credit-pricing-policy.json`.

For contextual audio transcription and text-only cue translation the Dub domain sends extracted audio or selected source lines and story context through `server/domain/generation/SceneTranscriptionService.js`. The Generation service uses `server/providers/GeminiSceneTranscriptionProvider.js` and reads `server/config/dub-scene-transcription.json`. The Dub repository owns each project's private `scene-previews.json` for request replay and validated results for the current revision. Cue-level `suggestedDelivery` and director-owned `deliveryOverrides` belong to the Dub project and are keyed by dubbing language. The voice inspector sends their effective values to the existing speech document and quote workflow.

The same project service owns confirmed permanent deletion at `DELETE /api/dub-sub/projects/:id`. Its repository records deletion intent in the actor's existing project index until project-private files and Voice Studio pins are cleared. Projects can resume an interrupted deletion with the original revision.

[FE24](../024-frontend-rebuild/000-master.md) owns `web-next/`, an isolated
Playground preview on local6502, one fixed palette and TH/EN. Implemented routes:
`web-next/src/features/comparisons/` owns Comparison presentation per
[FE24-CMP](../024-frontend-rebuild/006-comparison-workspace.md); Video presentation
stays in `features/playground/` and shared `components/media/` per
[FE24-VID](../024-frontend-rebuild/007-video-workspace.md). Navigation order is Image, Comparison,
Video. [Web-next credit policy](../../server/config/web-next.json) controls billing at this frontend's trusted ingress.
[WorkspaceCreditPolicy](../../server/domain/credits/WorkspaceCreditPolicy.js) owns workflow eligibility and the unmetered admission marker. Financial operations continue through [CreditApplicationService](../../server/domain/credits/CreditApplicationService.js).
Story & Shots applies this policy to chapter planning, chapter writing, scene proposals and shot proposals. Cinematic Writing keeps the actor-bound execution receipt and source revision check in both billing modes.
The root Cinematic project owns writing model and skill selections for its chapters. The authoring manifest exposes the public [writing catalog](../../server/config/cinematic/story-writing.v1.json). Cinematic resolves selected skill IDs into editorial instructions for Generation and includes the effective writer in the writing quote source.
Project-defined skills are stored with those writing settings. Web Next and Cinematic use the [task skill selector](../../server/config/cinematic/selectStorySkills.js) for the recommended subset. The series owns the initial episode number, imported prior-story summary and the review state of affected chapters. Scene and shot authoring consume confirmed canon and the neighboring chapter excerpts through Cinematic.
`GET /api/web-next/config` projects the effective policy. Vite's server proxy and
`server/middleware/webNextCreditPolicy.js` identify requests at the backend; browser inputs carry no billing authority.
The local proxy credential lives in an OS user temp directory scoped to this checkout.
Generation persists billing mode with newly admitted work so later reads and settlement use its original mode.
Legacy routes accessed directly continue through their existing Credits contracts.
`web/` remains the
default frontend; FE24 Comparison/history inspection is self-contained with no
previous-workspace link. `web-next/src/lib/canonical.ts`
is a temporary explicit bridge to existing identity/API/schema/polling owners, not
a duplicated client or shared package. New drafts use actor/auth-mode-scoped FE24
namespaces. Generation adds read-only `/api/generation/requests/:requestId` through
its facade and Credits' read-only request mapping; no billing mutation/replay is
performed by lookup. Identity adds only explicit loopback6502 origins to qualified
development bypass. No production mount, server storage migration or new provider
path. See [implementation evidence](../024-frontend-rebuild/005-implementation-checkpoint.md).

Comparison adds read-only `/api/comparisons/policy` and `/api/comparisons/requests/:requestId`
through ComparisonOrchestrator/ComparisonRepository; Video adds read-only
`/api/generation/video/requests/:requestId` through VideoGenerationApplicationService
and its existing repository. These return actor-owned durable mappings without provider
polling, dispatch or Credit mutation. Stable intent is persisted before POST under
FE24 comparison/video draft and intent namespaces; actor-scoped navigation handoffs
are cleared after consumption. Native Video playback/seek/download uses existing
same-origin authorized delivery; no public media route or storage location was added.

### Authentication Delivery (2026-10-12; Customer Login Source Milestone Accepted)

[AUTH-019](../019-implementation-commercial-feature-plan/Phase2-04-authentication-sessions-and-authorization.md)
owns email/password, purpose-bound email OTP, Google/Facebook, verification,
linking/recovery, sessions and the mock-to-real identity boundary. Its
`authentication/` documents and task-plan now authorize implementation. T01/T02
design contracts and the separate shared PostgreSQL foundation are reviewed;
Auth harness, normalized Identity persistence and private prepared-operation,
reconciliation, fixture-delivery, purpose-bound challenge, mail-event suppression
safe public-policy projection and private session/context/facade services are
implemented and isolated-tested. Enrollment, Primary password/OTP Login,
explicit unknown-email enrollment exchange, Action assurance and reset now extend
these same owners (additive migrations0008 through0011). Runtime authentication
composition is implemented and isolated-qualified under AUTH-T15D. Actual task reviews/status live in
AUTH-012 and the owning JSON plan.
`server/config/authPolicy.js` currently owns frozen challenge fixture policy;
`IdentityPublicPolicyService` projects explicitly qualified method configuration.
Validated development toggle and isolated guest/bypass HTTP compositions are
implemented; qualified persistent runtime configuration and canonical factory now exist. T15B/C private-surface cutover is source-accepted with all16 isolated server Login groups passing. Live activation still requires configured deployment inputs. Identity extends its existing domain/repository,
actor middleware and `/api/me` anchors. `IdentityApplicationService` now exposes
isolated config/session management, SQL-derived actor/preferences/status and
transactional session Audit with socket-derived request peer. Runtime composition
uses persistent separated keys and status-only schema checks, with bounded native adapters and mail dispatch. Shared authentication guard, unavailable-method entry,
typed API, transient route-local flow, explicit signup and password/OTP Login
forms are implemented under `web/src/features/authentication/`. The forgot
entry offers OTP access; ResetPasswordRoute implements explicit replacement,
bounded receipt reconciliation and ordinary Login after success. Google server
source and additive0012 provenance plus Facebook additive0013 are independently source-qualified. Login/Registration/Reset/social callback UI and published legal links are implemented; Facebook deletion status acknowledges request receipt only. Account-security/MFA UI and live deployment remain pending. `web/src/lib/auth/` retains
shared actor state. Production identity/session/Audit persistence follows the
Phase2-03 PostgreSQL foundation; no new runtime JSON or selected auth vendor is
introduced. Credits, Generation, Assets, Community and Support retain their
owning public workflows. Canonical ownership rows below distinguish the planned
extensions from current mock identity behavior.

### Requirement-Linked Agent Coordination (2026-10-10)

[AGENT-ORCH-008](../015-professional-agent-orchestration/008-coordinated-requirement-delivery.md)
owns complexity routing, task packets, integration and review gates. Simple work
stays single-agent; complex work uses bounded dependency-aware coordination.
Project-local Codex profiles/config belong to `.codex/`; they reference existing
domain charters and do not replace `.agents/skills/`. The canonical registry is
`requirements/015-professional-agent-orchestration/agent-artifact-map.json`.
Read-only validation lives in `scripts/agent-orchestration/` with the public
`scripts/verify-agent-orchestration.mjs` runner and owning tests under `test/`.
Task state is development documentation beside each owning requirement, never
application runtime data. No server/API/queue, global credentials or permission
owner changes. Configuration loading and model execution evidence are separate.

### Tutorial Learning And AI Cinema (Increment A, 2026-10-08)

[TUT-022](../022-tutorial-learning/000-master.md) documents a new admin-only local
POC for courses, teaching, private video playback, Credit-funded entitlements,
learner statistics and course-level monthly/yearly financial reporting. Increment A
implements only Admin-owned draft metadata/catalog editing; streaming, entitlements
and money reports remain pending. No balances or live runtime data were changed.

Tutorial ownership: `web/src/features/tutorials/`,
`server/domain/tutorials/`, `server/repositories/tutorials/`, tutorial HTTP routes
under `server/app/routes/`, and metadata under `server/data/tutorials/` via paths
configuration. Assets retains private media/storage/processing; Credits retains
all wallet mutations and funding attribution; Finance retains financial projections.
The existing Community home owns the gated Course landing band; routeRegistry
owns the separate Tutorial menu. Existing static home tutorial samples are not
paid Courses. Paid funding-lot evidence and policy approval are required before
Credit consumption can be reported as cash-backed Course value, never assumed
cash revenue/profit. See the packet for unresolved decisions and T01-T20 gates.

TUT-008 extends this planned foundation to a separate AI Cinema catalog with
Admin-only initial upload/publication. Free Chapter/episode counts are per-title
authoring settings, not fixed at three. Proposed `server/domain/content-access/`
and matching repository/data paths own shared offers/orders/entitlements; this
supersedes tutorial-only purchase ownership. Tutorial/Cinema adapters reuse that
facade plus Assets, Credits and Finance, without another wallet or AI queue.
Cinema feature/domain/repository/data ownership uses `ai-cinema`; Cinematic Studio
remains the authoring tool and never auto-publishes. `paths.js` now registers
Tutorial/Cinema catalog JSON paths, created lazily on successful draft saves.

Increment A is implemented: shared React catalog authoring and API
contracts live in `web/src/features/content-catalog/`, with thin route entries in
`features/tutorials/` and `features/ai-cinema/`. This shares actual catalog/editor
behavior without making Tutorial the owner of Cinema UI. It does not own payment
or entitlement state. Live billing, uploads and financial reporting remain gated
until their implementation tasks and policy decisions pass. `learningRoutes.js`
registers the `/api/learning` transport; `LearningAccessPolicy`/`catalogContract`
provide shared gates and validation, not an implemented commerce engine.
`learningPolicy.js` requires explicit `LEARNING_ENABLED=true`, excludes production,
and fixes billing/publication off. Metadata repositories use atomic JSON storage;
`MockUserRepository` includes accountStatus in actor projection. TUT-009 records
focused checks, isolated responsive/API evidence and remaining live-UAT gaps.

Increment A implementation is authorized: shared React catalog authoring and API
contracts live in `web/src/features/content-catalog/`, with thin route entries in
`features/tutorials/` and `features/ai-cinema/`. This shares actual catalog/editor
behavior without making Tutorial the owner of Cinema UI. It does not own payment
or entitlement state. Live billing, uploads and financial reporting remain gated
until their implementation tasks and policy decisions pass. See TUT-006 progress.

### Shared Generation Selector UX (2026-10-02)

GEN-UX-021 R5 replaces the narrow Playground composer with an expandable full-width
authoring surface. `PlaygroundGenerationWorkspace.tsx` owns transient disclosure,
editing/IME deferral and one-shot collapse from caller-provided successful-media
keys. Image/group/Comparison and Video callers retain authoritative task state;
no new polling, cache, persistence, Credit or provider path. Writing sits left,
yellow render settings right, output/Queue/Recent below. Studio/dialogs are unchanged.

GEN-UX-021 R6 keeps that ownership: entry/tab disclosure starts expanded and
caller-provided active/submitted render identity distinguishes new completion from
restored history. Container-aware Comparison layout and corner gradient are scoped
to Playground render settings in `playground.css`; no business-state migration.

GEN-UX-021 R3 extends Playground's compact header/composer to guided Character
Look Sheets while preserving Profile form, identity, draft and review ownership.
Shared render-signature styling belongs to `generation-options.css` through the
existing `GenerationEngineShell`, `EngineTargetPanelFrame` and Playground workspace
frame. One ancestor frame suppresses nested framing. No new runtime data owner.

[GEN-UX-021](../009-migration-to-react/021-generation-options-ux.md) is a
shared image/video selector implementation. Existing presentation
owners are `web/src/components/generation/EngineTargetPanel.tsx`,
`VideoEngineTargetPanel.tsx` and `web/src/components/comparisons/ComparisonConfigurator.tsx`.
VideoEngineTargetPanel derives its duration slider/number input from the public
catalog's complete integer durations and exact mode; sparse/prompted models retain
the dropdown. Seedance2.5 duration admission is owned by
`server/config/cinematic-video-models.json` and `server/config/videoPaidActivation.js`
(`getVideoPaidActivationDurations`), projected by VideoCapabilityRegistry. Its
explicitly versioned4–30 range extends only duration within existing paid
resolution/audio/reference-count profiles; measuredCases remain historical data.
No Credit calculation, ledger, output store or failure-log ownership changes.
Feature callers retain orchestration, drafts, references and actions; Generation
and Credits retain their public workflows. `GenerationModelPicker.tsx` and
`GenerationOptionSelect.tsx` live under `web/src/components/generation/` and own
controlled presentation only. Theme/container styling belongs to
`web/src/styles/generation-options.css`. Playground opts into composer placement
through the existing workspace; guided forms/settings remain feature-owned.
No new runtime data path, cache, provider catalog or billing service is introduced.
The linked packet owns the 17-context inventory, 13 delivered tasks and explicit
remaining parent-route UAT. The existing reference runner owns selectable checks;
`scripts/verify-generation-options-layout.mjs` owns isolated browser fixtures.
The client Video schema now accepts the server's existing `actual_usage` mode,
without changing the Credit lifecycle. Focused checks passed; full paid UAT is not claimed.

GEN-UX-021 R2 is implemented and fixture-verified: Playground Image/Video use a left engine/reference/prompt/action panel and a
right output/actions/Queue/Recent region. Existing option controls and other
feature placements remain authoritative. GO-T14-T18 extend the existing
workspace/CSS ownership. `GenerationReferenceDisclosure.tsx` under the shared
Generation components owns collapsible presentation only, not reference processing.
GEN-UX-021 R8 opts general Image/Video into the persistent creation sidebar;
Look Sheet keeps the expandable workspace. Shared `GenerationOutputControls.tsx`
owns a presentation-only React portal target for existing panel output controls
at the sidebar foot; state, capabilities and callbacks stay in the owning panels.
`PlaygroundGenerationWorkspace.tsx` and `web/src/styles/playground.css` own its
responsive canvas, empty state and placement, with no automatic completion scroll.
No new runtime data path, cache or persistence owner is introduced.
The existing `PlaygroundRoute.tsx` owns the compact editable-workspace entry header;
guided headers remain unchanged. Image36/maximum-reference Video18 actual-route
cases and focused tests passed. No backend restart or paid generation was used.

### AI Credit Activation (Commercial Phase2-23, 2026-10-02)

`CreditApplicationService.quoteWriting/reserveWriting` owns text Credit quotes
and reservations. `CinematicApplicationService.quoteWriting/executeWriting`
owns actor/source parity and delegates existing authoring use cases. Generation's
`CinematicWritingOperationService` owns durable receipts, idempotent delivery,
settlement retry and interrupted-dispatch reconciliation. It extends the existing
`PromptEnhancementRepository` with the `cinematic_text` kind; Look Sheet recovery
is isolated by kind. No new runtime file or wallet is introduced. Startup recovery
preserves these reservations instead of generic orphan refunds. Receipt results
expire after seven days; the existing 5,000-record repository cap still applies.

API routes expose server-priced writing quotes and actor-owned operation recovery.
Full Story generation remains free; separately requested authoring AI requires
consented quotes. Video usage settlement and category profit policy remain owned
by the existing Credits and Video Generation facades. Accepted quotes and prior
POC history are not repriced. See Commercial Phase2-23 and its task packet.

`PricingConfigurationService` under `server/domain/admin-configuration/` owns
the published pricing read facade. `pricingDraftValidation.js` validates the
three category markup values before audited Admin publication. Credits reads
that facade; it does not mutate Admin repositories. Runtime publication reuses
the existing Admin configuration revision store, not a second pricing file.
`server/config/credit-pricing-policy.json` owns default rates/floors/markup;
`CostPlusPricing.js` owns shared arithmetic. `server/config/videoPaidActivation.js`
owns the development/test measured-profile activation boundary; the base video
catalog remains the qualification evidence owner.

Measured OpenAI image and paid Look Sheet text quotes reuse `CostPlusPricing`
with the matching published category markup; static image tariffs and accepted
snapshots remain unchanged. `CinematicStoryPlanService` exposes its configured
repair allowance for billing and disables unpriced provider fallback only for
paid authoring calls, retaining existing direct-helper behavior.
Finance's existing read-only `FinanceReportService` includes unused-reservation
release events in returned-Credit totals. It does not create cash/profit evidence
or mutate another capability's ledger.
Video's application facade coalesces active submissions by task store, actor and
idempotency key, matching request/quote/workflow fingerprints. The promise-only
map is bounded by `videoRecoveryPolicy.maxConcurrentSubmissions` (environment
`VIDEO_SUBMISSION_MAX_CONCURRENT`, default32, range1-256), rejects overload before
reservation and clears on submission/refund completion, never TTL eviction.
This is single-process protection, not a distributed queue/lock. Definite local
preflight rejection can refund only when no durable dispatch task exists;
ambiguous/unreadable states preserve the hold and terminal reservations cannot
dispatch again.

`cinematicWritingBilling.ts` uses server-priced quotes and the registered consent
UI, not a browser wallet. `state/cinematicWritingRecovery.ts` keeps an actor-scoped
bounded index (64 IDs/fingerprints, no prompt/results) using shared persistence.
Generation receipts reuse `DATA_FILES.promptEnhancements`. Offline test groups
belong to `scripts/test-ai-credit-activation.mjs`; responsive intercepted fixtures
belong to the Cinematic consent and Admin pricing verification scripts.

### Project Characters And Bulk Consent (Rewamp 017, 2026-10-01)

`CinematicProjectNavigation.tsx` owns route-backed Story/Characters controls;
`CinematicCharactersWorkspace.tsx` composes the existing root-owned Cast, Look
and voice contracts. `/characters` is additive; `/cast` still opens Full Story.
Selected Character uses the route search parameter; Story return context is
actor/Project-scoped router state. Existing writer recovery remains authoritative.
`CinematicMomeloLookImport.tsx` uses the existing trusted-source facade and Profile
Review, not a new asset library, verifier or generation pipeline.

`CinematicApplicationService.getWardrobeLookRemovalImpact/removeWardrobeLook`
owns root-only binding removal and atomic invalidation across related active
Chapters via `CinematicSeriesService.readCharacterWorkspace` and its existing
mutation boundary. Version plus usage fingerprint protects reviewed destructive
scope. Original library files/Looks, receipts and historical output assets remain.
`CharacterLookService.importMomeloSheet` owns the strict categorized original
import through the existing trusted-source/wardrobe authority facades. Optional
uploaded bytes must match the owned original hash. Import is not approval.

Shared `useCreditConfirmation` adds opt-in mandatory consent for bulk, without
changing single-operation preferences. `CinematicWritingConsent.tsx` composes
unbilled proposal confirmation. Storyboard batch estimates retain Generation's
quote and settlement owners; one expiry timer is bounded to the open quote
snapshot and cleared on close/change/unmount. No Job polling loop is added.
Shot First Frame presentation reuses selected source, authenticated media/viewer
and current Project updates. No runtime paths, repository or provider dispatch
owners change. Focused evidence: `Rewamp/tasks/017-project-characters-and-bulk-consent.md`.

### Generation Consent And Identity Preferences (Rewamp 016, 2026-09-27)

`server/domain/identity/UserPreferenceService.js` owns self-only GET/PATCH
`/api/me/preferences` through identityRoutes and MockUserRepository. The existing
`resolveDataFile('mockUsers')` store (`server/data/identity/mockUsers.json`) gains
an additive `preferences.confirmCreditUsage` boolean, default true. No new store,
backfill, provider path or financial mutation. Strict patches cannot change actor,
roles or another user's preferences.

`web/src/lib/auth/userPreferences.ts` owns the actor-scoped preference query:
60-second stale time, five-minute inactive GC, no polling. PATCH cancels older
reads before replacing cache; stale/error reads cannot authorize skipping consent.
`web/src/components/generation/useCreditConfirmation.tsx` owns presentation and
exact request/actor/estimate consent, used by GenerationExperience and both video
workspaces. Identity owns preference persistence; Generation retains submission,
quote validation and settlement. AccountPreferencesDialog restores confirmation
through AccountMenu; character profiles are not account preference storage.

See `requirements/016-cinematic-studio/Rewamp/016-generation-confirmation-and-writer-tools.md`.

### Cinematic Flow Hardening (Rewamp 015, 2026-09-27)

`web/src/features/cinematic/state/useCinematicTextRecovery.ts` owns bounded,
actor/Project/document-scoped writer and timeline browser recovery through the
existing actor storage facade. `CinematicRecoveryNotice.tsx` owns explicit recovery
and stale-baseline consent. No server autosave, media cache or new polling owner.
The client storage key is `mpf.react.draft:cinematic-text-recovery:<actorId>`;
schema 1, at most 12 documents, 600,000 serialized characters, seven-day retention.
No Base64/media; saving/discarding clears only the matching submitted document.

`components/authoring/ShotProductionReadiness.tsx` is a read-only advisory projection
of existing Shot/source state. Submission validation stays in Generation/Cinematic.
`components/CinematicChapterFinal.tsx` composes selected-Take review, current
Scene/Shot order and existing Assets clip bundle. The old timeline remains an
explicit `?editor=timeline` view. Shared clip-bundle DTO and read contract belong
to `cinematicSchemas.ts`/`cinematicApi.ts`, not a local dialog schema.
The manifest query is actor/Project/version-scoped, GC 60 seconds, no interval,
no focus/reconnect retry; approval/version changes invalidate its key.

Portable partial-reference resolution stays behind
`CinematicApplicationService.exportShotWriter` and `CinematicVideoReferencePlanService`.
Per-slot errors are sanitized; available authorized images retain contiguous
numbers. Ambiguous manual image numbering disables prompt copying, not valid-image
downloads. Normal generation still fails closed. `VideoClipBundleService` permits
unavailable items only through an explicit read-plan option; downloads still check
version, ownership, hashes and partial consent. No runtime data path, provider,
Credit, repository owner or public visibility policy changes. No files moved.
Verification and limits: `Rewamp/tasks/015-cinematic-flow-hardening.md`.

Rewamp/014 extends CinematicSeriesService with atomic Chapter ordering, stable
Series.storyProjectId and a shared Character/video-direction projection. Scene
ordering remains behind CinematicApplicationService. CinematicAuthoringContinuity
is a bounded internal context/fingerprint helper; CinematicProjectVideoDirection
adds root-owned defaults to the existing video compiler without a second pipeline.
Read-only writer-export uses the existing video reference authority service and
the existing Shot document compiler. CinematicPortableShot owns only copy/download
presentation and authenticated media retrieval, not asset publication or dispatch.
No runtime directory, provider client, wallet flow or polling cache is added.
Character Profiles now owns look-sheet.v5 editorial 9:16 with explicit three_quarter
crop semantics. Its repository accepts that versioned review set; v2/v3/v4 recipes
and stored crop manifests remain supported for historical/pending images.

Rewamp/013 adds reviewable Chapter outline snapshots within existing Cinematic
Project records. CinematicApplicationService remains the mutation boundary;
CinematicChapterOutline is an internal validator/context helper. Advisory writing
economics stays behind CreditPricingPolicyService and CinematicWritingPricing;
no wallet mutation, parallel queue or runtime directory is added.

### Cinematic Rewamp Planning (2026-09-19)

[Cinematic Rewamp master](../016-cinematic-studio/Rewamp/000-master.md) owns the
planned Story/Production/Final experience and its P00-P08 task/verification gates.
The confirmed product hierarchy is Project -> optional Season -> Chapter -> Scene
-> Shot. The plan extends current Series grouping into the user-facing Project
root while retaining existing Chapter production-unit IDs, media and receipts.
CinematicApplicationService and CinematicProjectRepository remain canonical; no
new Generation, Credits, Reference Processing or Asset storage owner is proposed.
Runtime configuration/navigation and hierarchy/dossier foundations are partially
implemented; 007 records their evidence. Replacement authoring screens, migration
and cleanup remain planned. Rewamp/002 documents configuration under
server/config/cinematic and compatibility; Rewamp/008 owns measured cleanup gates.
Original Draw.io, workflow text and examples remain preserved inputs.

Rewamp/009 owns one-mode Shot document authoring. Rewamp/010 owns the full Cinematic
authoring redesign from project entry to Render handoff. New authoring presentation
stays under web/src/features/cinematic; shared EngineTargetPanel,
VideoEngineTargetPanel, GenerationResultSurface, GenerationQueueStatus and Job Center,
plus current Cinematic ProduceMediaReview, VideoTakeList and ProduceShotQueue, retain
their existing presentation and capability owners. Render/Finish may be extracted
from CinematicStageContent without redesign or a parallel generation controller.
No new runtime storage or Generation/Credit ownership is introduced by this design.

The first Rewamp Shot-authoring slice now adds `CinematicShotAuthoring.js` behind
the existing CinematicApplicationService. It persists bounded per-Scene Shot
proposals in the existing Project record, preserves stable Shot IDs and historical
production evidence on Apply, and exposes one versioned `shotDocument` writer.
`CinematicFullStoryService` and the configured OpenAI text provider create only
reviewable provider-independent Shot documents. They do not dispatch media,
reserve Credits or create a second repository/runtime path. The implemented
`CinematicShotDocumentCompiler` now projects OPENING and timed action into the
existing still/video compilers. Document-to-dialogue speaker binding, a separately
editable Video Prompt and the writer's existing-Render handoff are implemented in
the scoped Shot workspace slice. Rewamp/009 section 13 and tasks/008
reconcile the 2026-09-25 Cast/voice/exchange/Video Prompt workspace: reuse shared
Cast dossiers through CinematicSeriesService, existing reference authority and
dialogue timing. The existing Shot record now holds speaker bindings and an optional
source-fingerprinted Video Prompt override. CinematicShotDocumentCompiler owns the
readable projection; CinematicVideoPacketCompiler owns final provider rendering.
CinematicSeriesService owns voice-only shared dossier edits. The isolated browser
check is scripts/verify-cinematic-shot-workspace.mjs; no new runtime storage path,
Character owner, Generation pipeline or Credit workflow is introduced.
Rewamp/004 section 8 owns the subsequent Character Look -> Scene -> Shot reference
slice. CinematicCharacterLooks reuses the existing Profile Look upload/generation/
review dialog and Character query contract. CinematicSceneLooks reuses
SceneCastLookSelector and the versioned Cinematic Scene binding endpoint. Shared
Character projection remains behind CinematicSeriesService; root approved-Look
bindings are immutable and Scene/Shot selections pin them. Reference provenance is
projected by the existing storyboard adapter and video reference plan, not a new
compiler. CharacterLookService selects configured look-sheet.v3 creative presets
for new versions, keeping legacy v2 pending generations compatible. No new runtime
storage directory or provider dispatch owner is introduced.
Rewamp/004 section 9 adds a version-pinned portrait Look recipe v4 under the same
Character Profiles owner. New generated Look versions persist their recipe version;
the recipe owns output ratio and crop regions. New plan requests, including those
for existing drafts, use the current portrait recipe. Existing v2/v3 pending results
keep their original recipe validation and square crop manifests on adoption. No new media workflow or data
directory is introduced.
Shot proposal authoring uses the existing Cinematic text-provider router for one
configured Gemini fallback on transient OpenAI transport/timeout/rate/server
failure. Both adapters share the same strict Shot schema; invalid input, auth or
structured-output failures do not fall back, and no provider call is retried.

Rewamp/tasks/000-task-index.md decomposes the existing plan into page-owned delivery
packets. These files are requirements/execution records only. They do not introduce
new runtime capability folders. Shared route/API/schema/config edits are integrated
through the foundation packet; protected Produce/Finish extraction has one owner
in the Render integration packet.

### Tracked File Retirement Audit (2026-09-14)

[Unused-file candidates audit](unused-file-candidates-audit.md) owns the
read-only inventory and deletion review queue. Scope is Git-tracked files at
the audit date, with dependencies, generated build/test output, root scratch
files and the retired Vanilla browser runtime reported separately. The audit
must verify entry points, active test/script references and migration gates;
it must not delete files or treat absent static imports as proof of safety.
Acceptance: reproducible baseline/counts, explicit candidate paths or bounded
path groups, risk/owner checks and percentages using one stated denominator.

### Module Consolidation Audit (2026-09-14)

[Module consolidation audit](module-consolidation-audit.md) extends the file
retirement inventory with first-party module ownership, static import evidence,
duplicated policy/utility logic and protected lazy-route/runtime boundaries.
It is a review-only plan: no module is merged or removed in this task. Each
candidate needs a canonical owner, consumers to update, focused parity checks
and a measured net file-count reduction before an implementation is approved.
Report source-only and cumulative Git-tracked statistics separately so
dependency de-tracking is not mistaken for functional simplification.

### Standalone Post-Processing API Plan: Faceless Previs First (2026-09-14)

[021-post-processing-service](../021-post-processing-service/000-master.md)
is the canonical requirements and ordered implementation-plan folder for the
separate API proposed in
[Momelo Post Processing Service](Technical-Documents/momelo-post-processing-service-implementation-plan.md).
The first implementation slice is **Faceless previs**: a bounded, private,
non-billable face-landmark and deterministic white-mask derivative for
Cinematic Storyboard images or a preceding selected Take's extracted last
frame. The rest of the source proposal (image/video enhancement, audio
analysis, voice repair/lip-sync, GPU/cloud platform and pricing) is planned
in separate later phases, not activated by this documentation.

The API-first local pilot now lives under post-processing-service/api,
post-processing-service/domain, post-processing-service/adapters and
post-processing-service/config, with service-scoped AGENTS.md, validated
runtime .env and versioned non-secret JSON policy. It uses a checksum-pinned
ignored model under post-processing-service/models.
The direct Windows `post-processing-service/scripts/start-service.bat` owns
interpreter/bootstrap selection: `POST_PROCESSING_BASE_PYTHON` defaults to
`D:/Program Files/Python3/python.exe`, with a separate default venv at
`D:/applications/momelo-post-processing/venv-py313`; `VENV_DIR` can select another
working environment. The legacy3.10 venv/model environment is preserved.
Post-Processing `ExpressiveTtsPolicy` owns the TTS model/vocoder/cache paths;
`HF_HOME`/`HF_HUB_CACHE` project to its `hfCacheDir`, with optional
`POST_PROCESSING_TTS_VOCODER_PATH`. Existing Thonburian checkpoints stay under
`D:/applications/momelo-post-processing/models/thonburian-tts`; new Vocos files
and Hugging Face/Torch caches stay under `D:/development/temp/momelo-models`.
The existing model downloader owns pinned Vocos artifact preparation.
The direct Windows launcher prepares official CUDA wheels when an NVIDIA GPU
is detected and checks availability before service startup; CPU-only hosts keep
the base runtime. Python package/model caches and temporary downloads stay on D.
scripts/start-web-next-api.mjs launches it separately with an ephemeral internal
token; server/providers/PostProcessingServiceClient.js connects Core over
loopback. server/domain/assets/FacelessPrevisAssetService.js imports the
immutable derivative using the existing AssetRepository and outputs path.
No new durable runtime store exists. Durable Jobs, private media grant,
model-license evidence and deployment ownership remain open in the 021 plan.
The later local-only dialogue POC adds an opt-in private scratch store for
expiring media/voice profiles under the standalone service data directory and
extends its existing JobQueueManager for audio operations. Its API lives in
post-processing-service/api/dialogue_routes.py; deterministic editing is in
adapters/dialogue_audio_adapter.py, optional OpenVoice conversion in
adapters/openvoice_conversion_adapter.py, and isolated inference in
domain/dialogue_worker.py. New model downloads/caches are directed to
`D:/development/temp/momelo-models` by the dedicated batch/setup scripts.
This is not a Core Asset/Credit integration and does not change the Faceless
previs pilot ownership above. Runtime and model quality qualification remain
open in the 021 dialogue plan.
Existing Core Assets registers
immutable derivatives, Cinematic owns Storyboard selection/approval,
Generation owns provider Jobs and Credits alone owns billing. The new
service may own only internal processing Jobs and temporary media; it must
not create parallel Generation, Asset, Cinematic or Credit workflows.
Existing provider Generate Faceless choices and full-face generation remain
available. The new API is dev-pilot only; production availability defaults off.

### Cinematic Historical Take Eligibility And Produce Disclosure (2026-09-13)

Produce-video-pipeline/024 extends the existing CinematicApplicationService
review/approval facade. CinematicTakeEligibility and the packet compiler's
authored-authority fingerprint compare immutable receipt/submission evidence
with current Shot content while ignoring only prompt/compiler metadata and
version counters. Existing VideoProviderTaskRepository batch reads supply
actor-owned terminal status, settlement and media probe without a new poller or
runtime store. CinematicVideoReferencePlanService reviewExistingTake reconstructs
ordered historical references without current new-job capability gates; it
still resolves owner-owned Cast/Look assets and compares the original reference
fingerprint. New generation continues through unchanged capability checks.
React Produce merges the reviewed Take status/reason, keeps preview separate
from approval, collapses Video references and role-gates the raw prompt while
retaining editable Shot direction. Focused runner: scripts/test-cinematic-video.js
take-eligibility. No new Credit, provider dispatch or persistence path.
The 024 follow-up uses the same approval command for an explicit, audited
duration-only override when an immutable receipt proves all other Shot fields
unchanged. It does not relax source, Cast/Look, task, settlement or probe gates.
Produce previews the newest eligible Take when the latest is blocked, but never
approves it automatically. See 024 for the owner confirmation and support request.

### Cinematic Pilot Timing And Prompt Preparation (2026-09-13)

Cinematic enhancement-core-engine/050 coordinates delivery, not another runtime
owner. Existing CinematicApplicationService and CinematicVideoPacketCompiler own
selected Take timing, immutable authority and derived usable ranges. Original
download bytes remain unchanged; ZIP manifests carry the selected Take's range.
VideoMediaPlayer remains the shared player; URL identity remount and cleanup stop
stale video/audio. Produce scope captures actor/Project/Scene/Shot before submit.

GenerationPromptBudget.js under server/domain/generation owns final-text counting
and validation using server/config/generation-prompt-budget.json. Existing still/
video compilers remain canonical and no longer truncate at internal recommendations.
Verified provider limits are distinct from internal recommendations/request bounds.
Keyframe legacy prompt projection remains only for prior approval fingerprint
compatibility until an explicitly approved migration; full text drives execution.
Existing Generation single/group reservation and Video reference preparation paths
run the final guard, without new Credit, queue or provider dispatch ownership.

CinematicDialogueTiming.js is a pure Cinematic assessment helper using
server/config/cinematic/dialogue-timing.v1.json. Existing CinematicStoryPlanService
uses story-plan.v9.json / scene-direction.v8.json recipes and shared bounded repair.
Additive dialogueReview stays inside existing proposal/Plan contracts; current
version opts into freshly computed advisory readiness, never a minimum Take lock.
No separate AI orchestrator, speech service, persistence file or Credit workflow.

GET /api/cinematic/projects/:projectId/prompt-preflight is a private owner-scoped
read through CinematicApplicationService, bounded to 128 Shots with partial status.
PromptPreflightSummary uses actor/Project/version Query keys (20s stale, 60s GC,
no polling); shared PromptBudgetStatus is passive presentation only. Early results
are provisional until actual provider and ordered references are known. No new
runtime path, AI invocation, durable prompt cache, file move or pricing activation.
Focused runner: scripts/test-cinematic-video.js take-duration/prompt-budget/
preview-selection; intercepted browser: scripts/verify-cinematic-pilot.mjs.

### Bounded Video Recovery And Activity (2026-09-13)

Job Center 005-006 extends Generation's existing Video task/application owners.
server/config/videoRecoveryPolicy.js owns operational stage budgets;
server/domain/generation/VideoTaskRecovery.js owns the shared pure eligibility
and read-only activity projection. Recovery metadata remains additive in the
existing videoProviderTasks file; no new runtime path, replay or Credit transition.
VideoProviderTaskRepository exposes bounded actor activity with counts before
pagination. QueueManager counts active Image work by distinct Job/Group before
display limits. Existing Job Center hook/indicator remains the sole header owner.
scripts/test-video-recovery.mjs owns recovery/activity/ui and explicit all checks.
This JSON runtime coalesces in-process provider/copy work; distributed execution
remains a database/worker migration concern, not a new lock service here.

The 2026-09-22 recovery follow-up adds one Generation-owned, server-lifetime
monitor around the same `resumeRecoverable` facade. It performs bounded sweeps
independently of browser sessions and introduces no second Queue or Task store.
Assets exposes cached `ffprobe`/`ffmpeg` readiness through the existing Video
media persistence owner; Video quote/submission preflight fails before Credits or
provider dispatch when required local tools are unavailable. Existing persisted
cutoffs and settlement ownership remain unchanged.

### Scene Environment And White Previs (2026-09-13)

Cinematic enhancement-core-engine/042-045 owns White Previs settings, derived
video lead-in and per-Scene environment images. Existing CinematicApplicationService
and image batch routes own the commands; GenerationExperience owns paid UI actions.
New pure helper server/domain/cinematic/CinematicSceneEnvironment.js owns prompt
projection and bounded bindings; web/src/features/cinematic/components/SceneEnvironmentControl.tsx
owns the shared Scene generation dialog. Assets validates immutable
Scene image bindings, Reference Processing owns environment_reference and ordered
count parity, and Queue uses its existing reference resolution. No new runtime
paths or independent generation, pricing, polling or storage workflow.

The Scene gallery follow-up extends the same facade with owner-scoped,
cursor-paged environment-result reads (12 default, 24 maximum) and explicit
reuse from this Project's registered environment attempts. Assets exposes
getGenerationPreview through existing GenerationResult authority; it does not
create records on reads. Scene.environmentReferenceEnabled defaults to true;
OFF retains the immutable selection and suppresses only future still binding.
Environment-only commands change Project.version, not authored Scene.version.
SceneEnvironmentControl also appears in the Shot image reference area. Its
actor-scoped Query list uses existing 10s stale/normal invalidation, no polling,
at most five retained pages; shared Generation completion refreshes the list.
Validation adds environment-ui and scene-gallery groups to existing runners.

### Manual Cinematic Storyboard Rows (2026-09-13)

Owner: Cinematic enhancement-core-engine/038-041. CinematicApplicationService
owns versioned manual-row and future still-option commands; the internal pure
CinematicManualStoryboard.js owns their bounded field/interval normalization.
Existing Project JSON stores additive Shot manualStoryboard, manualStillAuthority, videoActionTimeline
and storyboardFaceless. No separate persistence, generation, Credit or queue path.
React SimpleStoryboardWorkspace/row components reuse opt-in embedded presentations
of StoryboardShotDialog and CinematicProduceRuntime. Existing Advanced callers
remain default. Validation owner: scripts/test-cinematic-manual-storyboard.mjs;
responsive intercepted browser checks: scripts/verify-cinematic-manual-storyboard.mjs.
Faceless defaults OFF for new stills; this supersedes the mandatory faceless
default in the historical 037 addendum below without relabeling existing outputs.

### Series, Seasons And Chapter Workspaces (2026-09-12)

Owner: Cinematic enhancement-core-engine/026-028 supersedes 022 runtime deferral.
CinematicApplicationService remains the public facade; internal
CinematicSeriesService owns structure rules. CinematicProjectRepository atomically
mutates owner-scoped Series and Chapter Projects in the existing cinematicProjects
envelope. cinematicProjectRecord owns the shared new-Project factory. Additive
seriesMembership/chapterOrigin fields preserve existing routes and production IDs.
No new runtime file, database migration, provider path, Credit or media owner.
React SeriesWorkspaceControls/SeriesManagerDialog and cinematicSeries schemas/API
live in the Cinematic feature; actor/project Query ownership refetches on changes
and has no polling. Bounded workspace read: 24 Seasons and 120 Chapter summaries.
Validation owners: scripts/test-cinematic-series.mjs and verify-cinematic-series.mjs.
Shared live Series Bible/AI season planning and season movie assembly remain future.

Rewamp/011 extends this owner with `CinematicChapterAuthoring.js`, an internal pure
helper for bounded Chapter revisions and persisted Chapter proposals. The existing
Series repository transaction remains the only writer for atomic proposal Apply and
shared Character linkage. Project Characters are canonical on the Story Project;
Chapter records retain stable `chapterCharacterIds`, while application reads project
the selected canonical assignments for compatibility with current production views.
No new runtime file, provider dispatcher, media store or Credit owner is introduced.

### Cinematic Pilot Authoring, Takes And Clip ZIP (2026-09-12)

Owner: Cinematic produce-video-pipeline/014-021, plan 009. Generation's existing
VideoCapabilityRegistry exposes firstFrameEnabled from SEEDANCE_FIRST_FRAME_ENABLED
(default false). Quotes/submissions reject disabled Seedance frames before billing.
Cinematic context/reference/packet/timeline owners add text_only for no-Cast Shots.
Existing Project storage retains stills, modes and approvedVideoAttemptId; no new
runtime directory, backfill, Credit owner or provider dispatch path is introduced.

Scene.cinematicOpening and Shot.audioDirectionVersion=1 are additive fields in
the existing Cinematic Project/plan contracts. Opening guidance lives in
server/config/cinematic/story-authoring.v1.json. Versioned audio rendering keeps
unmodified legacy packets stable. React authoring owns DialogueSoundEditor and
DialogueSoundSummary; Produce owns VideoTakeList and ClipBundleDownload. Shared
StoryboardSequenceBoard owns whole-card hit areas and source-mode icon previews.

CinematicApplicationService prepares selected-clip manifests and delegates file
validation/ZIP streaming to server/domain/assets/VideoClipBundleService.js.
The existing cinematicRoutes register GET/POST projects/:projectId/clip-bundle.
Archives contain at most 128 clips / 128 MiB media plus ZIP overhead. Server
streams without retained archives; browser uses a bounded authenticated Blob.
Manifest Query keys include actor/project/version, refetch on open, GC after 60s;
no new polling or transport cache. Existing Assets storage stays authoritative.
Validation: scripts/test-cinematic-video.js and scripts/verify-cinematic-pilot.mjs.
Series/Season/Chapter remains design-only under enhancement-core-engine/022.

### Look Sheet URL Fallback And Named Start Images (2026-09-12)

Owner: Cinematic playground-video-reference-poc/016-018. Generation's
TrustedGeneratedSourceService resolves expired original URLs to identical local
Look Sheet bytes via VideoReferenceAssetContent, shared by Cinematic and Playground.
No persistent Base64, transport cache, new provider pipeline or runtime data path.
VideoReferencePlan owns the additive image_reference purpose and neutral name
mapping. Playground's VideoImageReferenceSources reuses its existing pickers;
PlaygroundVideoWorkspace actor draft v6 migrates legacy single images to named
arrays. Validation extends scripts/test-playground-video-references.mjs.

### Optional Cinematic First Frame (2026-09-12)

Produce-video-pipeline/013 and plan 003i extend CinematicApplicationService's
existing context/quote/attempt/approval contract with looks_only. The
updateShotVideoReferences use case and thin Shot video-references PATCH store
videoReferenceMode/lastFirstFrameMode in existing Project JSON. No migration,
new runtime directory, provider pipeline or Credit owner is introduced.
Reference planning stays in CinematicVideoReferencePlanService; prompt policy is
video-packet-policy.v2.json. Generation derives real per-sheet trusted authority
and resolves each original URL privately. Timeline/lineage ignore unused frame
dependencies without fabricating image approval.

React Cinematic state/useShotVideoReferences.ts owns the shared server mutation
for Storyboard and Produce, with existing actor identity and Project refresh.
ProduceVideoReferences is controlled presentation. Preview mapping extends the
existing storyboardGenerationAdapter; it is not a trust validator. No browser
media persistence, new cache or polling loop. scripts/test-cinematic-video.js
is the aggregate gate; existing reference-layout runner owns scoped visual QA.

### Direct Generated Cast And Provisional Image 2.5 Pricing

2026-09-09: Cinematic workflow-redesign/008-011 supersedes the generated Wardrobe
entry below. CinematicApplicationService.upsertCastAssignment owns the source
union; internal CinematicGeneratedCastService delegates source authority to
Generation/TrustedGeneratedSourceService and original Asset import to Assets.
An intrinsic project Look supports scene/shot selection without a Character
Profile or CharacterLook. Existing project JSON gains sourceType/generatedSheet;
no new runtime file or destructive backfill. The old import HTTP route is retired;
historical Character Looks remain resolvable.

GeneratedLookSourceField moves from Profiles/components to
web/src/components/generation/GeneratedLookSourceField.tsx; Cast's
GeneratedCastDialog consumes it with the existing Generation source API.
No new polling, persistent browser media or signed-URL exposure. The existing
bounded source page/query ownership remains unchanged.

Image provider/008 extends measured baselines with configurable provisional
pixel/quality/reference assumptions. server/config/openAIImage25.js owns output
dimensions shared by provider dispatch and Credits; no duplicated size mapping.
Immutable quote, actual usage cost and old reserved charge remain separate.

### Image 2.5 Measured Pricing

2026-09-09: Provider image/007 supersedes the test-tariff statements below.
Credits/OpenAIImage25Pricing is an internal pure calculator for measured quote
baselines and modality-specific usage costs. CreditPricingPolicyService pins
rates/evidence; CreditReservationService validates retired test quotes at all
reservation entry points and adds usage cost metadata at capture without
changing the confirmed charge. Queue passes usage through CreditApplicationService.
CreditAccountRepository.getReservationForOwner is a read-only, actor-scoped
snapshot lookup; existing capture ledger metadata holds the cost evidence.
No new persistence path, migration, prompt storage, cache or polling. Finance
inventory exposes token rates; monthly cash/cost reconciliation remains separate.

### Shared Processing And Comparison Black Export

2026-09-09: CLSFE 025-029 owns shared UI ProcessingSpinner, reused by the
Generation loading wrapper and current spinner consumers. Comparison export
stays in Assets/MediaExportService, with internal comparisonExportLayout and
comparisonExportRenderer modules; imageExportRenderer retains Look Sheet behavior.
Assets/exportText serializes native font registration/text rendering for both
exports. Its process-lifetime registry contains at most 16 trusted font paths,
no user text/media; font deployment changes require process restart. No polling.
ComparisonExportDialog owns transient encoded preview/download state, never AI
dispatch or private persistent media. New focused tests and scripts own validation.
No new repository, runtime data path, original-media modification or polling.

### Image 2.5 Testing And Generated Cast Sheets

2026-09-09: Provider image/006 supersedes the prior development-only release
block in image/005. Existing ProviderRegistry internal_testing flags open the
two Image 2.5 models; Credits owns a versioned 1-Credit/output test tariff and
production denial at quote/reservation. No actual cost is fabricated.

Character Look workflow-redesign/006-007 owns generated-sheet import through
CharacterLookService.importGeneratedSheet and its thin character-profile route.
Generation's TrustedGeneratedSourceService owns describeOwnedImage and private
resolveOwnedImage; Assets' CinematicWardrobeAuthorityService imports the original
through AssetRepository's opt-in source deduplication. Looks retain generated_import
provenance, manual identity confirmation, and whole-sheet references with no crops.
CinematicVideoReferencePlanService/VideoGenerationApplicationService preserve
trustedGenerationId and revalidate it before private original-URL dispatch.

Client API ownership moves to `web/src/features/generation/api/trustedVideoSources.ts`.
The old Playground module is a temporary re-export for existing callers/tests;
remove it after those imports are migrated, with TrustedVideoSources regressions
passing. Profiles' `GeneratedLookSourceField.tsx` owns the inline paginated source
field in CharacterLookDialog, reusing existing actor-scoped Query keys and media.
Cast > Wardrobe exposes a third direct source command opening generated mode;
Upload/AI and existing approval/binding recovery retain their entry points.
No new polling/cache, repository, runtime data path, media rewrite or backfill.
New validation owners: `test/generatedCastSheet.test.js`,
`scripts/test-generated-cast-sheets.mjs` and `scripts/verify-generated-cast-sheets.mjs`.
Existing Image 2.5 and Look Sheet verification runners also cover test exposure.

### OpenAI Image 2.5 And Editorial Look Sheets

2026-09-09: Provider image/005 owns Sunburst/Flare additions to existing
OpenAIProvider and provider catalog. Credits policy stores token-rate evidence;
production customer-paid routing remains unavailable pending consumption/retail approval.
No guessed per-image rates or new provider pipeline.

CLSFE 022-024 activate `server/config/prompt-recipes/character-looks/document-sheet.v2.json`
through existing LookSheetDefinitionService. New snapshots pin preset/layout/text
policy; both preset versions remain readable. Assets' existing renderer preserves
v1 headings and avoids duplicate v2 text. No runtime storage path, original-media
mutation or trusted reference policy change. `scripts/test-openai-image25.mjs`
owns provider checks; existing Look Sheet runner gains editorial groups.

### Look Sheet Momelo Enhancement

2026-09-09 dynamic-render addendum: CLSFE 017-021 own document-only adult
validation, catalog ratio transitions and media-first form presentation.
`web/src/features/generation/hooks/useLookSheetRender.ts` coordinates the existing
Generation API contracts; Profiles' Enhancement panel is now presentation-only.
It reuses durable enhancement operations and canonical image requests, with actor
draft operation/image-request IDs for recovery. No new server storage or wallet.
Studio paid enhancement exposure remains unchanged pending explicit approval.

Execution addendum 2026-09-08: implementation authorized. Generation owns
`LookSheetEnhancementService.js` and private `PromptEnhancementRepository.js`;
the latter uses configured `DATA_FILES.promptEnhancements` under
`server/data/generation/promptEnhancements.json`, never public assets. Records
are bounded (5,000; fail closed at capacity); prompt artifacts expire after 30
days, and expired private text is purged on mutation while settlement evidence
is retained. Single API writer is required, matching current JSON wallet scope.
Credits owns `TextEnhancementPricing.js` and text quote/reservation facade methods.
Provider request preparation stays behind PromptRefinementService/OpenAITextProvider.
The Profiles editor owns enhancement selection; GenerationExperience exposes a
builder render contract, not another generation pipeline. Tests use temp storage.

- [CLSFE-ME 011-016](../016-cinematic-studio/character-look-sheet-generation/form-and-export/011-momelo-enhancement-master.md)
  own prominent Character Prompt, Natural Realism and separately quoted AI
  rewriting. Runtime implementation and isolated regression checks are delivered;
  paid provider UAT and production multi-writer readiness remain open.
- GenerationApplicationService remains the public use-case owner; existing
  PromptRefinementService/provider handles AI, Character Profiles owns normalized
  identity/definition, and Credits alone owns text quote/reserve/settlement/recovery.
- Private Generation records use `server/repositories/generation/PromptEnhancementRepository.js`
  and `DATA_FILES.promptEnhancements` as described above. No public route serves this store.
- Shared form and Profiles adapter stay in their current locations. Existing
  Look Sheet runner includes explicit enhancement groups. No second compiler,
  wallet, global Playground realism switch or automatic paid Studio operation.

### Planned Character Look Sheet Forms And Media Exports

- [CLSFE requirements and plan](../016-cinematic-studio/character-look-sheet-generation/form-and-export/000-master.md)
  own the proposed Playground Image submode and Studio format. Documentation
  only; generation strategy still needs confirmation and no runtime is changed.
- Character Profiles owns definition/identity rules; existing Generation owns
  prompt/quote/Queue/History and Credits owns settlement. Standalone authoring
  is not an auto-created approved Character or Community Template.
- Planned shared controlled form belongs in `web/src/components/profiles/`.
  Feature adapters stay under Playground and Studio; typed definitions under
  Profiles and existing Generation API schemas. No separate client pipeline.
- Planned Download composition belongs to `server/domain/assets/` through a
  MediaExportService facade, a thin route under `server/app/routes/`, config in
  `server/config/` and default PNG artwork under `client/assets/brand/`.
  Generation/Comparison source authorization remains behind owning facades.
- Reuse existing Sharp infrastructure for bounded CPU exports. No independent
  GPU service, new data repository, original-media rewrite or Seedance policy
  change is part of the initial scope. Favicon reuses the existing web brand mark.
- Proposed `scripts/test-look-sheet-exports.mjs` will own focused groups and
  explicit aggregate checks; it is not created by the documentation delivery.

### Named Video Look Sheets

- Cinematic Playground reference POC requirement 014 owns named Look lists.
- Playground VideoLookSheetSources composes existing ordinary/trusted pickers;
  PlaygroundVideoWorkspace owns actor-draft v5 arrays and videoReferenceSelection
  owns their ordered request projection.
- Generation VideoReferencePlan owns validated names, fingerprints and prompt
  mapping; VideoGenerationApplicationService enforces model capacity before source
  loading, then existing source services retain owner/trusted transport authority.
- Optional characterName persists in existing sanitized task references. No new
  repository/data path or capability gates. Existing focused video-reference runner
  includes named-looks and explicit layout-named/layout-named-trusted checks.

### BytePlus Pricing Reconciliation

- Provider requirements image/004 and video/004 own pixel cost tiers and dated
  token-rate discounts. Credits remains the sole estimator/reservation owner.
- Credits/BytePlusImagePricing.js reuses the existing exported provider output
  size resolver; no duplicate size table, provider dispatch or new runtime store.
- Existing quote breakdowns retain rate evidence. Finance inventory reads the
  canonical configs; public VideoCapabilityRegistry DTOs exclude raw rate data.
- scripts/test-byteplus-pricing.mjs provides isolated focused and aggregate gates.

### Route Scroll Navigation

- React migration requirement 020 owns document scroll navigation. AppShell mounts
  components/layout/RouteScrollManager; lib/navigation/returnNavigation and
  ContextBackLink keep return entry identity and actor-safe URLs.
- Bounded in-memory entry positions and temporary DOM observers belong to this
  single navigation owner, not feature pages. No runtime data or API changes.
- scripts/test-route-scroll.mjs owns focused unit/browser and explicit all gates.

### Character Profile Maintenance

- Community Page Enhancement 038-041 and implementation Plan 036 own original
  sheet fallback, confirmed owner deletion and explicit My images cover selection.
- Existing CharacterProfileService/SharingService and ProfileRepository remain
  canonical. Display-only sheet endpoints do not replace generation references.
  The existing profiles JSON gains deletion time/actor/previous-state tombstone
  fields; Audit receives sanitized events. No new runtime store or migration.
- Profile reads exclude deleted records by default. The existing usage completion
  handler may include tombstones only to retain historical accepted-work stats.
  Look mutations/media reauthorize through existing CharacterUsageService.
- DeleteCharacterDialog is feature-owned under web/src/features/profiles/components;
  CharacterFeaturedImagePicker stays shared and receives state/callbacks. The
  focused runner is scripts/test-character-profile-maintenance.mjs. Existing
  publication-profile layout verification covers the new owner states.

### Admin Finance (Local Read Workspace And Planning Drafts)

- `requirements/019-implementation-commercial-feature-plan/admin-finance/000-master.md`
  owns the Finance reporting/expense requirement package and small delivery gates.
- `server/domain/finance/FinanceApplicationService.js` owns the Admin Finance
  facade, with focused FinanceInventoryService/FinanceReportService projections.
  The HTTP adapter is `server/app/routes/adminFinanceRoutes.js`.
- Credits supplies a read-only sanitized `getFinanceLedger()` contract through
  CreditApplicationService and CreditAccountRepository. It does not call the
  existing migration-on-read path. No Quote/settlement contract changed.
- Typed planning scopes finance_provider_cost and finance_supplier_agreement
  use the existing AdminConfigurationService/repository and Audit. No Finance
  repository or new data path exists yet. Drafts remain in the existing
  `server/data/admin-configuration/revisions.json` path resolved by paths.js.
- Local Finance is admin-only and hard-denied in production until trusted
  identity/transactional permissions exist. Publication/schedules remain gated.
- FIN-006/007 extend that same owner with supplier billing accounts/funding
  evidence and monthly/yearly reports. Shared Admin Configuration revisions own
  agreement scheduling; funding records do not execute provider payments or
  duplicate customer Credit/payment authority.
- Admin Configuration retains version/draft/publication/schedule ownership under
  Backend 018-010. Credits remains the quote, conversion and settlement authority;
  Generation/AI workflow owners supply durable sanitized usage/attempt evidence.
- Finance UI lives under `web/src/features/admin/` (AdminFinanceRoute,
  FinanceReports/FinanceRates/FinanceDrafts, financeApi/financeSchemas). Route
  registry owns `/admin/finance`; styling is scoped in admin-finance.css and
  translations extend the existing admin namespace. Tests are under test/ and
  the Admin feature; scripts/test-admin-finance.mjs is the focused runner.
- Remaining actual cost/funding repositories and durable publication contracts
  are explicitly planned in Finance FIN-009, not certified by read-view tests.
- FIN-010 Excel exports live beside the Admin Finance components:
  FinanceReportExport and financeReportExcel. They consume the existing authorized
  summary snapshot, lazy-load ExcelJS and download locally; no new API or runtime
  storage owner. Export tests and export-layout are focused script groups.

### Deferred Requirement Coordination

- `requirements/098-pending-features/000-master.md` owns categorized deferred
  item status, reopening conditions and user acceptance records. Domain folders
  remain authoritative for implementation contracts; 098 adds no runtime owner.
- Database/Auth foundation discussion remains owned by commercial plan019,
  especially Phase2-03/04/20, not by the optional presentation backlog.

### Generated Image Publication Guard

- Page-Enhancement requirements 019-022 own derived-image private sharing and
  one image/Template post per owner+Generation result. CommunityShareService is
  the draft/status/publish owner; CommunityPostRepository checks uniqueness in
  its existing atomic create. No new persistence path.
- Shared ShareGeneratedDialog consumes owner-only status via the Community API;
  query identity is actor+Generation ID, with no provider or Credit dependency.
- New posts retain a server-set templateDerived boolean for private-prompt edit
  enforcement even if history later becomes unavailable. Existing posts unchanged.

### Template Input Policy

- Page-Enhancement requirements 016-018 own constrained Create/Edit controls.
- Templates owns `templateInputPolicy.js`, owner settings and immutable schema
  versions via TemplateCoreService. Community owns publication/post linkage.
- Template Pose Proxy owns verified source-version preparation reuse.
- Shared policy fields: `web/src/components/templates/`; typed owner API belongs
  to `web/src/features/templates/`. No new storage capability or provider path.

### Template Scene Workspace

- Requirement: Page-Enhancement-Requirements/015-template-scene-workspace.md.
- Scene Builder owns TemplateScenePanel and Scene route composition; Profiles
  owns CharacterLibraryPicker, authorized handoff and recent-ID selection state.
- Controlled picker lives in web/src/components/profiles; existing Character
  repository lists own optional name search. No new Generation/provider path.

### Public Template Detail And Creations

- Requirement: `requirements/005-implementation-community-plan/Page-Enhancement-Requirements/014-template-detail-and-creations.md`
- Read facade: `CommunityShareService.getTemplateDetail`, internally delegated
  to `server/domain/community/CommunityTemplateDetailService.js`.
- HTTP: `communityShareRoutes.js`; frontend route and preview are owned by
  `web/src/features/community/`. Direct URL: `/explore/templates/:postId`.
- Uses existing public-post and Generation history reads; no Generation,
  Template execution, reference, Credit or publication mutation path is added.

### Unified Generation Job Center

- Requirement: `requirements/017-unified-generation-job-center/000-master.md`
- Domain projection: `server/domain/generation/GenerationJobCenterService.js`
- HTTP route: `server/app/routes/generationJobCenterRoutes.js`
- React tracker: `web/src/features/generation/job-center/`
- This is a read/navigation projection only. Image Queue, Generation Groups,
  Video Provider Tasks, History, Comparisons, and Credits retain lifecycle
  ownership.

---

## 1. Refactoring Goals
*   **Modularize `client/app.js`**: Split the giant monolithic file into smaller, focused modules based on functional concerns under `client/core/`.
*   **Reorganize `server/`**: Separate runtime data, domain logic, repositories, route registration, middleware, and provider integrations.
*   **Maintain Clean Global State**: Maintain `window.ModelPromptForgeState` as a unified state source of truth.
*   **Canonical React Runtime**: React + TypeScript + Vite under `web/` owns all
    customer browser routes. Legacy browser modules are retained only as
    decommission evidence until the final validation/observation gate.
*   **Improve Code Maintainability**: Allow developers to locate bugs and implement enhancements in focused service files without causing merge conflicts.

---

## 2. Refactoring Checklist

*   **[Step 1: Modularize Client-Side Monolith](file:///d:/development/ModelPromptForge/requirements/099-technical-dept/001-client-refactor-modularization.md)**
    *   Separate core state, constants, and mappings.
    *   Modularize reference managers and the prompt compiler.
    *   Decompose form renderer, persistence, and service layers (history, collection, generation, lightbox).
    *   Reduce `client/app.js` to an entry point bootstrap script.
    *   Update script imports in `client/index.html` in correct dependency order.

*   **[Step 2: Reorganize Server Folder, Runtime Data, and Domain Modules](file:///d:/development/ModelPromptForge/requirements/099-technical-dept/002-server-folder-reorganization.md)**
    *   Move runtime JSON files under `server/data/`.
    *   Add a central server path resolver.
    *   Standardize JSON read/write through a shared repository file store.
    *   Group domain services by business capability.
    *   Extract repositories and route modules in safe phases.
    *   Final cleanup removes root-level compatibility re-export files and old data path fallbacks.
    *   Sub-phases:
        *   [002-001 Data Relocation And Path Resolver](file:///d:/development/ModelPromptForge/requirements/099-technical-dept/002-001-server-data-relocation-and-path-resolver.md)
        *   [002-002 Shared JSON Store And Repository Write Contract](file:///d:/development/ModelPromptForge/requirements/099-technical-dept/002-002-shared-json-store-and-repository-write-contract.md)
        *   [002-003 Domain And Repository Folder Extraction](file:///d:/development/ModelPromptForge/requirements/099-technical-dept/002-003-domain-and-repository-folder-extraction.md)
        *   [002-004 Route Extraction And Server Bootstrap Cleanup](file:///d:/development/ModelPromptForge/requirements/099-technical-dept/002-004-route-extraction-and-server-bootstrap-cleanup.md)
        *   [002-005 Cleanup Documentation And Final Validation](file:///d:/development/ModelPromptForge/requirements/099-technical-dept/002-005-cleanup-documentation-and-final-validation.md)

*   **[Step 3: Template Reference Control Visibility](file:///d:/development/ModelPromptForge/requirements/099-technical-dept/003-template-reference-controls-visibility.md)**
    *   Hide standard reference controls when Scene Template replacements own the workflow.
    *   Prevent stale normal-mode Face/Style/Pose flags from entering template generation payloads.

## 3. Current Server Architecture After Step 2

```text
server/
  app/                 Express app composition and route registration
  config/              Path and provider configuration
  data/                Local JSON runtime state only
  domain/              Business behavior grouped by capability
  middleware/          Express middleware
  providers/           AI provider adapters and provider registry
  repositories/        Storage adapters and shared JSON file store
  server.js            Bootstrap, env loading, listen, startup warmers
```

Rules after cleanup:

*   Runtime JSON belongs under `server/data/`.
*   Root-level compatibility re-export files should not be reintroduced.
*   Route modules receive dependencies from `server/app/createApp.js`.
*   Domain modules should use repository contracts for JSON state.
*   New JSON writes should use `server/repositories/json/jsonFileStore.js`.

## 4. Project-Wide File Placement Reference

This section is the source of truth referenced by the repository-level `AGENTS.md`. Every new or moved file must have a clear owner in this map.

### 4.1 Server

| File responsibility | Canonical location |
|---|---|
| Process bootstrap, environment loading, HTTP listen | `server/server.js` |
| Express composition and dependency wiring | `server/app/createApp.js` |
| Capability-oriented HTTP endpoints | `server/app/routes/` |
| Shared route error translation | `server/app/` |
| Business rules and orchestration | `server/domain/<capability>/` |
| Credit workflow facade and internal Credit policy | `server/domain/credits/CreditApplicationService.js`, `server/domain/credits/`; `reservePlan` validates every locked Comparison allocation before existing atomic reservation. FE24 Image recovery exposes a narrow read-only owner/request mapping through this facade and `CreditAccountRepository`, without migration or ledger mutation. Local mock grants retain [AUTH-017](../019-implementation-commercial-feature-plan/authentication/017-local-admin-live-comparison.md) |
| Generation submission facade and Queue lifecycle | `server/domain/generation/GenerationApplicationService.js`, `server/domain/generation/QueueManager.js`; existing reserve/enqueue/capture/refund ownership retained. `server/app/routes/generationRoutes.js` exposes FE24 read-only `GET /api/generation/requests/:requestId` through Generation/Groups/Credits, returning found/unknown/reconciliation_required without replay. [FE24 evidence](../024-frontend-rebuild/005-implementation-checkpoint.md); [AUTH-017](../019-implementation-commercial-feature-plan/authentication/017-local-admin-live-comparison.md) |
| Voice Studio documents, character voice presets and Take selection | `server/domain/voice-studio/VoiceStudioApplicationService.js`, `server/repositories/voice-studio/`, `server/app/routes/voiceStudioRoutes.js` and logical `server/data/voice-studio/{documents,characters,takes,customVoices}.json`; [023 requirement](../023-voice-studio/000-master.md). Versioned actor-scoped metadata uses atomic JSON. Internal `CustomVoiceService.js` owns saved design candidates and versioned character bindings. Speech and design enter GenerationApplicationService, shared QueueManager and durable `server/data/generation/speechOperations.json`; remote voice identities/credential bindings remain private in Generation. Samples use Assets; billable work uses Credits. Source and independent sensitive review passed; live Google/invoice/Thai listening remain unverified. See [data contract](../023-voice-studio/004-data-and-lifecycle.md) |
| Voice Studio model/voice catalog, speech adapter, audio files and capped pricing | `server/config/voice-studio/{models,voices,policy}.v1.json` is validated by Generation's SpeechCatalog and existing availability policy; includes design capabilities, candidate/project limits and event toolbar metadata. `server/providers/GeminiSpeechProvider.js` owns Google speech and Voices REST. `server/providers/SeedSpeechProvider.js` owns BytePlus Seed Speech using the server environment key. It supports catalog speaker IDs, description-only auditions and actor-owned reference audio. CustomVoiceService owns candidate expiry, explicit save and deletion; SpeechGenerationService owns quote admission, reference recovery and settlement. Voice Studio exposes actor-scoped `getDubTake` and `getSavedTake` for project and library consumers. `server/domain/assets/AudioAssetService.js` validates and registers audition and reference WAVs under `OUTPUTS_DIR/voice-studio/`; AssetDeliveryService serves private audio GET/HEAD/Range. CreditApplicationService/SpeechPricing reserve a frozen maximum and capture reported tokens or Seed original-duration seconds through existing Credit repository; rate versions and documented Voice Design model-rate inference live in credit-pricing-policy.json. [Configuration contract](../023-voice-studio/003-model-configuration.md). No new wallet/media store |
| Generation Group persistence and child status aggregation | `server/repositories/generation/GenerationGroupRepository.js`, `server/data/generation/groups.json` |
| Guarded video capability catalog, durable provider-task lifecycle and actor task reads | `server/domain/generation/VideoCapabilityRegistry.js`, `server/domain/generation/VideoProviderTaskService.js`, `server/repositories/generation/VideoProviderTaskRepository.js`, `server/app/routes/videoGenerationRoutes.js`. FE24 read-only request lookup enters through `VideoGenerationApplicationService.js`; existing actor/idempotency mapping, no replay/poll/billing mutation |
| Comparison policy, submission and actor-owned request recovery | `server/domain/comparisons/ComparisonOrchestrator.js`, `ComparisonValidator.js`, `server/repositories/comparisons/ComparisonRepository.js`, `server/app/routes/comparisonRoutes.js`; GET policy projects owner slot limits, GET request lookup reads existing run idempotency mapping by actor. Canonical quote/create/winner and Credit boundaries unchanged |
| Persistence interfaces and adapters | `server/repositories/<capability>/` |
| Character Profile lifecycle, casting, sharing, usage and reusable private Character Look versions | `server/domain/character-profiles/`, `server/repositories/character-profiles/`, `server/data/character-profiles/`; Look state is owned by `CharacterLookService.js`, `CharacterLookRepository.js` and `looks.json`, while Cinematic stores only pinned authorized bindings |
| Fashion Blueprint planning, quotes, runs and assets | `server/domain/fashion-blueprint/`, `server/repositories/fashion-blueprint/`, `server/data/fashion-blueprint/` |
| Cinematic Project, Story Plan, Scene, Shot, continuity, Storyboard keyframe contract, Produce video packet and Finish timeline orchestration | `server/domain/cinematic/`, including `StoryboardKeyframeContractCompiler.js`, `CinematicVideoPacketCompiler.js` and `CinematicTimelineCompiler.js`; configuration lives under `server/config/cinematic/`, persistence under `server/repositories/cinematic/` and `server/data/cinematic/`; provider tasks remain in Generation and financial state remains in Credits |
| Canonical Template definitions, immutable versions, use sessions and usage events | `server/domain/templates/`, `server/repositories/templates/`, `server/data/templates/` |
| Private Template Pose Proxy preparation, cache lifecycle and readiness | `server/domain/template-pose-proxy/`, `server/repositories/template-pose-proxy/`, `server/data/template-pose-proxy/` |
| Shared uploaded generation reference validation and storage | `server/domain/assets/`, `server/repositories/assets/`, `server/data/assets/` |
| Source-authorized private output delivery | `server/domain/assets/AssetDeliveryService.js` and `server/app/routes/assetRoutes.js` own exact owner-authorized `/outputs/` GET/HEAD/Range/conditional delivery with pinned descriptors and per-chunk session checks. Assets queries its raw repository and Generation's `GenerationExportSourceService.js` facade; static raw output delivery is retired. Stable History/Job/JobCenter reads remain in Generation. No output data moved; [AUTH-013](../019-implementation-commercial-feature-plan/authentication/013-private-surface-cutover-inventory.md) |
| Durable cinematic video Asset copy, poster derivative and safe Community video publication | `server/domain/assets/CinematicVideoAssetService.js`, `server/domain/assets/VideoPosterService.js`, `server/domain/community/CommunityVideoShareService.js`; Community post state remains in `server/repositories/community/` |
| Cross-surface reference authority, preprocessing plans and processor orchestration | `server/domain/reference-processing/`, configured by `server/config/reference-processing-policy.json` |
| Canonical Attribute definitions, revisions, compatibility and published releases | `server/domain/attribute-catalog/`, `server/repositories/attribute-catalog/`, `server/data/attribute-catalog/` |
| Cinematic Project, Cast, Story, Scene, Shot, continuity and timeline orchestration | `server/domain/cinematic/`, `server/repositories/cinematic/`, `server/data/cinematic/`, `server/app/routes/cinematicRoutes.js` |
| Cross-workflow correlation context and sanitized Admin trace composition | `server/middleware/`, `server/domain/observability/`, `server/domain/admin/AdminInvestigationService.js`; a durable observability event repository remains a production migration item |
| Versioned Admin runtime-configuration drafts and immediate Provider/Model availability controls | `server/domain/admin-configuration/`, `server/repositories/admin-configuration/`, `server/data/admin-configuration/`; `ProviderControlApplicationService.js` owns master/workflow override commands, while Image, Video and AI Text consumers enforce `ProviderAvailabilityPolicyService.js` before new work is accepted |
| Admin operational read models, reversible staff presentation and guarded User status commands | `server/domain/admin/`, `server/repositories/admin/`, `server/data/admin/`, `server/domain/identity/AdminIdentityService.js`; owner lifecycle evidence remains in Generation, Credits, Community and Cinematic |
| Support Case lifecycle, links, notes and optimistic versioning | `server/domain/support/`, `server/repositories/support/`, `server/data/support/`; production adapter moves to PostgreSQL without changing the service contract |
| Bounded process-local performance timing and slow-request measurement | `server/domain/observability/PerformanceTelemetry.js`, `server/middleware/requestPerformanceMiddleware.js` |
| Shared atomic JSON implementation | `server/repositories/json/` |
| Audit events and transactional Authentication security-event primitives | `server/domain/audit/AuditService.js` and `server/repositories/audit/AuditLogRepository.js` retain legacy record callers. Implemented `PostgresSecurityAuditRepository.js` and `securityAuditMigrations.js` under `server/repositories/audit/` serve public `recordSecurityEvent` using a live shared transaction; [bounded prerequisite AUTH-T03D](../019-implementation-commercial-feature-plan/database-foundation.md#bounded-audit-prerequisite-for-auth-t03c). Isolated-tested, not runtime-wired; no dual-write or financial-event migration |
| Shared PostgreSQL infrastructure and canonical migration registry | `server/config/database.js`, `server/repositories/postgres/`; `database.js` owns pooling, transactions and `assertLivePostgresTransaction` provenance across facades. `migrationRegistry.js` owns shared versioned definitions; `scripts/database/registry.mjs` re-exports it. Explicit tooling `scripts/database/` and `scripts/verify-database-foundation.mjs`, owned by [Phase2-03 foundation](../019-implementation-commercial-feature-plan/database-foundation.md). Domain repositories retain business rules; qualified Identity checks schema status without implicit startup migrations |
| Runtime JSON state and isolated development target | `server/data/<capability>/` is the normal JSON owner. `server/config/paths.js` resolves qualified development roots to `.local-auth-fixture/data/` and `.local-auth-fixture/outputs/` only after manifest/loopback qualification through `server/config/authPolicy.js`; explicit setup owns `.local-auth-fixture/manifest.json` and fixed baseline identity data. No live runtime data moved |
| Request actor/security middleware and private event delivery | `server/middleware/`; `identityAccessMiddleware.js` performs canonical session/Origin/CSRF admission, while `authorizedEventStream.js` serializes bounded frames with fresh Identity reauthorization and disconnect cleanup. Generation and Cinematic retain accepted-work lifecycle ownership; [AUTH-019](../019-implementation-commercial-feature-plan/Phase2-04-authentication-sessions-and-authorization.md) |
| Identity/account preferences, sessions and authentication | `server/domain/identity/`, `server/repositories/identity/`, `server/app/routes/identityRoutes.js`, `server/app/routes/authRoutes.js`, `server/middleware/actorContextMiddleware.js` own Identity. Canonical Context/Session/Enrollment/Primary/Action/Reset/Social/Operation/Delivery/Challenge/EmailEvent services share live PostgreSQL transactions; Session calls Audit's transactional facade. `IdentityApplicationService.js` owns config, credentials, social callbacks, sessions, SQL actor/preferences/status and operation receipts. Google/Facebook adapters and provider-event handling are source-implemented and isolated-qualified; runtime deployment remains pending. `server/config/authPolicy.js` owns development toggle/policy; `server/config/identityProviders.js` owns pinned protocol constants. Implemented `server/config/identityRuntime.js` and `server/domain/identity/createIdentityRuntime.js` compose qualified real credentials through these owners under AUTH-T15D. `server/config/identityAccessPolicy.js` and `server/middleware/identityAccessMiddleware.js` own exact public admission and real-session/CSRF/reauthorization checks; T15B/C mount them before private handlers; customer Login source cutover is accepted with representative actual-app isolation, while live deployment and broader account-security remain pending. `IdentityDevelopmentService.js` owns isolated bypass, and `createAuthenticationUnavailableApp.js` denies missing composition before private imports. Fixture provisioning belongs to `scripts/authentication/setup-development.mjs`. No live data claims or automatic migration; `server/data/identity/mockUsers.json` never contains production credentials. [AUTH-019](../019-implementation-commercial-feature-plan/Phase2-04-authentication-sessions-and-authorization.md) |
| AI provider adapters and registry | `server/providers/`; `GeminiProvider.js` owns the stable Nano Banana2.1 Interactions adapter, stateless requests and final non-thought image/MIME selection. `server/config/providers.json` owns1K/2K/4K, six-reference application scope and existing defaults; [owning requirement](../020-generation-providers/image/009-gemini-nano-banana-21.md) |
| Nano Banana2.1 fixed tariff and provisional provider cost | `server/domain/credits/GeminiNanoBananaPricing.js` is an internal pure validator/calculator behind `CreditPricingPolicyService.js`; `server/config/credit-pricing-policy.json` owns50/70/155 Credits/output plus existing reference fees and separate output-only rate evidence. Reservation/capture/refund and accepted quote ownership remain Credits. No new persistence or runtime path |
| Paths, provider metadata, and server configuration | `server/config/` |
| Isolated prompt and visual research | `lab/<experiment>/` |
| Standalone Character DNA prompt utility | `lab/random-character-design/` owns its vanilla browser UI, versioned DNA dictionary, seeded randomizer, Thai prompt composer, IndexedDB library/history/images and portable backups. Source requirement: `requirements/Utilitites-Requirements/Character_DNA_Requirements_v1_2.md`. Local loopback static launcher only; no production imports, provider/API dispatch or shared account/data ownership |

Server placement rules:

*   `server/` root may contain the bootstrap file and architecture-owned top-level folders only.
*   Do not add root compatibility re-export files for moved modules.
*   A route should coordinate HTTP input/output and delegate business behavior.
*   A domain module should not hard-code runtime JSON paths.
*   Data access should be replaceable without rewriting route or domain contracts.
*   Experimental code under `lab/` must not be imported by production runtime
    modules. Promote reviewed, versioned configuration into its canonical owner
    with schema validation and tests.
*   Large/private Lab datasets, raw provider responses, generated images and
    experiment output remain local and must be excluded from Git.

### 4.2 Frontend

| File responsibility | Canonical location |
|---|---|
| React bootstrap and app providers | `web/src/main.tsx`, `web/src/app/` |
| Separate Image Playground preview | `web-next/src/app/`, `features/playground/`, `components/media/`, `styles/` under [FE24](../024-frontend-rebuild/000-master.md). Vite on 6502 proxies requests to the separately running API on 6500. `src/lib/canonical.ts` bridges existing `web/` public client owners. `scripts/start-web-next.mjs` owns frontend startup. The Windows BAT and root `dev:web-next` ensure the loopback API is ready before starting the frontend. Server-data backup belongs to the explicit Node launcher `--restart-api` maintenance path. `scripts/stop-web-next-port.ps1` checks workspace process ownership before clearing a port. `scripts/start-web-next-api.mjs` starts the canonical API and its local language worker. `web-next/start-dev.bat` forwards to the Windows BAT. |
| Comparison and Video preview presentation | `web-next/src/features/comparisons/` owns image Comparison routes/hooks/state/results per [006](../024-frontend-rebuild/006-comparison-workspace.md); Video remains under `features/playground/` with `components/media/VideoViewer.tsx` per [007](../024-frontend-rebuild/007-video-workspace.md). App navigation is Image → Comparison → Video, using `/image`, `/comparison`, `/video`. Canonical Comparison/Generation/Identity/Credits services and storage stay unchanged; C01/V01 add owner-scoped read-only request recovery; UI uses existing consent, quote/submission and reference plan owners |
| Comparison history presentation configuration | `web-next/src/features/comparisons/config/comparison-ui.json` with validated `comparisonUi.ts` owns page size (default5), lazy-load margin and retained-set bound. `components/ComparisonHistory.tsx` owns preview gallery/independent history modal. Existing `ComparisonExportDialog` and `GenerationResultMetadata` remain canonical in `web/src/components/`; no export/auth/pricing/storage fork. `listComparisons` accepts an optional pageSize while legacy callers retain18 |
| FE24 media inspection | `web-next/src/components/media/ImageViewer.tsx` owns inline/expanded image viewing and optional recent-image navigation/filmstrip; `idleScrollbars.ts` owns transient native scrollbar visibility with disposal. `features/playground/components/ImageResultActions.tsx` shares existing image actions between inline and modal contexts. `features/comparisons/components/DetailCompare.tsx` owns fit-to-screen multi-image layout and synchronized normalized pan/zoom. All reuse private media through `MediaImage.tsx`; no backend, persistence or provider dispatch fork |
| React navigation metadata | `web/src/app/routeRegistry/`; shared `components/layout/SidebarNavigation` renders groups. Character & Scene Studio retains its Face Creator / Character Sheet / Scene Builder routes. [Voice navigation correction](../023-voice-studio/001-ux-and-workflows.md) |
| React routes and feature orchestration | `web/src/features/<feature>/` |
| Character Profile and reusable Character Look owner UI/application boundary | `web/src/features/profiles/`; the shared source-draft dialog belongs in `web/src/features/profiles/components/` and may be invoked by Cinematic without creating Cinematic-owned Look persistence |
| Cinematic Studio routes, stage orchestration, story/Shot/timeline UI and actor draft adapters | `web/src/features/cinematic/`; shared Generation, media, Credit and theme presentation remains under its current shared owner |
| Unified Playground image/video route orchestration and actor-scoped mode drafts | `web/src/features/playground/`; provider dispatch remains in Generation and shared media/result UI remains under existing shared owners |
| Dubbing voice description suggestions | Voice Setup uses the Voice Studio facade at `POST /api/voice-studio/custom-voices/description-suggestion`. SpeechGenerationService applies the operator text access policy and the configured Seed voice design director returns an editable draft.  Seed audition style directives are owned by `server/config/voice-studio/dubbing-genres.json`. Voice Setup submits the genre ID and the server appends its direction when preparing the final provider prompt. |
| Dub & Sub per-cue voice selection | `web-next/src/features/dub-sub/DubVoice.tsx` uses the shared speech client and schemas in `web/src/features/voice-studio/`. `DubbingVoiceSetup.tsx` owns Seed presets and `SpeakerReview.tsx` owns project casting. The project timing-review route uses `server/domain/dub-sub/timedDialogue.js` and existing private scene receipts, with Luna behind SceneTranscriptionService. `sourceRhythm.js` serves actor-owned project cue timing through `POST /:id/cue-rhythm` and the batch preparation path. `server/domain/assets/speechIntervals.js` detects speech in both source media and returned takes. `server/domain/generation/speechWindows.js` carries relative timing into the Seed prompt. The pure placement check in `server/domain/dub-sub/takePlacement.js` is shared by manual selection, batch and export. `server/domain/dub-sub/fitTakeOffset.js` fits existing takes through Voice Studio’s actor-scoped WAV measurement. Batch preparation records the director’s explicit acceptRhythmMismatch choice for that run. The batch advance endpoint accepts a revision-checked retime action independent of generation. Timing policy belongs to `server/config/dub-scene-transcription.json`. `TimingReview.tsx` serves both per-cue and batch editing. [Dubbing workspace requirements](../024-frontend-rebuild/012-dubbing-voices.md) |
| Community typed image/video publication, feed and post presentation | `web/src/features/community/`; durable delivery remains in Assets and generation remains in Generation |
| Admin and Support operational workspace, Provider/Model controls, User detail, Cinematic operations and Attribute authoring | `web/src/features/admin/`; `/admin/providers` is the unified read/mutation surface, shared presentation stays in `web/src/features/admin/components/`, API/schema boundaries stay in the feature, owner commands remain server-side capability contracts |
| Template serialization and client contracts | `web/src/features/templates/` |
| Reusable Template presentation and replacement controls | `web/src/components/templates/` |
| Reusable React UI and workflow components | `web/src/components/` |
| Shared normal-generation result grid and group polling | `web/src/components/generation/GenerationResultGrid.tsx`, `web/src/features/generation/hooks/useGenerationGroup.ts` |
| Shared API, identity, i18n and telemetry adapters | `web/src/lib/`. Identity's `auth/actorStore.ts` owns the FE24-U1 single-flight revalidation barrier; `api/apiClient.ts` waits before private dispatch and response publication (JSON, media, streams), with epoch/caller cancellation checks. Same-session focus preserves completed presentation; explicit invalidation or changed/failed confirmation retains the hard gate. [Contract](../019-implementation-commercial-feature-plan/authentication/005-screens-and-user-journeys.md) |
| Authentication shared gate, credential forms and social callback | `web/src/features/authentication/` owns shared entry, typed API, transient route-local flow and Login/Registration/ResetPassword/SocialCallback routes with owning tests. Password/OTP signup/login, explicit enrollment offer, replacement-password receipt reconciliation and server-directed social signup/email completion are source-implemented. Entry owns confirmed-session navigation through ActorProvider. Published legal links renew consent on document changes; FacebookDeletionReceiptRoute presents bounded received-only status. Account-security/MFA management and actual deployment remain pending. `web/src/lib/auth/` owns nullable actor, in-memory identity epoch/CSRF and invalidation; shared `apiClient.ts` owns credentialed transport and late response rejection. Actor/mode scope remains in persistence and query keys. Existing routeRegistry, AccountMenu and visual tokens are preserved. [AUTH-005](../019-implementation-commercial-feature-plan/authentication/005-screens-and-user-journeys.md) |
| Actor-aware query keys and shared polling policy | `web/src/lib/api/queryKeys.ts`, `web/src/lib/api/pollingPolicy.ts` |
| Request/correlation propagation and safe support references | `web/src/lib/api/`, `web/src/lib/telemetry/` |
| Semantic theme resolution and actor preference | `web/src/lib/theme/`, `web/src/styles/themes.css` |
| Actor-scoped draft and handoff persistence | `web/src/lib/persistence/` |
| Server-owned feature exposure client | `web/src/lib/permissions/` |
| Design tokens and global responsive styling | `web/src/styles/` |
| Canonical UI visual language and agent guidance | `requirements/Knowledge/ui-design-system-and-visual-language.md` |
| Runtime application assets | `client/assets/<feature>/` |
| Translation manifests, schemas, and locale catalogs | `client/i18n/` owns existing frontend translations. `web-next/src/locales/{th,en}/{workspace,comparison,video}.json` and `web-next/src/app/i18n.ts` own isolated FE24 presentation; existing Credit consent/action keys come from canonical `react-ui.json`. Shared Comparison export/metadata use canonical `comparisons.json`, converting its legacy single-brace placeholders at the FE24 boundary. No old locales moved; one i18next runtime per application |
| Generated image output | `client/outputs/` |
| Legacy browser source pending post-validation deletion | `client/` excluding retained data/assets |

Frontend rules:

* Every browser route has React as its only runtime owner.
* React source must not import legacy `window.ModelPromptForge*` modules.
* Server API/domain/repository contracts remain authoritative.
* Browser image uploads are persisted through the shared server asset domain;
  React generation state stores lightweight actor-owned references, not Base64.
* New customer functionality is implemented once under `web/`.
* `client/i18n`, `client/assets`, and `client/outputs` remain retained runtime
  data boundaries; other legacy client files are not implementation precedents.

Client placement rules:

*   Keep route orchestration inside its React feature owner.
*   Extend an existing feature/component owner before adding another global abstraction.
*   `client/i18n/` contains source-controlled UI translations, never runtime user data or AI prompt text.
*   Browser libraries installed through npm but served without a build tool must be copied to `client/assets/vendor/<library>/` before use.
*   Generated output is runtime data and must not be treated as a source asset.

### 4.3 Assets, Scripts, Tests, and Requirements

| File responsibility | Canonical location |
|---|---|
| Character Builder source sheets and authoring manifests | `visual-assets/character-builder/` |
| Sliced assets consumed by the application | `client/assets/visual-character-builder/` |
| Migration and maintenance utilities | `scripts/` |
| Development launcher environment and listening readiness | `scripts/start-web-next.mjs` consumes `scripts/authentication/development-startup.mjs` for absent-only NODE_ENV defaults and exact IPv4 public health. Identity's `server/config/authPolicy.js` owns bypass qualification, AUTH_DEV_BYPASS_ROLE/UTH alias, distinct fixed user/admin IDs and exact localhost/127.0.0.1 API/frontend aliases. `AUTH_DEV_BYPASS_GENERATION_ENABLED` defaults off and admits qualified local Admin image Generation/Compare and Video Playground; `IdentityDevelopmentService.js` owns its exact image/video methods, CSRF and fresh output/stream/grant reauthorization. Explicit `setup-development.mjs --admin` additively provisions only the designated fixture; bounded Admin admission and `AdminFeaturePolicyService.js` keep other sensitive commands unavailable. Listener/peer remain IPv4 loopback with no automatic account/data reset. [Local Admin](../019-implementation-commercial-feature-plan/authentication/016-local-admin-bypass.md), [live Comparison](../019-implementation-commercial-feature-plan/authentication/017-local-admin-live-comparison.md), [Video Playground](../019-implementation-commercial-feature-plan/authentication/018-local-admin-video-playground.md), [runtime guide](../019-implementation-commercial-feature-plan/authentication/014-login-runtime-setup.md) |
| Automated tests and fixtures | `test/` and `test/fixtures/` |
| Business and implementation requirements | `requirements/<phase-or-domain>/` |
| Authentication requirements, ordered tasks and isolated verification | [AUTH-019](../019-implementation-commercial-feature-plan/Phase2-04-authentication-sessions-and-authorization.md) and `authentication/` own decisions/contracts/evidence. `scripts/verify-authentication.mjs` and `scripts/authentication/` expose focused isolated groups; `test/authentication/` and colocated React tests own checks. `qualify-browser-entry.mjs` uses actual React/Chromium with canonical Auth-only HTTP, disposable PostgreSQL and fake example.invalid mail. `qualify-development-entry.mjs` checks actual loopback Vite proxy and isolated bypass. `qualify-runtime.mjs` exercises the genuine factory with disposable SQL and private injected SMTP/provider fixtures. These fixtures never qualify live production. `qualify-login-app.mjs` confines actual createApp qualification to owned temporary JS writes and disposable SQL; `--login` is the explicit customer Login server aggregate. [Runtime setup](../019-implementation-commercial-feature-plan/authentication/014-login-runtime-setup.md) names deployment inputs. Live sender/provider and broader roadmap UAT remain pending |
| Professional agent routing, cross-project Product/QA roles and artifact map | `requirements/015-professional-agent-orchestration/` |
| BSA requirement analysis and task decomposition (developer tooling) | `requirements/015-professional-agent-orchestration/roles/business-system-analyst.md`, `.codex/agents/business-system-analyst.toml`, registered through the existing artifact map; [AGENT-ORCH-011](../015-professional-agent-orchestration/011-business-system-analysis-and-task-decomposition.md). Product/UX/QA and application capability ownership remain unchanged |
| External image, video and text provider contracts, pricing evidence and qualification | `requirements/020-generation-providers/` |
| Domain professional role charters | Owning requirement under `requirements/<domain>/roles/` |
| Repository-wide discoverable Codex Skills | `.agents/skills/<skill-name>/` |
| Project-local coding agent profiles and bounded concurrency (not application config) | `.codex/config.toml`, `.codex/agents/`; canonical role/guide/profile registry remains under `requirements/015-professional-agent-orchestration/` |
| Agent task-plan validation and offline orchestration checks | `scripts/agent-orchestration/`, `scripts/verify-agent-orchestration.mjs`, `test/agentCoordination.test.js`; requirement task plans remain beside their owning requirement |
| Directory-scoped agent instruction deltas | Nearest justified `AGENTS.md` below the repository root |
| Cross-project architecture and technical debt plans | `requirements/099-technical-dept/` |

### 4.4 New Folder Decision Rule

Create a new folder only when all of the following are true:

1. No existing folder owns the capability.
2. The new capability contains or is expected to contain more than one cohesive module.
3. Its dependency direction is clear.
4. Its runtime data location is separate from its functional code.
5. This document is updated in the same change set.

For a single small module, place it in the nearest existing capability folder and avoid speculative hierarchy.

### 4.5 Required Final Check

Playground video reference ownership addendum (2026-09-07):
`server/domain/generation/PlaygroundVideoReferenceService.js` is internal to
VideoGenerationApplicationService. It resolves versioned Playground source plans
through Character/Assets authorities; it does not own dispatch or Credit mutations.
`web/src/features/playground/components/PlaygroundVideoSources.tsx` and
`videoReferenceSelection.ts` own the source controls and client selection mapping,
reusing Profiles' CharacterLibraryPicker. Scoped styling lives in
`web/src/styles/playground-video-references.css`. No runtime storage path changes;
existing registered reference Assets and actor-scoped Playground draft v3 apply.
Focused checks: `scripts/test-playground-video-references.mjs` and
`scripts/verify-playground-video-references.mjs`; owning requirements:
`requirements/016-cinematic-studio/playground-video-reference-poc/`.

Presentation ownership addendum (2026-09-07): CommunityTemplateDetailService owns
both single-family detail and bounded Gallery preview reads through
CommunityShareService. Profiles owns characterDisplayImage.ts and featured-work
summary projection; shared DisplayMediaImage is controlled presentation only.
Provider mark runtime assets belong to client/assets/providers/. No new runtime
data store, provider entry point or Generation reference authority is introduced.
See community Page-Enhancement requirement023 and implementation-plan034.

Trusted generated-source amendment (2026-09-07):
`server/config/trustedGeneratedSources.js` owns the source allowlist and lifetime
policy, exposed for restricted Playground models by VideoCapabilityRegistry.
`server/domain/generation/TrustedGeneratedSourceService.js` owns capture,
eligibility, listing projection, original URL verification and rejection evidence.
QueueManager delegates capture after original image persistence; video callers
use VideoGenerationApplicationService, never a second provider/credit pipeline.
`server/repositories/generation/TrustedGeneratedSourceRepository.js` owns the
private `server/data/generation/trustedGeneratedSources.json` via config/paths.js
and atomic JSON storage. It is keyed by generation ID and owner ID; original
signed URLs are never public History, task DTO or browser draft fields.
`GET /api/generation/video/trusted-sources` exposes only owner-scoped safe data,
24 records per history page, with existing cursor semantics and no-store.
React owner: Playground's `api/trustedVideoSources.ts` and
`components/TrustedVideoSources.tsx`, using actor-scoped TanStack Query, existing
Dialog/media primitives and draft v4. No new polling/cache owner. Existing
PlaygroundVideoSources continues to own other-model uploads/Character controls.
See Playground POC 004-008. These amendments supersede v3/no-new-storage claims
in the earlier addendum only for the trusted generated-source capability.

Playground reference completion addendum (2026-09-07):
`TrustedGeneratedSourceService` owns eligible-only filtering before History
pagination, backed by `TrustedGeneratedSourceRepository.listForOwner`; the HTTP
route exposes only the bounded `eligibleOnly` flag. Credits owns the shared
development POC override for both `cinematic_video` and `playground_video`, while
retaining provider cost evidence. Profiles' Character type policy now exposes
the canonical `playground_image` handoff destination; Community projection
normalization preserves it, and Playground consumes the handoff through the
shared CharacterLibraryPicker. The actor-scoped Image Playground draft is schema
version 2 and stores the selected Character summary/handoff metadata without
Base64. Character Look creation remains owned by the existing Profile dialogs
and services. Focused and aggregate checks remain under
`scripts/test-playground-video-references.mjs`.

Every implementation handoff must report:

```text
new files and their owning capability
moved files and updated import consumers
runtime data paths introduced or changed
architecture documentation changes, when applicable
validation commands the user should run
```
## Studio Realism And Video Reference Hardening

Current bounded plan: [studio-realism-video-hardening/000-master.md](studio-realism-video-hardening/000-master.md).
Generation owns the Studio-only recipe/compiler policy; Playground owns Video
selection UI. Existing Character/History authorities validate references.
Runtime Git hygiene is maintenance-only and does not move persistence ownership.

## Character Document Sheet And Image Exports (2026-09-08)

Owner: `requirements/016-cinematic-studio/character-look-sheet-generation/form-and-export/`.
Profiles owns `LookSheetDefinitionService.js`, the versioned
`server/config/prompt-recipes/character-looks/document-sheet.v1.json`, client
`lookSheetDefinitionSchemas.ts` and `CharacterLookSheetExperience.tsx`.
The controlled form is `web/src/components/profiles/CharacterLookSheetForm.tsx`;
its limited responsive overrides are `web/src/styles/character-look-sheet-form.css`.
Playground/Studio reuse it through GenerationExperience; no parallel queue,
reference resolver or Credit lifecycle. `server/config/lookSheetDocumentPolicy.js`
owns the production-off exposure flag. Generation's existing compiler facade
also serves the actor-only, non-Template `/api/generation/look-sheet-preview`.

Assets owns `MediaExportService.js`, `imageExportRenderer.js`,
`server/config/mediaExports.js` and `server/app/routes/mediaExportRoutes.js`.
It reads authorized original images through Generation's
`GenerationExportSourceService.js` and ComparisonOrchestrator.getExportProjection.
Comparison owns client `comparisonLayout.ts` and server `comparisonLayout.js`;
both are checked against `test/fixtures/comparison-layout-v1.json` policy v1.
`MediaExportButton.tsx` and `web/src/lib/api/mediaExportApi.ts` own shared binary
Download interaction/transport, without provider or commercial logic.
Brand export PNG is `client/assets/brand/momelo-export-mark.png`, derived from the
existing Web Momelo SVG. Favicon remains owned by `web/index.html`.

No source moves, new runtime JSON path, public derivative store or dependency.
Optional accepted snapshot stays in existing Generation Job/History records.
Drafts use actor-scoped schema v1 per `look-sheet-playground` / `look-sheet-studio`;
only bounded form fields and selected Character/version IDs are retained.
Export buffers exist only during the request, bounded by 64 MiB source bytes,
40 MP per source, 16 MP output, two active exports and a 15-second deadline.
Cancellation stops between native operations; the current Sharp operation uses
the remaining deadline (one-second timeout granularity).
Preset query is one immutable server-recipe entry per browser QueryClient,
invalidated by reload/deployment; no feature-local polling or image cache.
Focused checks: `scripts/test-look-sheet-exports.mjs`;
per-page fixture layouts: `scripts/verify-look-sheet-exports.mjs`.

## Cinematic Directed Openings (2026-09-10)

Owner: `requirements/016-cinematic-studio/enhancement-core-engine/017-023`.
Versioned authoring choices/limits and text-model defaults live in
`server/config/cinematic/story-authoring.v1.json` and `text-model-policy.v1.json`,
validated by `server/config/cinematicStoryConfiguration.js`. Existing policy
facades preserve environment overrides and keep credentials private. The existing
public Cinematic authoring manifest projects safe choices; no second catalog API.
Recipes `cinematic/story-plan.v8.json`, `scene-direction.v7.json` and
`story-enhancement.v1.json` stay under `server/config/prompt-recipes/`.

Cinematic owns `CinematicCastCoverage.js` and `CinematicImageCastReferences.js`
under `server/domain/cinematic/`. They define explicit coverage and at most six
named, actor-authorized sheet bindings. Generation prepares/revalidates sources;
Reference Processing remains the owner of order/count/capacity/fingerprint.
Queue dispatch consumes that plan, not a separate Cinematic provider pipeline.
The Video application derives trusted Storyboard Job IDs from immutable Assets
and resolves provider-original URLs privately through the existing trust facade.

React `StoryIntentChoices.tsx` belongs to Cinematic components. Scene Director,
proposal merging, single/batch Storyboard and GenerationExperience extend their
existing contracts. Responsive checkbox overrides stay scoped in cinematic.css.
No new cache, polling owner, runtime data directory or file move. Additive arrays,
castMode, artDirection and openingFrameVersion stay in existing Project records;
bounded named sheet bindings stay in existing Generation requests/Jobs. No
Base64 or signed original URL is added to client drafts or named bindings.

Validation owners: `test/cinematicDirectedOpeningConfiguration.test.js`,
`test/cinematicDirectedOpenings.test.js` and existing capability tests;
`scripts/test-cinematic-directed-openings.mjs` is the focused/aggregate entry;
`scripts/verify-cinematic-directed-openings.mjs` is isolated browser QA.
Series/Season/Chapter is documented but has no runtime/schema implementation yet.

Story Country Style follow-up (Cinematic enhancement-core-engine/024) uses the
same authoring JSON/normalizer and Setup persistence. Flag assets are local under
client/assets/cinematic/flags; ThemeSelect accepts optional decorative icons.
TrustedGeneratedSourceService owns Look Sheet category classification and filters
through the GenerationResultRepository history predicate before pagination.
No additional storage, provider dispatch, cache or polling owner is introduced.

Story versus role operation follow-up (Cinematic enhancement-core-engine/025)
adds validated purpose to the existing Generation story-enhancement facade.
The provider selects story-enhancement.v1.json or story-role-analysis.v1.json
and its corresponding structured output schema. Cinematic's
state/applyStoryEnhancement.ts owns purpose-specific draft application; it does
not create another server workflow. No new persistence, endpoint or cost policy.

## Simple Production And Sketch Composition (2026-09-12)

Cinematic enhancement-core-engine/029-033 owns this additive package. Cinematic's
existing Setup/Stage components provide Simple/Advanced views over the same
Project. Missing role preparation uses the existing story-enhancement facade.
Series runtime is now owned by enhancement-core-engine/026-028; the earlier
deferred-Series statement above is historical, not the current runtime status.

Storyboard prompt policy owns sketch style. Generation derives style metadata
in queue options and persists it in existing History; Storyboard Asset approval
adopts server-derived provenance. CinematicVideoReferencePlanService supplies
sketch_composition followed by existing Look mappings. Generation validates and
loads the immutable sketch through the existing verified Asset loader, then sends
reference_image, never first_frame. Video packet policy owns photoreal execution.
The disabled Seedance first-frame policy and Look authority rules remain intact.

Generation.getStoredTaskSummaries is the public bounded, owner-filtered read for
Cinematic Take reconciliation; no direct cross-capability repository mutation.
Previous-plan previews use existing task queries. No additional polling/cache.
Playground preferences/drafts and Produce preferences retain actor ownership;
attachment layout extends existing shared source controls and spinner.

No runtime data path or module move. Additive metadata stays in existing History,
Assets and actor-scoped preferences. New isolated tests remain under test/ and
owning selectable/browser runners under scripts/. Validation and manual pilot
prerequisites are documented in enhancement-core-engine/029.

### Open Generated Sources (034)

`server/config/generated-reference-policy.json` plus its validated loader
`generatedReferencePolicy.js` owns allowAnyProvider and blockedSources. Configuration
is read once per process; a content-derived policy version invalidates stale source
selections after restart. Existing TrustedGeneratedSourceService is the single
authorized list/prepare/resolve facade for generated Cast/Looks, including local
originals from other image providers; its legacy API name remains for compatibility.
No new reference cache, repository, polling path or private-data directory.

Local original transport does not confer provider-trusted provenance. Only selected
registered adapters receive verified bytes after quote/reservation. Source-provider
blocks are checked in the list and again at prepare/submit; upload ownership is
unchanged. Image age is no longer an eligibility rule; signed URL expiry falls back
to existing local bytes. Nullable legacy expiry fields remain readable without live
backfill. Credit, quote, auth-token and task expiry are not changed.

ProviderRegistry exposes source openness for Storyboard notices; image adapters
still enforce reference count/format. Muse's existing allowed surfaces/modes now
include reference-free Cinematic scene/Look Sheet generation. No Fashion exposure.
Shared source controls remove expiry UI without a layout redesign. Validation uses
existing test-generated-cast-sheets and verify-generated-cast-sheets runners; owning
requirements and commands are recorded in enhancement-core-engine/034.

Storyboard approval recovery (034 follow-up) uses the explicit
GenerationResultRepository.findStoryboardSourceForOwner read contract. History
remains authoritative; missing rows may resolve through completed, captured,
owner-matched Cinematic scene children in the existing Generation Groups store.
The Asset service still verifies local output bytes and creates its immutable
record. No History backfill, new runtime path or provider dispatch occurs.
Legacy child results without sketch metadata are never automatically relabeled.

Inline Storyboard editing (enhancement-core-engine/035) adds StoryboardShotEditor
under Cinematic components. It reuses authoring/ShotSequenceEditor in direction-only
mode and the existing version-checked Shot PATCH, retaining approved media while
marking downstream packets stale. Plan continues reading project.scenes.
ReferenceSlotGrid exposes an opt-in generated Look chooser for Playground general
Image; GeneratedLookSourceField owns category-filtered listing, and existing
upload/reference callbacks retain slot, actor and provider-capability ownership.
No new runtime data path or cross-capability mutation is introduced.

Storyboard previs (enhancement-core-engine/037, correcting 036) uses the existing
CinematicStoryboardPromptComposer and still policy JSON. The pure
server/domain/cinematic/CinematicStoryboardRenderStyle.js contract owns recognized
persisted styles and composition purposes. Generation derives new-output style
from the same validated compiler configuration; History/Groups/Assets retain it
without backfilling old media. Photoreal storyboard_composition and legacy
sketch_composition both use the existing verified reference_image pipeline.
The real first_frame feature gate remains unchanged. Client schema readers and
the existing Storyboard/Produce reference controls recognize legacy sketch,
photoreal and new faceless_previs_v1 styles. New stills keep blank faces with faint
head-angle guides. Facial reconstruction from Look Sheets belongs to VIDEO only.
Focused checks extend test-cinematic-simple-production.mjs; browser label/toggle
checks belong to scripts/verify-cinematic-composition-reference.mjs. No new runtime
data path, endpoint, billing owner or additional AI operation.

StoryboardShotWorkspace.tsx under web/src/features/cinematic/components owns only
the Shot modal's media/control layout and mounted Radix tabs. Its CSS uses the
cinematic-storyboard-workspace namespace, not Produce's cinematic-shot-workspace.
GenerationExperience exposes opt-in renderWorkspace presentation regions and
readOnlyPrompt.collapsed; Generation retains all state, quotes, submission and
polling. Other layout variants retain their defaults. Visual verification lives
in scripts/verify-storyboard-shot-workspace.mjs, using intercepted fixtures only.

Storyboard previous-video-frame reuse is owned by Cinematic source approval
and Assets' `CinematicLastFrameService.js`. The current Shot may explicitly
adopt a checksum-verified immutable PNG derived from the immediately preceding
approved Take; no Image Job, provider call, or Credit mutation is created.
The existing `cinematic_storyboard_source` Asset type and Project repository
store lineage. Storyboard Image Settings uses the shared Generation reference
region; its leading controls remain visible even while image-model reference
capability is unavailable. Focused automated groups live in
`scripts/test-cinematic-video.js`; browser layout fixture is
`scripts/verify-cinematic-last-frame-layout.mjs`.

The [shot prompt dialog](../../web-next/src/features/story/scenes/ShotPromptDialog.tsx) prepares an opening-image prompt with writing skills and ordered looksheet references for external image creation. Cinematic owns approval of an uploaded frame or existing generated image for a specific shot and supplies the approved image to video prompt writing and review.
