import { loadPromptRecipe } from '../config/prompt-recipes/loadPromptRecipe.js';
import { OpenAITextProvider } from './OpenAITextProvider.js';
import {
  CINEMATIC_SCENE_DIRECTION_SCHEMA,
  CINEMATIC_SCENE_SHOTS_SCHEMA,
  CINEMATIC_STORY_PLAN_SCHEMA
} from './cinematicTextSchemas.js';

const INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export class GeminiCinematicTextProvider {
  constructor(apiKey, {
    fetchImpl = globalThis.fetch,
    endpoint = INTERACTIONS_ENDPOINT
  } = {}) {
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
    this.endpoint = endpoint;
  }

  async generateCinematicStoryPlan({
    context, recipe, model, reasoningEffort, maxOutputTokens, timeoutMs
  }) {
    return this.requestStructured({
      model,
      instructions: recipe.instruction,
      input: context,
      reasoningEffort,
      schema: CINEMATIC_STORY_PLAN_SCHEMA,
      maxOutputTokens,
      timeoutMs,
      errorPrefix: 'cinematic_story_plan'
    });
  }

  async generateCinematicSceneDirection({
    context, recipe, model, reasoningEffort, maxOutputTokens, timeoutMs
  }) {
    return this.requestStructured({
      model,
      instructions: recipe.instruction,
      input: context,
      reasoningEffort,
      schema: CINEMATIC_SCENE_DIRECTION_SCHEMA,
      maxOutputTokens,
      timeoutMs,
      errorPrefix: 'cinematic_scene_direction'
    });
  }

  async generateCinematicSceneShots({
    context, sceneImage, recipe, model, reasoningEffort, maxOutputTokens, timeoutMs
  }) {
    return this.requestStructured({
      model,
      instructions: recipe?.instruction || loadPromptRecipe('cinematic/scene-shots.v1.json').instruction,
      input: context,
      sceneImage,
      reasoningEffort,
      schema: CINEMATIC_SCENE_SHOTS_SCHEMA,
      maxOutputTokens,
      timeoutMs,
      errorPrefix: 'cinematic_scene_shots'
    });
  }

  async requestStructured({
    model,
    instructions,
    input,
    sceneImage,
    reasoningEffort,
    schema,
    maxOutputTokens,
    timeoutMs,
    errorPrefix
  }) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: {
          'x-goog-api-key': this.apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          store: false,
          system_instruction: instructions,
          input: sceneImage ? [
            {type:'text',text:JSON.stringify(input)},
            ...[sceneImage].flat().map(image => ({type:'image',mime_type:image.mimeType,data:image.data}))
          ] : JSON.stringify(input),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema
          },
          generation_config: {
            thinking_level: normalizeThinkingLevel(reasoningEffort),
            max_output_tokens: maxOutputTokens
          }
        }),
        signal: controller.signal
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const error = createProviderError(
          `${errorPrefix}_provider_error`,
          (!sceneImage && payload?.error?.message) || `Gemini Interactions API returned HTTP ${response.status}.`
        );
        error.status = response.status;
        error.requestId = response.headers?.get?.('x-request-id')
          || response.headers?.get?.('x-goog-request-id')
          || null;
        error.providerCode = payload?.error?.status || payload?.error?.code || null;
        throw error;
      }
      const raw = extractOutputText(payload);
      if (payload?.status === 'incomplete') {
        throw createProviderError(`${errorPrefix}_incomplete_response`, 'Gemini did not complete the structured response.');
      }
      if (!raw) {
        throw createProviderError(
          `${errorPrefix}_empty_response`,
          `${humanizeErrorPrefix(errorPrefix)} returned no structured output.`
        );
      }
      let result;
      try {
        result = JSON.parse(raw);
      } catch {
        throw createProviderError(
          `${errorPrefix}_invalid_response`,
          `${humanizeErrorPrefix(errorPrefix)} returned invalid JSON.`
        );
      }
      return {
        ...result,
        responseId: payload?.id || null,
        usage: payload?.usage || null
      };
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw createProviderError(`${errorPrefix}_timeout`, `${humanizeErrorPrefix(errorPrefix)} timed out.`);
      }
      if (error?.isProviderError) throw error;
      throw createProviderError(
        `${errorPrefix}_transport_error`,
        `${humanizeErrorPrefix(errorPrefix)} could not connect to the configured fallback provider.`,
        503,
        transportErrorDetails(error)
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}

// Reuse the writing tasks' schemas and instructions through the Gemini transport.
export class GeminiStoryWritingProvider extends OpenAITextProvider {
  constructor(apiKey, options) {
    super(apiKey, options);
    this.transport = new GeminiCinematicTextProvider(apiKey, options);
  }

  async requestStructured(options) {
    const { responseId, usage, ...output } = await this.transport.requestStructured(options);
    return { id: responseId, usage, output_text: JSON.stringify(output) };
  }
}

function extractOutputText(payload) {
  if (typeof payload?.output_text === 'string') return payload.output_text;
  const steps = Array.isArray(payload?.steps) ? [...payload.steps].reverse() : [];
  const output = steps.find(step => step?.type === 'model_output');
  return (Array.isArray(output?.content) ? output.content : [])
    .filter(item => item?.type === 'text' && typeof item.text === 'string')
    .map(item => item.text)
    .join('');
}

function normalizeThinkingLevel(value) {
  const level = String(value || 'low').trim().toLowerCase();
  return ['low', 'medium', 'high'].includes(level) ? level : 'low';
}

function humanizeErrorPrefix(value) {
  return String(value || '').replaceAll('_', ' ').replace(/^./, character => character.toUpperCase());
}

function transportErrorDetails(error) {
  const code = String(error?.cause?.code || error?.cause?.name || error?.name || 'transport_failure')
    .trim().slice(0, 80);
  return { reason: code || 'transport_failure' };
}

function createProviderError(code, message, statusCode, details) {
  const error = new Error(message);
  error.code = code;
  error.isProviderError = true;
  if (statusCode) error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
}
