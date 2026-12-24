// LLM credentials of the simulator, checked against a fake local HTTP server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server.mjs';
import { readConfig } from '../lib/config.mjs';
import { extract, testConnection } from '../lib/extract.mjs';
import { createIxSimulator } from '../lib/simulator.mjs';
import { createElo, sendViaIxImporter, readObject } from '../lib/elo.mjs';

// The app must never pick up real credentials of the machine running the tests.
for (const name of ['LLM_PROVIDER', 'LLM_MODEL', 'LLM_BASE_URL', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY']) delete process.env[name];

const KEY = 'sk-test-0123456789abcdef';
const file = { name: 'a.xml', base64: Buffer.from('<a/>').toString('base64') };
const chat = (content) => [200, { choices: [{ message: { content } }] }];
const good = chat('{"fields":{"INV_NUMBER":"X-1"},"tables":{}}');

const listen = async (server) => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${server.address().port}`;
};

async function fakeLlm(reply, run) {
  const seen = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    seen.push({ url: request.url, headers: request.headers, body: JSON.parse(Buffer.concat(chunks)) });
    const [status, body] = reply(seen.at(-1));
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  const baseUrl = await listen(server);
  try { await run({ baseUrl, seen, settings: { provider: 'openai', model: 'm', apiKey: KEY, baseUrl } }); } finally { server.close(); }
}

async function withApp(run) {
  const server = createApp({ config: readConfig({}), bridge: {}, elo: {} });
  const url = await listen(server);
  const call = async (route, body, headers = {}) => {
    const r = await fetch(`${url}${route}`, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) } : {});
    const text = await r.text();
    return { status: r.status, text, data: JSON.parse(text) };
  };
  try { await run(call); } finally { server.close(); }
}

test('the web UI can test a connection, save it and extract with the LLM, without ever seeing the key again', async () => {
  await fakeLlm(() => good, async ({ baseUrl, seen }) => {
    await withApp(async (call) => {
      const credentials = { provider: 'openai', model: 'm', baseUrl, apiKey: KEY };
      const tested = await call('/api/sim/test', credentials);
      assert.equal(tested.status, 200, tested.text);
      assert.deepEqual({ ok: tested.data.ok, provider: tested.data.provider, model: tested.data.model }, { ok: true, provider: 'openai', model: 'm' });
      assert.equal(seen[0].headers.authorization, `Bearer ${KEY}`);
      // Testing does not change the stored settings.
      assert.equal((await call('/api/sim')).data.provider, 'rules');

      const saved = await call('/api/sim/config', credentials);
      assert.equal(saved.data.keySet, true);
      const state = await call('/api/sim');
      const extracted = await call('/api/sim/extract', file);
      assert.deepEqual(extracted.data.source, { engine: 'llm', provider: 'openai', model: 'm' });
      assert.deepEqual(extracted.data.analysis.data.analyseresult.fields.INV_NUMBER.alteredBy, ['Simulator (LLM openai m)']);
      // A blank key field keeps the stored key, but only for the same provider and address.
      assert.equal((await call('/api/sim/test', { ...credentials, apiKey: '' })).status, 200);
      const moved = await call('/api/sim/test', { ...credentials, apiKey: '', baseUrl: `${baseUrl}/other` });
      assert.match(moved.data.error, /API key is required/);
      for (const answer of [tested, saved, state, extracted, moved]) assert.doesNotMatch(answer.text, new RegExp(KEY));

      const foreign = await call('/api/sim/test', credentials, { origin: 'http://evil.test' });
      assert.equal(foreign.status, 403);
    });
  });
});

test('bad credentials give a clear error that never holds the key', async () => {
  for (const [status, expected] of [[401, /rejected the API key \(HTTP 401\)/], [403, /rejected the API key/], [404, /base URL and the model/], [429, /rate limit or quota/], [500, /HTTP 500/]]) {
    // The long prefix makes a truncate-then-mask error message cut the key in half.
    await fakeLlm(() => [status, { error: { message: `${'x'.repeat(285)}${KEY}` } }], async ({ settings }) => {
      for (const attempt of [() => testConnection(settings), () => extract(file, settings)]) {
        await assert.rejects(attempt(), (e) => expected.test(e.message) && !e.message.includes(KEY.slice(0, 8)), `${status}`);
      }
    });
  }
  const unsendable = { provider: 'openai', model: 'm', apiKey: `${KEY}\nsecond-line`, baseUrl: 'http://127.0.0.1:1' };
  await assert.rejects(testConnection(unsendable), (e) => /characters that cannot be sent/.test(e.message) && !e.message.includes(KEY));
  const closed = createServer();
  const baseUrl = await listen(closed);
  await new Promise((done) => closed.close(done));
  await assert.rejects(testConnection({ provider: 'openai', model: 'm', apiKey: KEY, baseUrl }), /Could not reach OpenAI/);
  await assert.rejects(testConnection({ provider: 'rules' }), /needs no connection/);
});

test('a bad answer is refused with a clear error', async () => {
  for (const [reply, expected] of [
    [[200, '<html>not an API</html>'], /not JSON.*base URL/],
    [[200, { choices: [] }], /no JSON object/],
    [chat('I cannot help with that.'), /no JSON object/],
    [chat('{"fields": {,}}'), /invalid JSON/],
    [chat('{"answer": 42}'), /none of the requested fields/],
  ]) {
    await fakeLlm(() => reply, async ({ settings }) => {
      await assert.rejects(extract(file, settings), expected);
    });
  }
});

test('the source of a rules result is marked too', async () => {
  const xml = { name: 'a.xml', base64: Buffer.from('<CrossIndustryInvoice/>').toString('base64') };
  const result = await extract(xml);
  assert.deepEqual(result.source, { engine: 'rules', provider: 'rules', model: '' });
  assert.deepEqual(result.analysis.data.analyseresult.fields.INV_NUMBER.alteredBy, ['Simulator (rules)']);
});

test('the Indexserver simulator reports why an analysis failed', async () => {
  await fakeLlm(() => [401, {}], async ({ settings }) => {
    const errors = [];
    const server = createIxSimulator({ delayMs: 1, settings: () => settings, onError: (message) => errors.push(message) });
    const url = await listen(server);
    try {
      const elo = createElo({ eloUrl: `${url}/ix-sim`, eloUser: 'x', eloPassword: 'y' });
      const sent = await sendViaIxImporter(elo, { name: 'a.pdf', base64: Buffer.from('%PDF-1.4').toString('base64') });
      for (let i = 0; i < 200 && !errors.length; i += 1) await new Promise((done) => setTimeout(done, 10));
      assert.match(errors[0], /rejected the API key/);
      assert.equal((await readObject(elo, sent.containerId)).fields.DX_STATUS, 'Dokument kann nicht importiert werden');
    } finally { server.close(); }
  });
});
