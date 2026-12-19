import { getConfiguredSecret } from './ProviderRegistry.js';
import { speechError } from '../domain/generation/SpeechRequestCompiler.js';

export const arkSpeechCredentials = {
  apiKeyEnv: 'MODEL_ARK_API-KEY',
  apiKeyEnvAliases: ['MODEL_ARK_API', 'ARK_API_KEY', 'MODEL_ARK_API_KEY']
};
const endpoint = 'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations';

async function readBounded(response, limit) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit)
    throw speechError('speech_invalid_output', 502);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw speechError('speech_response_too_large', 502);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export class ModelArkSpeechProvider {
  constructor({ fetchImpl = fetch, apiKey } = {}) {
    this.fetch = fetchImpl;
    this.apiKey = apiKey;
  }
  async generate(snapshot, model, maxBytes, requestId, referenceBytes) {
    const key = this.apiKey || getConfiguredSecret(process.env, arkSpeechCredentials);
    if (!key) throw speechError('speech_provider_unavailable', 503);
    const content = [{ type: 'text', text: snapshot.providerPrompt }];
    if (referenceBytes) content.push({
      type: 'audio_url', role: 'reference_audio',
      audio_url: { url: 'data:audio/wav;base64,' + referenceBytes.toString('base64') }
    });
    try {
      const response = await this.fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model.providerModelId, content, output_format: model.defaults.format,
          audio_config: { sample_rate: model.defaults.sampleRateHz, ...snapshot.audioConfig } })
      });
      if (!response.ok) throw speechError('speech_provider_http_' + response.status, 502);
      const result = JSON.parse((await readBounded(response, 1048576)).toString('utf8'));
      const audios = result.content?.audios;
      if (result.model !== model.providerModelId || !Array.isArray(audios) || audios.length !== 1)
        throw speechError('speech_invalid_output', 502);
      // Fetch the signed artifact immediately. Never forward credentials or persist its URL.
      const url = new URL(audios[0].url);
      if (url.origin !== 'https://ark-acg-ap-southeast-1.tos-ap-southeast-1.volces.com' || url.username || url.password)
        throw speechError('speech_invalid_output', 502);
      const bytes = await readBounded(await this.fetch(url, {
        redirect: 'error', signal: AbortSignal.timeout(30000)
      }), maxBytes);
      if (bytes.toString('ascii',0,4) !== 'RIFF' || bytes.toString('ascii',8,12) !== 'WAVE')
        throw speechError('speech_invalid_output',502);
      const ms = result.usage?.duration_ms;
      return { bytes, providerResponseId: typeof result.id === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(result.id) ? result.id : requestId,
        usage: Number.isSafeInteger(ms) && ms > 0 ? {original_duration: ms / 1000} : {} };
    } catch (error) {
      if (error.name === 'TimeoutError') throw speechError('speech_provider_timeout', 504);
      if (error.code?.startsWith?.('speech_')) throw error;
      throw speechError('speech_provider_outcome_unknown', 502);
    }
  }
}
