// The models a provider offers, so that one can be chosen instead of typing its name.
import { PROVIDERS } from './extract.mjs';

// Models of the OpenAI list that cannot read a document.
const NOT_CHAT = /embedding|whisper|tts|dall-e|moderation|transcribe|realtime|audio|image/i;

export async function listModels({ provider, baseUrl, apiKey }, fetchImpl = fetch) {
  const info = PROVIDERS[provider];
  if (!info?.baseUrl) return [];
  if (info.needsKey && !apiKey) throw new Error(`An API key is required to list the ${info.label} models`);
  const base = String(baseUrl || info.baseUrl).replace(/\/+$/, '');
  const headers = provider === 'anthropic' ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' } : provider === 'openai' ? { authorization: `Bearer ${apiKey}` } : {};
  const call = async (path, body) => {
    const response = await fetchImpl(`${base}${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000), redirect: 'error' });
    const text = await response.text();
    if (!response.ok) throw new Error(`${info.label} answered HTTP ${response.status}: ${text.slice(0, 300).split(apiKey || '\u0000').join('***')}`);
    return JSON.parse(text);
  };

  if (provider === 'ollama') {
    const { models = [] } = await call('/api/tags');
    const all = await Promise.all(models.map(async ({ name }) => {
      // Older Ollama versions report no capabilities: the model is listed without the OCR mark.
      const { capabilities } = await call('/api/show', { model: name }).catch(() => ({}));
      return { id: name, vision: Boolean(capabilities?.includes('vision')), embedding: Boolean(capabilities && !capabilities.includes('completion')) };
    }));
    return all.filter((m) => !m.embedding).map(({ id, vision }) => ({ id, vision })).sort((a, b) => b.vision - a.vision || a.id.localeCompare(b.id));
  }
  const { data = [] } = await call(provider === 'anthropic' ? '/v1/models?limit=1000' : '/v1/models');
  return data.map((m) => m.id).filter((id) => provider !== 'openai' || !NOT_CHAT.test(id)).sort().map((id) => ({ id, vision: true }));
}
