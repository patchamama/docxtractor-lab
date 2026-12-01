import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { buildImportXml, planStacks, safeFileName, describeState } from '../lib/stack.mjs';
import { parseAnalysisJson, flattenExportXml, decodeText } from '../lib/results.mjs';
import { shorten, createElo, sendViaIxImporter, onConfiguredHost } from '../lib/elo.mjs';
import { asciiJson } from '../lib/vm.mjs';
import { publicConfig, readConfig } from '../lib/config.mjs';
import { createApp } from '../server.mjs';
import { renderMarkdown, highlight } from '../public/markdown.js';

const files = [{ name: 'a b.PDF', base64: 'AA==' }, { name: 'c.tif', base64: 'AA==' }];

test('import.xml escapes values and clamps the priority', () => {
  const xml = buildImportXml({ stackId: 'S', subsystem: 'Invoice', category: 'A"<&', priority: 99, fileNames: ['0000.pdf'] });
  assert.match(xml, /Category="A&quot;&lt;&amp;"/);
  assert.match(xml, /Priority="9"/);
  assert.match(xml, /<IMAGE DocID="0" ImageID="0" LocationID="0000.pdf"\/>/);
});

test('planStacks makes one stack per invoice, or one batch with distinct documents', () => {
  const options = { subsystem: 'Invoice', category: 'Invoice', now: new Date('2026-01-02T03:04:05.006Z') };
  const separate = planStacks(files, options);
  assert.deepEqual(separate.map((s) => s.stackId), ['LAB_20260102030405006_0', 'LAB_20260102030405006_1']);
  const batch = planStacks(files, { ...options, mode: 'batch' });
  assert.equal(batch.length, 1);
  assert.deepEqual(batch[0].files.map((f) => f.name), ['0000.pdf', '0001.tif']);
  assert.match(batch[0].importXml, /DocID="1" ImageID="1" LocationID="0001.tif"/);
});

test('unsupported file types are rejected', () => {
  assert.throws(() => safeFileName('evil.exe', 0), /Unsupported/);
  assert.throws(() => planStacks([], { subsystem: 'Invoice', category: 'Invoice' }), /No files/);
});

test('trigger files map to flow phases', () => {
  assert.equal(describeState([{ state: 'sf_import_start' }]).phase, 'waiting-for-importer');
  assert.equal(describeState([{ state: 'sf_import_finished' }]).done, false);
  assert.equal(describeState([{ state: 'sf_import_finished' }], [{ name: 'lab_analysis_1.json' }]).phase, 'analysed');
  assert.equal(describeState([{ state: 'sf_import_reading_error' }]).phase, 'import-error');
  assert.equal(describeState([{ state: 'sf_export_finished' }]).phase, 'exported');
});

test('analysis JSON keeps fields and drops the empty first table row', () => {
  const text = JSON.stringify({ data: { analyseresult: {
    state: 'ANALYSER',
    fields: { X: { name: 'X', value: 1.5, verified: true, geo: {}, alteredBy: ['System'] } },
    tables: { T: { name: 'T', columns: ['C'], rows: [null, { fields: { C: { value: 'v' } } }] } },
  } } });
  const parsed = parseAnalysisJson(text);
  assert.equal(parsed.fields[0].value, 1.5);
  assert.equal(parsed.fields[0].geo, null);
  assert.deepEqual(parsed.tables[0].rows, [['v']]);
  assert.equal(parsed.meta.state, 'ANALYSER');
});

test('export XML becomes name/value rows and Latin-1 is decoded', () => {
  const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><A><FIELD Name="VE_CITY" Value="München &amp; Co"/></A>';
  const decoded = decodeText(Buffer.from(xml, 'latin1').toString('base64'));
  assert.equal(flattenExportXml(decoded)[0].value, 'München & Co');
});

test('traces hide tickets, passwords and long payloads', () => {
  const result = shorten({ ci: { ticket: 'abc' }, userPwd: 'x', password: 'y', url: 'http://h/u?ticket=SECRET&a=1', data: 'z'.repeat(500) });
  assert.doesNotMatch(JSON.stringify(result), /abc|SECRET|zzzz|"y"/);
});

test('ELO errors do not leak session tickets', async () => {
  const elo = createElo({ eloUrl: 'http://elo/ix-x', eloUser: 'u', eloPassword: 'p' },
    async () => new Response(JSON.stringify({ exception: '[TICKET:ABC123]boom' })));
  await assert.rejects(elo.call('x', {}), (error) => !error.message.includes('ABC123') && error.message.includes('boom'));
});

test('IX importer channel uploads raw bytes and sets DX_STATUS last', async () => {
  const calls = [];
  const results = {
    findFirstSords: { sords: [{ name: 'DocXtractor Lab', id: 7 }] },
    createSord: { sord: { objKeys: [] } }, checkinSord: 55, createDoc: { sord: {} },
    checkinDocBegin: { docs: [{ url: 'http://internal-name/ix-x/ix?cmd=upload&ticket=T' }] },
    checkinDocEnd: { objId: '56' }, checkinMap: 0,
    checkoutSord: { sord: { objKeys: [{ name: 'DX_STATUS', data: [] }] } },
  };
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.includes('cmd=upload')) {
      calls.push({ op: 'upload', host: new URL(href).host, body: init.body, type: init.headers['content-type'] });
      return new Response('result');
    }
    const op = href.split('/').pop();
    calls.push({ op, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ result: results[op] }));
  };
  const elo = createElo({ eloUrl: 'http://elo:9090/ix-x', eloUser: 'u', eloPassword: 'p' }, fakeFetch);
  const original = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    await sendViaIxImporter(elo, { name: 'a.pdf', base64: Buffer.from('%PDF-1').toString('base64') });
  } finally {
    globalThis.fetch = original;
  }
  const upload = calls.find((c) => c.op === 'upload');
  assert.equal(upload.body.toString(), '%PDF-1');
  assert.equal(upload.type, 'application/octet-stream');
  assert.equal(upload.host, 'elo:9090');
  const order = calls.map((c) => c.op);
  assert.ok(order.indexOf('checkinMap') > order.indexOf('checkinDocEnd'));
  assert.equal(order.at(-1), 'checkinSord');
  assert.deepEqual(calls.at(-1).body.sord.objKeys[0].data, ['Start']);
});

test('bridge requests are pure ASCII and round-trip', () => {
  const encoded = asciiJson({ name: 'Göppingen' });
  assert.doesNotMatch(encoded, /[^\x20-\x7e]/);
  assert.equal(JSON.parse(encoded).name, 'Göppingen');
});

test('the public configuration contains no secrets', () => {
  const text = JSON.stringify(publicConfig(readConfig({ VM_USER: 'u', VM_PASSWORD: 'vm-secret', ELO_PASSWORD: 'elo-secret', DB_PASSWORD: 'db-secret' })));
  assert.doesNotMatch(text, /secret/);
});

test('markdown escapes HTML and keeps diagrams', () => {
  const html = renderMarkdown('# <img src=x onerror=1>\n\n```mermaid\nflowchart LR\n A-->B\n```\n\n| a |\n|---|\n| `<b>` |');
  assert.doesNotMatch(html, /<img|<b>/);
  assert.match(html, /class="mermaid"/);
  assert.match(html, /<table>/);
  assert.match(highlight('{"a": 1}', 'json'), /t-key/);
});

function get(port, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ port, path, method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function withApp(bridge, run, config = {}) {
  const server = createApp({ config: { ...readConfig({}), ...config }, bridge, elo: {} });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(server.address().port);
  } finally {
    server.close();
  }
}

test('foreign Host and Origin headers are refused before any action runs', async () => {
  let ran = 0;
  await withApp({ run: async () => { ran += 1; return {}; } }, async (port) => {
    assert.equal((await get(port, '/api/status', { headers: { host: `evil.test:${port}` } })).status, 403);
    assert.equal((await get(port, '/api/restart', { method: 'POST', headers: { host: `127.0.0.1:${port}`, origin: 'http://evil.test', 'content-type': 'application/json' }, body: '{"confirm":"RESTART"}' })).status, 403);
  });
  assert.equal(ran, 0);
});

test('send is refused when CoordinatorKernel is stopped; risky actions need confirmation', async () => {
  const actions = [];
  const bridge = { run: async (action) => { actions.push(action); return { services: [{ name: 'smartFIX CoordinatorKernel', status: 'Stopped' }] }; } };
  await withApp(bridge, async (port) => {
    const post = (path, body) => get(port, path, { method: 'POST', headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const send = await post('/api/send', { files, subsystem: 'Invoice', category: 'Invoice' });
    assert.equal(send.status, 409);
    assert.equal((await post('/api/license/install', { base64: 'AA==' })).status, 400);
    assert.equal((await post('/api/restart', {})).status, 400);
  });
  assert.deepEqual(actions, ['status']);
});

test('the stored database password is not sent to another server or user', async () => {
  const sent = [];
  await withApp({ run: async (action, args) => { sent.push(args); return {}; } }, async (port) => {
    const post = (body) => get(port, '/api/db', { method: 'POST', headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    await post({});
    await post({ server: 'attacker' });
    await post({ user: 'someone-else' });
  }, { dbServer: 'SRV01', dbUser: 'reader', dbPassword: 'stored' });
  assert.deepEqual(sent.map((a) => a.password), ['stored', '', '']);
});

test('install and restart are bound to the host the user checked', async () => {
  const actions = [];
  await withApp({ run: async (action) => { actions.push(action); return action === 'browse' ? { marker: true, path: 'D:\\Other' } : {}; } }, async (port) => {
    const headers = { host: `127.0.0.1:${port}`, 'content-type': 'application/json' };
    const post = (path, body) => get(port, path, { method: 'POST', headers, body: JSON.stringify(body) });
    const checked = JSON.parse((await get(port, '/api/license', { headers })).body).hostId;
    await post('/api/target', { type: 'vm', name: 'another-vm', dxRoot: 'D:\\Other' });
    assert.equal((await post('/api/license/install', { confirm: 'INSTALL', hostId: checked })).status, 409);
    assert.equal((await post('/api/restart', { confirm: 'RESTART', hostId: checked })).status, 409);
  });
  assert.deepEqual(actions, ['license', 'browse']);
});

test('same-site requests from other local ports are refused', async () => {
  await withApp({ run: async () => ({}) }, async (port) => {
    const answer = await get(port, '/api/status', { headers: { host: `127.0.0.1:${port}`, 'sec-fetch-site': 'same-site' } });
    assert.equal(answer.status, 403);
  });
});

test('server-issued URLs cannot move credentials to another host', () => {
  for (const issued of ['http://x//evil.test/a?b=1', 'http://evil.test:81/ix?cmd=upload']) {
    assert.equal(onConfiguredHost(issued, 'http://elo:9090/ix-x').host, 'elo:9090');
  }
});
