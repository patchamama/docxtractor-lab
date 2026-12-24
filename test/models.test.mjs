import test from 'node:test';
import assert from 'node:assert/strict';
import { listModels } from '../lib/models.mjs';
import { extract } from '../lib/extract.mjs';

const json = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });

test('ollama models come with their vision (OCR) capability, those first', async () => {
  const fetchImpl = async (url, options) => {
    if (url.endsWith('/api/tags')) return json({ models: [{ name: 'text-only:7b' }, { name: 'embed:1' }, { name: 'eyes:12b' }] });
    const { model } = JSON.parse(options.body);
    return json({ capabilities: { 'text-only:7b': ['completion'], 'embed:1': ['embedding'], 'eyes:12b': ['completion', 'vision'] }[model] });
  };
  const models = await listModels({ provider: 'ollama', baseUrl: 'http://host.docker.internal:11434' }, fetchImpl);
  assert.deepEqual(models, [{ id: 'eyes:12b', vision: true }, { id: 'text-only:7b', vision: false }]);
});

test('OpenAI and Anthropic models are listed with the key of that provider', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => { seen.push([url, options.headers]); return json({ data: [{ id: 'm-b' }, { id: 'm-a' }, { id: 'text-embedding-3' }, { id: 'whisper-1' }] }); };
  assert.deepEqual((await listModels({ provider: 'openai', apiKey: 'sk-1' }, fetchImpl)).map((m) => m.id), ['m-a', 'm-b']);
  await listModels({ provider: 'anthropic', apiKey: 'ak-1' }, fetchImpl);
  assert.equal(seen[0][0], 'https://api.openai.com/v1/models');
  assert.equal(seen[0][1].authorization, 'Bearer sk-1');
  assert.match(seen[1][0], /^https:\/\/api\.anthropic\.com\/v1\/models/);
  assert.equal(seen[1][1]['x-api-key'], 'ak-1');
  await assert.rejects(listModels({ provider: 'openai' }, fetchImpl), /API key/);
});

test('a refusal of the provider is reported without the key', async () => {
  const fetchImpl = async () => json({ error: 'bad key sk-secret' }, 401);
  await assert.rejects(listModels({ provider: 'openai', apiKey: 'sk-secret' }, fetchImpl), (e) => /HTTP 401/.test(e.message) && !e.message.includes('sk-secret'));
});

test('page images are sent to the model for OCR', async () => {
  let body;
  const fetchImpl = async (url, options) => { body = JSON.parse(options.body); return json({ message: { content: '{"fields":{"INV_NUMBER":"1"},"tables":{}}' } }); };
  await extract({ name: 'scan.pdf', base64: Buffer.from('%PDF-1.4').toString('base64'), images: ['aW1hZ2U='] }, { provider: 'ollama', model: 'eyes:12b' }, {}, fetchImpl);
  assert.deepEqual(body.messages[1].images, ['aW1hZ2U=']);
});
