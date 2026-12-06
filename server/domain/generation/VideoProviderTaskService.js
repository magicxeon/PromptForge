import crypto from 'node:crypto';
import { videoProviderTaskRepository } from '../../repositories/generation/VideoProviderTaskRepository.js';
import { videoCapabilityRegistry } from './VideoCapabilityRegistry.js';
import { sanitizeVideoReferences } from './VideoReferencePlan.js';
import { videoRecoveryPolicy } from '../../config/videoRecoveryPolicy.js';
import { recoveryState, recoveryCutoff, projectVideoRecovery } from './VideoTaskRecovery.js';

// Single-process JSON runtime: coalesce across service/repository instances.
const recoveryFlights = new Map();

const PROVIDER_TO_TASK = {
  provider_queued: 'provider_queued',
  provider_processing: 'provider_processing',
  provider_succeeded: 'provider_succeeded',
  failed: 'failed',
  cancelled: 'cancelled',
  expired: 'expired'
};

export class VideoProviderTaskService {
  constructor({ repository = videoProviderTaskRepository, capabilityRegistry = videoCapabilityRegistry, adapter, adapterRegistry, mediaPersister, clock = Date.now, recoveryPolicy = videoRecoveryPolicy } = {}) {
    this.repository = repository;
    this.capabilityRegistry = capabilityRegistry;
    this.adapter = adapter;
    this.adapterRegistry = adapterRegistry;
    this.mediaPersister = mediaPersister;
    this.clock = clock;
    this.recoveryPolicy = recoveryPolicy;
  }

  async submitTask(request, actorContext, { allowResearch = false, allowTesting = false } = {}) {
    let model;
    let adapter;
    try {
      model = this.capabilityRegistry.validateRequest(request, { allowResearch, allowTesting });
      adapter = this.#resolveAdapter(model.providerId, model.modelId);
      await adapter.preflight?.(request);
    } catch (error) {
      // Only this local stage proves that neither task acceptance nor dispatch was attempted.
      throw Object.assign(new Error(error?.message || 'Video submission preflight failed.', { cause: error }), {
        ...sanitizeError(error, 'video_provider_preflight_failed'),
        statusCode: error?.statusCode || 503,
        ...(error?.details ? { details: error.details } : {}),
        providerDispatchState: 'not_started',
        providerBillableState: error?.providerBillableState || 'not_billable'
      });
    }
    const submittedFingerprint = fingerprintRequest(request);
    const accepted = await this.repository.createAccepted({
      id: request.id,
      ownerUserId: actorContext.userId,
      ownerUsername: actorContext.username,
      idempotencyKey: normalizeIdempotencyKey(request.idempotencyKey),
      projectId: request.projectId,
      sceneId: request.sceneId,
      shotId: request.shotId,
      attemptId: request.generationAttemptId,
      providerId: model.providerId,
      modelId: model.modelId,
      operation: request.operation,
      commercialOperation: request.commercialOperation,
      inputMode: request.inputMode,
      submittedFingerprint,
      submittedRequest: sanitizeRequest(request),
      reservationId: request.reservationId || null,
      estimateId: request.estimateId || null,
      estimatedCredits: Number(request.estimatedCredits || 0) || null,
      qualificationAuthorizationId: request.qualificationAuthorizationId || null,
      developmentPocUnverified: request.developmentPocUnverified === true,
      developmentPocCredits: request.developmentPocCredits || null,
      developmentPocWarningCode: request.developmentPocWarningCode || null,
      billingStatus: request.billingStatus || (request.reservationId ? 'reserved' : null),
      chargeMode: request.chargeMode || null,
      acceptedAt: new Date().toISOString()
    });
    if (accepted.providerTaskId || accepted.status !== 'accepted') return accepted;
    const recovery = recoveryState(accepted, this.clock(), this.recoveryPolicy);
    const claim = typeof this.repository.claimDispatch === 'function'
      ? await this.repository.claimDispatch(accepted.id, recovery)
      : await this.repository.update(accepted.id, draft => {
        if (draft.status !== 'accepted' || draft.providerTaskId) return { claimed: false, task: structuredClone(draft) };
        draft.status = 'provider_submitting';
        draft.recovery = recovery;
        return { claimed: true, task: structuredClone(draft) };
      });
    if (!claim.claimed) return claim.task;
    try {
      if (request.commercialOperation === 'subtitle_cleanup') {
        try {
          await request.assertDispatchAllowed();
        } catch {
          throw Object.assign(new Error('The cleanup request is no longer authorized.'), {
            code: 'cleanup_dispatch_cancelled', providerBillableState: 'not_billable', retryable: false
          });
        }
      }
      const response = await adapter.submit({ ...request, submittedFingerprint });
      return this.repository.update(accepted.id, draft => {
        draft.providerTaskId = response.providerTaskId;
        draft.providerOperationId = response.providerOperationId || response.providerTaskId;
        draft.status = 'provider_queued';
        draft.submittedAt = new Date().toISOString();
        draft.recovery = recoveryState(draft, this.clock(), this.recoveryPolicy);
      });
    } catch (error) {
      return this.repository.update(accepted.id, draft => {
        const providerError = sanitizeError(error, 'video_provider_submit_failed');
        draft.status = providerError.providerBillableState === 'unknown'
          ? 'reconciliation_required'
          : 'failed';
        draft.providerError = providerError;
        draft.completedAt = new Date().toISOString();
      });
    }
  }

  submitResearchTask(request, actorContext) {
    return this.submitTask(request, actorContext, { allowResearch: true });
  }

  async preflightTask(request, { allowResearch = false, allowTesting = false } = {}) {
    const model = this.capabilityRegistry.validateRequest(request, { allowResearch, allowTesting });
    await this.mediaPersister?.assertReady?.();
    const adapter = this.#resolveAdapter(model.providerId, model.modelId);
    await adapter.preflight?.(request);
    return model;
  }

  pollTask(taskId, { recheck = false } = {}) {
    const key = `${this.repository.tasksFile || ''}:${taskId}`;
    if (recoveryFlights.has(key)) return recoveryFlights.get(key);
    if (recoveryFlights.size >= this.recoveryPolicy.maxConcurrent) return this.repository.find(taskId);
    const flight = this.#recoverTask(taskId, recheck).finally(() => recoveryFlights.delete(key));
    recoveryFlights.set(key, flight);
    return flight;
  }

  async #recoverTask(taskId, recheck) {
    let task = await this.repository.find(taskId);
    if (!task) throw taskError('video_task_not_found', 'Video provider task not found.', 404);
    const now = this.clock();
    if (isTerminal(task.status) && !recheck) return task;
    if (recheck && !projectVideoRecovery(task, now, this.recoveryPolicy).recheckAllowed) {
      throw taskError('video_status_recheck_unavailable', 'Status recheck is unavailable or cooling down.', 409);
    }
    task = await this.repository.update(taskId, draft => {
      draft.recovery = recoveryState(draft, now, this.recoveryPolicy);
    });
    if (!task.providerTaskId) return this.#stopRecovery(taskId, 'video_provider_submission_state_unknown');
    const cutoff = recoveryCutoff(task.recovery, now);
    if (cutoff && !recheck) return this.#stopRecovery(taskId, cutoff);
    if (!recheck && Date.parse(task.recovery.nextCheckAt) > now) return task;
    task = await this.repository.update(taskId, draft => {
      if (recheck) {
        draft.recovery.explicitCheckCount += 1;
        draft.recovery.explicitNextCheckAt = new Date(now + draft.recovery.explicitCooldownMs).toISOString();
        draft.recovery.stoppedReason ||= cutoff || 'video_recovery_explicit_review';
        draft.recovery.stoppedAt ||= new Date(now).toISOString();
      }
      // Persist eligibility before external I/O so interruption cannot renew it.
      draft.recovery.checkId = crypto.randomUUID();
      draft.recovery.nextCheckAt = new Date(now + draft.recovery.budget.baseDelayMs).toISOString();
    });
    let result = await this.#pollProvider(task);
    if (recheck && !isTerminal(result.status)) {
      result = await this.#stopRecovery(taskId, result.recovery.stoppedReason);
    } else if (!isTerminal(result.status)) {
      const reason = recoveryCutoff(result.recovery, this.clock());
      if (reason) result = await this.#stopRecovery(taskId, reason);
    }
    return result;
  }

  #stopRecovery(taskId, code) {
    return this.repository.update(taskId, draft => {
      if (isTerminal(draft.status) && draft.status !== 'reconciliation_required') return;
      if (draft.providerError?.category === 'credits') return;
      if (draft.providerError && draft.providerError.category !== 'recovery') {
        draft.recovery.lastError = sanitizeError(draft.providerError, 'video_provider_recovery_failed');
      }
      draft.recovery.stoppedReason ||= code;
      draft.recovery.stoppedAt ||= new Date(this.clock()).toISOString();
      draft.status = 'reconciliation_required';
      draft.providerError = { code, category: 'recovery', retryable: false, providerBillableState: 'unknown' };
      draft.completedAt ||= new Date(this.clock()).toISOString();
    });
  }

  #updateRecovery(task, operation) {
    return this.repository.update(task.id, draft => {
      if (draft.recovery?.checkId !== task.recovery?.checkId
        || draft.revision !== task.revision
        || (isTerminal(draft.status) && draft.status !== task.status)) return;
      operation(draft);
    });
  }

  #recordRetry(draft) {
    draft.recovery.errorCount += 1;
    const { baseDelayMs, maxDelayMs } = draft.recovery.budget;
    draft.recovery.nextCheckAt = new Date(this.clock()
      + Math.min(maxDelayMs, baseDelayMs * 2 ** (draft.recovery.errorCount - 1))).toISOString();
  }

  async #pollProvider(task) {
    const adapter = this.#resolveAdapter(task.providerId, task.modelId);
    let response;
    try {
      response = await adapter.poll(task.providerTaskId, { task });
    } catch (error) {
      const providerError = sanitizeError(error, 'video_provider_poll_failed');
      return this.#updateRecovery(task, draft => {
        draft.pollCount = Number(draft.pollCount || 0) + 1;
        draft.lastPolledAt = new Date().toISOString();
        draft.providerError = providerError;
        if (providerError.retryable) {
          this.#recordRetry(draft);
          if (!['provider_queued', 'provider_processing', 'media_retry_pending', 'media_copying'].includes(draft.status)) {
            draft.status = 'provider_processing';
          }
          draft.lastRetryableErrorAt = new Date().toISOString();
          return;
        }
        draft.status = 'reconciliation_required';
        draft.completedAt = new Date().toISOString();
      });
    }
    const nextStatus = PROVIDER_TO_TASK[response.providerStatus];
    if (!nextStatus) {
      return this.#updateRecovery(task, draft => {
        draft.pollCount = Number(draft.pollCount || 0) + 1;
        draft.lastPolledAt = new Date().toISOString();
        draft.status = 'reconciliation_required';
        draft.providerError = {
          code: 'video_provider_status_unknown',
          category: 'provider',
          retryable: false,
          providerBillableState: 'unknown'
        };
        draft.completedAt = new Date().toISOString();
      });
    }
    if (nextStatus === 'provider_succeeded') return this.#completeSuccessfulTask(task, response, adapter);
    return this.#updateRecovery(task, draft => {
      draft.pollCount = Number(draft.pollCount || 0) + 1;
      draft.lastPolledAt = new Date().toISOString();
      draft.status = nextStatus;
      if (!isTerminal(nextStatus)) draft.providerError = null;
      if (isTerminal(nextStatus)) {
        draft.providerError = response.providerError
          ? sanitizeError(response.providerError, 'video_provider_task_failed') : null;
        draft.completedAt = new Date().toISOString();
      }
    });
  }

  async resumeRecoverable({ cleanupOwner } = {}) {
    const tasks = await this.repository.listRecoverable({ limit: this.recoveryPolicy.batchSize, now: this.clock(), cleanupOwner });
    const results = [];
    for (const task of tasks) {
      try {
        results.push(await this.pollTask(task.id));
      } catch (error) {
        results.push(await this.repository.update(task.id, draft => {
          draft.status = 'reconciliation_required';
          draft.providerError = sanitizeError(error, 'video_provider_recovery_failed');
          draft.completedAt = new Date().toISOString();
        }));
      }
    }
    return results;
  }

  async #completeSuccessfulTask(task, response, adapter) {
    if (!this.mediaPersister) throw taskError('video_media_persister_unavailable', 'Durable video media persistence is unavailable.', 503);
    task = await this.#updateRecovery(task, draft => {
      draft.status = 'media_copying';
      draft.mediaStartedAt ||= new Date(this.clock()).toISOString();
      draft.recovery = recoveryState(draft, this.clock(), this.recoveryPolicy);
      draft.pollCount = Number(draft.pollCount || 0) + 1;
      draft.lastPolledAt = new Date().toISOString();
    });
    if (task.status !== 'media_copying') {
      await adapter.cleanupOutput?.(response.output).catch(() => {});
      return task;
    }
    try {
      const outputAsset = await this.mediaPersister.persistVideoOutput({ task, output: response.output });
      return this.#updateRecovery(task, draft => {
        draft.outputAsset = outputAsset;
        draft.providerError = null;
        draft.providerUsage = response.usage || null;
        draft.status = response.usage ? 'completed' : 'reconciliation_required';
        draft.completedAt = new Date().toISOString();
      });
    } catch (error) {
      return this.#updateRecovery(task, draft => {
        const providerError = sanitizeError(error, 'video_media_copy_failed');
        draft.status = providerError.retryable ? 'media_retry_pending' : 'reconciliation_required';
        draft.providerError = providerError;
        if (providerError.retryable) this.#recordRetry(draft);
        if (error?.outputAsset) draft.outputAsset = error.outputAsset;
        if (response.usage) draft.providerUsage = response.usage;
        draft.completedAt = providerError.retryable ? null : new Date().toISOString();
      });
    } finally {
      await adapter.cleanupOutput?.(response.output).catch(() => {});
    }
  }

  #resolveAdapter(providerId, modelId) {
    if (this.adapterRegistry) return this.adapterRegistry.resolve(providerId, modelId);
    if (this.adapter) return this.adapter;
    throw taskError('video_provider_adapter_unavailable', 'Video provider adapter is unavailable.', 503);
  }
}

function fingerprintRequest(request) {
  const stable = JSON.stringify({
    operation: request.operation,
    commercialOperation: request.commercialOperation,
    inputMode: request.inputMode,
    projectId: request.projectId, sceneId: request.sceneId,
    shotId: request.shotId, generationAttemptId: request.generationAttemptId,
    providerId: request.providerId, modelId: request.modelId, aspectRatio: request.aspectRatio,
    resolution: request.resolution, durationSeconds: request.durationSeconds,
    plannedDurationSeconds: request.plannedDurationSeconds || null,
    audioMode: request.audioMode, referenceImageCount: request.referenceImageCount || 0,
    referencePlanFingerprint: request.referencePlanFingerprint || null,
    referenceContainsPerson: request.referenceContainsPerson === true,
    referenceAuthorityFingerprint: request.referenceAuthorityFingerprint || null,
    providerReferenceRegistrations: sanitizeProviderReferenceRegistrations(request.providerReferenceRegistrations),
    requestFingerprint: request.requestFingerprint || null,
    renderedPromptFingerprint: request.renderedPromptFingerprint || null,
    promptStrategy: sanitizePromptStrategy(request.promptStrategy),
    pricingFingerprint: request.pricingFingerprint
  });
  return crypto.createHash('sha256').update(stable).digest('hex');
}

function sanitizeRequest(request) {
  return {
    operation: request.operation,
    commercialOperation: request.commercialOperation,
    inputMode: request.inputMode,
    aspectRatio: request.aspectRatio,
    resolution: request.resolution,
    durationSeconds: Number(request.durationSeconds),
    plannedDurationSeconds: Number(request.plannedDurationSeconds || 0) || null,
    durationReconciliation: sanitizeDurationReconciliation(request.durationReconciliation),
    audioMode: request.audioMode,
    referenceImageCount: Number(request.referenceImageCount || 0),
    referencePlanFingerprint: request.referencePlanFingerprint || null,
    referenceContainsPerson: request.referenceContainsPerson === true,
    referenceAuthorityFingerprint: request.referenceAuthorityFingerprint || null,
    requestFingerprint: request.requestFingerprint || null,
    renderedPromptFingerprint: request.renderedPromptFingerprint || null,
    promptStrategy: sanitizePromptStrategy(request.promptStrategy),
    references: sanitizeVideoReferences(request.references),
    referenceTransports: (request.referenceTransports || []).slice(0, 12)
      .filter(item => ['gcs_url', 'base64', 'provider_original_url'].includes(item.mode))
      .map(item => ({ assetId: boundedIdentifier(item.assetId), mode: item.mode,
        fallbackCode: boundedIdentifier(item.fallbackCode) })),
    providerReferenceRegistrations: sanitizeProviderReferenceRegistrations(request.providerReferenceRegistrations),
    referenceTransport: ['gcs_url', 'base64', 'provider_original_url'].includes(request.referenceTransport?.mode) ? {
      mode: request.referenceTransport.mode,
      fallbackCode: boundedIdentifier(request.referenceTransport.fallbackCode)
    } : null,
    developmentPocUnverified: request.developmentPocUnverified === true,
    developmentPocCredits: request.developmentPocCredits || null,
    developmentPocWarningCode: request.developmentPocWarningCode || null,
    pricingFingerprint: request.pricingFingerprint,
    correlationId: request.correlationId,
    characterAttributions: sanitizeCharacterAttributions(request.characterAttributions)
  };
}

function sanitizePromptStrategy(value) {
  if (!value) return null;
  return {
    id: String(value.id || '').trim(),
    version: Number(value.version || 0),
    policyId: String(value.policyId || '').trim(),
    policyVersion: Number(value.policyVersion || 0)
  };
}

function sanitizeDurationReconciliation(value) {
  if (!value) return null;
  return {
    plannedDurationSeconds: Number(value.plannedDurationSeconds),
    renderDurationSeconds: Number(value.renderDurationSeconds),
    trimDurationSeconds: Number(value.trimDurationSeconds || 0),
    durationControlMode: value.durationControlMode === 'prompted' ? 'prompted' : 'exact',
    strategy: String(value.strategy || ''),
    reasonCode: String(value.reasonCode || '')
  };
}

function sanitizeCharacterAttributions(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.slice(0, 6).flatMap(item => {
    const characterProfileId = String(item?.characterProfileId || '').trim();
    const characterProfileVersionId = String(item?.characterProfileVersionId || '').trim();
    const key = `${characterProfileId}:${characterProfileVersionId}`;
    if (!characterProfileId || !characterProfileVersionId || seen.has(key)) return [];
    seen.add(key);
    return [{
      characterProfileId,
      characterProfileVersionId,
      role: String(item?.role || '').trim().slice(0, 80) || null
    }];
  });
}

function sanitizeProviderReferenceRegistrations(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap(item => {
    const id = boundedIdentifier(item?.id);
    const providerAssetId = boundedIdentifier(item?.providerAssetId);
    const sourceAssetId = boundedIdentifier(item?.sourceAssetId);
    const sourceContentHash = /^[a-f0-9]{64}$/i.test(String(item?.sourceContentHash || ''))
      ? String(item.sourceContentHash).toLowerCase()
      : null;
    if (!id || !providerAssetId || !sourceAssetId || !sourceContentHash) return [];
    return [{
      id,
      providerId: item?.providerId === 'modelark' ? 'modelark' : String(item?.providerId || '').slice(0, 40),
      providerAssetId,
      providerAssetGroupId: boundedIdentifier(item?.providerAssetGroupId),
      sourceAssetId,
      sourceContentHash,
      status: item?.status === 'active' ? 'active' : String(item?.status || '').slice(0, 40),
      activatedAt: String(item?.activatedAt || '').slice(0, 40) || null
    }];
  });
}

function boundedIdentifier(value) {
  const id = String(value || '').trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{2,199}$/.test(id) ? id : null;
}

function sanitizeError(error, fallbackCode) {
  const referenceIssues = [];
  const candidates = Array.isArray(error?.referenceIssues) ? error.referenceIssues.slice(0, 12) : [];
  for (const value of [...candidates, error?.referenceIssue]) {
    const issue = sanitizeReferenceIssue(value);
    if (issue && !referenceIssues.some(item => item.contentIndex === issue.contentIndex) && referenceIssues.length < 12) {
      referenceIssues.push(issue);
    }
  }
  const referenceIssue = referenceIssues[0];
  return {
    code: error?.code || fallbackCode, category: error?.category || 'internal',
    retryable: Boolean(error?.retryable), providerBillableState: error?.providerBillableState || 'unknown',
    ...(boundedIdentifier(error?.providerCode) ? { providerCode: boundedIdentifier(error.providerCode) } : {}),
    ...(boundedIdentifier(error?.providerRequestId) ? { providerRequestId: boundedIdentifier(error.providerRequestId) } : {}),
    ...(referenceIssue ? { referenceIssue, referenceIssues } : {})
  };
}

function sanitizeReferenceIssue(value) {
  const contentIndex = Number(value?.contentIndex);
  const referenceIndex = Number(value?.referenceIndex);
  if (!Number.isInteger(contentIndex) || contentIndex < 1 || contentIndex > 12
    || !Number.isInteger(referenceIndex) || referenceIndex !== contentIndex - 1
    || value?.reason !== 'possible_real_person') return null;
  return { contentIndex, referenceIndex, reason: value.reason };
}

function normalizeIdempotencyKey(value) {
  const key = String(value || '').trim();
  if (key.length < 8 || key.length > 200) throw taskError('video_idempotency_key_invalid', 'A stable video idempotency key is required.');
  return key;
}

function isTerminal(status) {
  return ['completed', 'failed', 'cancelled', 'expired', 'reconciliation_required'].includes(status);
}

function taskError(code, message, statusCode = 400) {
  return Object.assign(new Error(message), { code, statusCode });
}
