import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENDPOINTS, UNAVAILABLE_MESSAGE, classify, createApi, isStaticMode, probeEndpoints, statusKind, statusText, unavailableMessage } from '../public/static-mode.js';
import { labelFromDescribe, readVersionInfo } from '../lib/version.mjs';

// The endpoints the frontend calls today (public/*.js). Every one of them must be either done in the browser or
// refused with a reason that names what it needs; none may fall through to a silent proxy.
const CALLED = [
  '/api/config', '/api/engines', '/api/status', '/api/targets', '/api/target', '/api/target/probe', '/api/browse',
  '/api/vm/power', '/api/elo/connect', '/api/elo/send', '/api/elo/object', '/api/elo/queue', '/api/elo/restart',
  '/api/elo/integration', '/api/send', '/api/watch', '/api/stack', '/api/file', '/api/capture', '/api/captures',
  '/api/samples', '/api/generate', '/api/preview', '/api/open-folder', '/api/logs', '/api/logs/related',
  '/api/license', '/api/license/inspect', '/api/license/install', '/api/restart', '/api/db', '/api/doc',
  '/api/learn/options', '/api/learn/backups', '/api/learn/invoice', '/api/learn/list', '/api/learn/state',
  '/api/learn/teach', '/api/learn/forget', '/api/learn/restore',
  '/api/ocr', '/api/ocr/positions', '/api/ocr/languages', '/api/ocr/samples', '/api/ocr/export', '/api/ocr/direct',
  '/api/finereader/status', '/api/finereader/machine',
  '/api/sim', '/api/sim/config', '/api/sim/models', '/api/sim/prompt', '/api/sim/extract',
  '/api/tours', '/api/tour/start',
];

const utf16 = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
const charStream = [
  '<page no=0 count=3>',
  '<ch idx=0 c=A org=A l=10 t=12, r=30 b=40 />',
  '<ch idx=1 c=B org=B l=32 t=12, r=52 b=40 />',
  '<ch idx=2 c=  org=  l=0 t=0, r=0 b=0 />',
  '</page>',
].join('\r\n');

const settings = { ixUrl: 'http://elo:9090/repository/ix', user: 'Administrator', password: 'elo' };

function fakeIx({ exception = null, stream = utf16(charStream) } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    if (exception) return { ok: true, status: 200, text: async () => JSON.stringify({ exception }) };
    if (String(url).includes('IXServicePortIF')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ result: { recognizeFile: { width: 1240, height: 400, skewAngle: 0, textData: { stream: { url: '/rest/stream/1' } } } } }) };
    }
    return { ok: true, status: 200, arrayBuffer: async () => stream, text: async () => '' };
  };
  return { calls, fetchImpl };
}

test('S3: an option without a backend says it is not available and names what it needs', () => {
  assert.equal(UNAVAILABLE_MESSAGE, 'Not available in this build: it requires a backend or disk access');
  assert.equal(unavailableMessage('the reference invoices are on the server disk'),
    'Not available in this build: it requires a backend or disk access (the reference invoices are on the server disk).');
  assert.equal(classify('/api/ocr/samples').kind, 'unavailable');
  assert.match(classify('/api/ocr/samples').reason, /local backend/);
});

test('S3: every endpoint the frontend calls is either done in the browser or refused with its own reason', () => {
  for (const path of CALLED) {
    const verdict = classify(path);
    assert.ok(['direct', 'unavailable'].includes(verdict.kind), `${path} has no verdict`);
    if (verdict.kind === 'unavailable') {
      assert.notEqual(verdict.reason, 'the local backend', `${path} must name what it needs`);
    }
  }
  // Anything new that nobody classified is refused instead of being proxied by a server that is not there.
  assert.deepEqual(classify('/api/something-new'), { kind: 'unavailable', reason: 'the local backend' });
});

test('S2: OCR with positions runs in the browser against the Indexserver, with Basic auth', async () => {
  const { calls, fetchImpl } = fakeIx();
  const api = createApi({ static: true, fetchImpl, settings: () => settings });
  const result = await api('/api/ocr/positions', { name: 'scan.png', base64: 'AAAA', language: 'German' });
  // Same shape as lib/elo.mjs: only the trailing /ix or /rest is dropped, the repository stays in the base.
  assert.equal(calls[0].url, 'http://elo:9090/repository/rest/IXServicePortIF/processOcr');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.authorization, `Basic ${Buffer.from('Administrator:elo').toString('base64')}`);
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.ocrInfo.recognizeFile.imageData.data, 'AAAA');
  assert.equal(sent.ocrInfo.recognizeFile.imageData.contentType, '.png');
  assert.equal(sent.ocrInfo.recognizeFile.outputFormat, 7);
  assert.deepEqual(sent.ocrInfo.recognizeFile.recognizeLangs, ['German']);
  // The character stream is read from the same host and turned into words with boxes.
  assert.equal(calls[1].url, 'http://elo:9090/rest/stream/1');
  assert.equal(calls[1].headers.authorization, `Basic ${Buffer.from('Administrator:elo').toString('base64')}`);
  assert.equal(result.characters, 2);
  assert.deepEqual(result.words.map((w) => w.text), ['AB']);
  assert.equal(result.width, 1240);
});

test('S2: a refusing Indexserver is reported, and its message is not swallowed', async () => {
  const { fetchImpl } = fakeIx({ exception: { message: 'Wrong password ticket=SECRET' } });
  const api = createApi({ static: true, fetchImpl, settings: () => settings });
  await assert.rejects(() => api('/api/ocr/positions', { name: 'a.png', base64: 'AA' }), /ELO processOcr failed/);
});

test('S2: without the direct connection settings the message says how to set them', async () => {
  const api = createApi({ static: true, fetchImpl: async () => { throw new Error('must not be called'); }, settings: () => ({}) });
  await assert.rejects(() => api('/api/ocr/positions', { name: 'a.png', base64: 'AA' }),
    /Set the ELO Indexserver URL, the user and the password in the Direct connection card/);
});

test('S3: an unavailable endpoint is refused before any request leaves the browser', async () => {
  let touched = 0;
  const api = createApi({ static: true, fetchImpl: async () => { touched += 1; }, settings: () => settings });
  await assert.rejects(() => api('/api/ocr/samples'), (error) => {
    assert.equal(error.message, unavailableMessage('the painted reference invoices are built by the local backend (the PDFs ship with this build)'));
    return true;
  });
  assert.equal(touched, 0);
});

test('S4: with the local backend the same calls go to the same paths as before', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => { calls.push({ url: String(url), init }); return { ok: true, status: 200, json: async () => ({ samples: [] }) }; };
  const api = createApi({ static: false, fetchImpl, settings: () => ({}) });
  assert.deepEqual(await api('/api/ocr/samples'), { samples: [] });
  assert.equal(calls[0].url, '/api/ocr/samples');
  await api('/api/ocr', { name: 'a.pdf', base64: 'AA' });
  assert.equal(calls[1].url, '/api/ocr');
  assert.equal(calls[1].init.method, 'POST');
  assert.equal(calls[1].init.headers['content-type'], 'application/json');
});

test('the static build is recognised by the GitHub Pages host, and can be forced either way', () => {
  assert.equal(isStaticMode({ hostname: 'patchamama.github.io', search: '' }), true);
  assert.equal(isStaticMode({ hostname: 'localhost', search: '' }), false);
  assert.equal(isStaticMode({ hostname: 'patchamama.github.io', search: '?backend=1' }), false);
  assert.equal(isStaticMode({ hostname: 'localhost', search: '?backend=static' }), true);
});

test('S1: the static build holds the files the pages load, vendor included, and no absolute paths', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const site = join(mkdtempSync(join(tmpdir(), 'dx-site-')), 'site');
  execFileSync(process.execPath, [join(root, 'scripts', 'build-static.mjs'), site], { cwd: root, stdio: 'pipe' });
  for (const file of ['index.html', 'app.js', 'static-mode.js', 'ocr-parse.mjs', 'style.css', 'finereader.html', '.nojekyll',
    'vendor/mermaid.js', 'vendor/pdf.mjs', 'vendor/pdf.worker.mjs', 'version.json', 'samples/index.json',
    'docs/docxtractor.es.md', 'docs/workflows.en.md', 'lib/elo.mjs', 'lib/discovery.mjs', 'lib/workflow-docs.mjs']) {
    assert.ok(existsSync(join(site, file)), `${file} is missing from the static build`);
  }
  // GitHub Pages serves this from /docxtractor-lab/: an absolute /app.js would resolve to the domain root.
  for (const page of ['index.html', 'finereader.html']) {
    const html = readFileSync(join(site, page), 'utf8');
    assert.ok(!/(src|href)="\/(?!\/)/.test(html), `${page} must not use absolute paths`);
  }
  // No server code and no data travel to the static build.
  assert.ok(!existsSync(join(site, 'server.mjs')), 'the static build must not contain server.mjs');
  assert.ok(!existsSync(join(site, 'runtime')), 'the static build must not contain runtime data');
});


// A stub Indexserver that records the operations the browser issues, so the whole flow can be checked without ELO.
function stubIx() {
  const ops = [];
  const respond = (op, body) => {
    if (op === 'findFirstSords') {
      if (body.findInfo?.findChildren?.parentId === '1') return { sords: [{ id: '100', name: 'DocXtractor Lab', type: 1 }] };
      if (body.findInfo?.findChildren?.parentId === '100') return { sords: [{ id: '101', name: 'Textreader', type: 1 }] };
      return { sords: [{ id: '900', name: 'Beleg 1', maskName: 'Beleg', parentId: '100', objKeys: [{ name: 'DX_STATUS', data: ['Done'] }, { name: 'DX_DOC_CLASS', data: ['Invoice'] }] }] };
    }
    if (op === 'createSord') return { sord: { name: '', type: 1, path: 'p1', objKeys: [] }, maskNames: [{ id: 1, name: 'Beleg' }] };
    if (op === 'createDoc') return { sord: { name: '', type: 1, path: 'p1', objKeys: [] } };
    if (op === 'checkoutDocMask') return { lines: [{ key: 'DX_STATUS' }, { key: 'OTHER' }], details: { documentMask: true, folderMask: false } };
    if (op === 'findFirstWorkflows') return { workflows: [{ id: 'w1', name: 'Invoice workflow' }] };
    if (op === 'checkoutWorkFlow') return { name: 'Invoice workflow', nodes: [{ name: 'Ocr step', properties: 'processOcr' }], matrix: { assocs: [] } };
    if (op === 'checkinSord') return '777';
    if (op === 'checkinDocBegin') return { docs: [{ url: 'http://elo:9090/rest/dm/1' }] };
    if (op === 'checkinDocEnd') return { objId: '888' };
    if (op === 'checkoutDoc') return { document: { docs: [{ fulltextContent: { url: '/rest/ft/1', size: 13 } }] } };
    if (op === 'checkoutSord') return { sord: { id: '777', guid: 'g', name: 'Beleg 1', maskName: 'Beleg', type: 1, parentId: '100', objKeys: [{ name: 'DX_STATUS', data: [''] }] } };
    return {};
  };
  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    if (target.includes('/IXServicePortIF/')) {
      const op = target.split('/IXServicePortIF/')[1];
      const body = JSON.parse(init.body ?? '{}');
      ops.push({ op, body, headers: init.headers ?? {} });
      return { ok: true, status: 200, text: async () => JSON.stringify({ result: respond(op, body) }) };
    }
    if (target.includes('/rest/dm/')) {
      ops.push({ op: 'upload', body: init.body, headers: init.headers ?? {} });
      return { ok: true, status: 200, text: async () => 'uploaded' };
    }
    if (target.includes('/rest/ft/')) {
      ops.push({ op: 'fulltext' });
      return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('Hello invoice', 'utf8') };
    }
    throw new Error(`unexpected request to ${target}`);
  };
  return { ops, api: createApi({ static: true, fetchImpl, settings: () => ({ ...settings, parentId: '1' }) }) };
}

test('S2: sending a document to the Textreader archives it, waits for the full text and returns it', async () => {
  const { ops, api } = stubIx();
  const result = await api('/api/ocr', { name: 'scan.pdf', base64: Buffer.from('%PDF-1.4').toString('base64') });
  assert.equal(result.documentId, '888');
  assert.equal(result.text, 'Hello invoice');
  assert.deepEqual(ops.map((o) => o.op), ['findFirstSords', 'findFirstSords', 'createDoc', 'checkinDocBegin', 'upload', 'checkinDocEnd', 'checkoutDoc', 'fulltext']);
  const upload = ops.find((o) => o.op === 'upload');
  assert.equal(upload.headers['content-type'], 'application/octet-stream');
  assert.equal(Buffer.from(upload.body).toString('utf8'), '%PDF-1.4');
  // The document is created inside DocXtractor Lab / Textreader, never elsewhere.
  assert.equal(ops.find((o) => o.op === 'createDoc').body.parentId, '101');
  assert.ok(Array.isArray(result.trace) && result.trace.some((t) => t.operation === 'checkinDocBegin'));
});

test('S2: sending through the IX importer sets the DATEV map value and DX_STATUS last', async () => {
  const { ops, api } = stubIx();
  const sent = await api('/api/elo/send', { name: 'invoice.pdf', base64: Buffer.from('%PDF-1.4').toString('base64'), docType: 'OUTGOING' });
  assert.equal(sent.containerId, '777');
  assert.equal(sent.documentId, '888');
  const names = ops.map((o) => o.op);
  // One lookup finds the lab folder; the container itself is created inside it (lib/elo.mjs does the same).
  assert.deepEqual(names, ['findFirstSords', 'createSord', 'checkinSord', 'createDoc', 'checkinDocBegin', 'upload', 'checkinDocEnd', 'checkinMap', 'checkoutSord', 'checkinSord']);
  assert.deepEqual(ops.find((o) => o.op === 'checkinMap').body.data, [{ key: 'ACCOUNTING_DATEV_DOCTYPE', value: 'OUTGOING' }]);
  // DX_STATUS = Start travels in the last checkinSord, after the file and the map value are in place.
  const last = ops.at(-1).body.sord;
  assert.deepEqual(last.objKeys.find((k) => k.name === 'DX_STATUS').data, ['Start']);
});

test('S2: objects are listed by mask and one object is read by id', async () => {
  const { api } = stubIx();
  const { objects } = await api('/api/elo/queue?mask=Beleg');
  assert.deepEqual(objects, [{ id: '900', name: 'Beleg 1', mask: 'Beleg', parentId: '100', status: 'Done', docClass: 'Invoice' }]);
  const object = await api('/api/elo/object?id=777');
  assert.equal(object.id, '777');
  assert.equal(object.mask, 'Beleg');
  assert.deepEqual(object.fields, { DX_STATUS: '' });
});

test('S2: the static build ships the sample invoices so the page can send them', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const site = join(mkdtempSync(join(tmpdir(), 'dx-samples-')), 'site');
  execFileSync(process.execPath, [join(root, 'scripts', 'build-static.mjs'), site], { cwd: root, stdio: 'pipe' });
  const manifest = JSON.parse(readFileSync(join(site, 'samples', 'index.json'), 'utf8'));
  assert.equal(manifest.length, 5);
  for (const entry of manifest) {
    assert.match(entry.file, /^case-\d_.*\.pdf$/);
    assert.ok(existsSync(join(site, 'samples', entry.file)), `${entry.file} is missing from the static build`);
  }
});


const answers = (payload) => async () => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });

test('S3: the probe tells an answering Indexserver and Textreader apart from each failure', async () => {
  const both = await probeEndpoints(settings, answers({ result: { languages: ['German', 'English', 'Spanish'] } }));
  assert.equal(both.ix.state, 'ok');
  assert.equal(both.textreader.state, 'ok');
  assert.equal(both.textreader.detail, '3 OCR languages');

  // The host, the credentials and the REST path are fine: the OCR operation is what failed.
  const failed = await probeEndpoints(settings, answers({ exception: { message: 'The Textreader is not available' } }));
  assert.equal(failed.ix.state, 'ok');
  assert.equal(failed.textreader.state, 'failed');
  assert.match(failed.textreader.detail, /Textreader is not available/);

  // Nothing answered at all: no host, no CORS, no path.
  const down = await probeEndpoints(settings, async () => { throw new TypeError('Failed to fetch'); });
  assert.equal(down.ix.state, 'unreachable');
  assert.match(down.ix.detail, /Failed to fetch/);
  assert.equal(down.textreader.state, 'unknown');

  // Without the settings nothing is requested at all.
  let touched = 0;
  const none = await probeEndpoints({}, async () => { touched += 1; });
  assert.equal(none.ix.state, 'unconfigured');
  assert.equal(none.textreader.state, 'unconfigured');
  assert.equal(touched, 0);

  // The document manager and the streams are URLs the Indexserver hands out for each job, never probed.
  for (const verdict of [both, failed, down]) {
    assert.equal(verdict.upload.state, 'derived');
    assert.equal(verdict.stream.state, 'derived');
  }
});

test('S1/S2: only the Indexserver URL is typed, and every endpoint says what it is for', () => {
  assert.deepEqual(ENDPOINTS.map((e) => e.id), ['ix', 'textreader', 'upload', 'stream']);
  const ix = ENDPOINTS.find((e) => e.id === 'ix');
  assert.equal(ix.setting, 'ixUrl');
  for (const operation of ['processOcr', 'checkoutSord', 'createDoc', 'checkinDocEnd', 'checkinSord', 'checkinMap', 'findFirstSords']) {
    assert.match(ix.used, new RegExp(operation), `the Indexserver row must name ${operation}`);
  }
  assert.ok(ENDPOINTS.filter((e) => e.id !== 'ix').every((e) => !e.setting), 'only the Indexserver URL can be typed');
  assert.match(ENDPOINTS.find((e) => e.id === 'textreader').label, /through the Indexserver/);
});

test('S3: every endpoint state reads as a sentence, with its reason', () => {
  assert.equal(statusText({ state: 'ok', ms: 12 }), 'answers in 12 ms');
  assert.equal(statusText({ state: 'ok', detail: '47 OCR languages' }), 'answers (47 OCR languages)');
  assert.match(statusText({ state: 'failed', detail: 'boom' }), /the Indexserver answers, this one failed: boom/);
  assert.match(statusText({ state: 'unreachable', detail: 'Failed to fetch' }), /no answer: Failed to fetch/);
  assert.equal(statusText({ state: 'unconfigured' }), 'not configured');
  assert.equal(statusText(), 'not checked yet');
  assert.deepEqual([statusKind({ state: 'ok' }), statusKind({ state: 'failed' }), statusKind({ state: 'unreachable' }), statusKind({ state: 'derived' })], ['ok', 'warn', 'bad', 'hint']);
});


test('S1: the guide and the workflow diagrams are read from the files shipped with the build', async () => {
  const requested = [];
  const api = createApi({
    static: true,
    fetchImpl: async (url) => { requested.push(String(url)); return { ok: true, status: 200, text: async () => `# ${String(url)}` }; },
    settings: () => settings,
  });
  assert.deepEqual(await api('/api/doc?lang=es&doc=workflows'), { lang: 'es', markdown: '# docs/workflows.es.md' });
  // Unknown languages and documents fall back the same way the server does.
  assert.deepEqual(await api('/api/doc?lang=fr&doc=other'), { lang: 'en', markdown: '# docs/docxtractor.en.md' });
  assert.deepEqual(requested, ['docs/workflows.es.md', 'docs/docxtractor.en.md']);

  const missing = createApi({ static: true, fetchImpl: async () => ({ ok: false, status: 404, text: async () => '' }), settings: () => settings });
  await assert.rejects(() => missing('/api/doc?doc=workflows'), /is not in this build \(HTTP 404\)/);
});

test('S1: the Workflows tab scans the repository from the browser with the same module as the server', async () => {
  const { ops, api } = stubIx();
  const scan = await api('/api/elo/integration');
  assert.deepEqual(ops.map((o) => o.op).slice(0, 4), ['createSord', 'checkoutDocMask', 'findFirstWorkflows', 'checkoutWorkFlow']);
  assert.deepEqual(scan.scanned, { forms: 1, workflowTemplates: 1, buttons: 0 });
  assert.deepEqual(scan.forms, [{ id: 1, name: 'Beleg', fields: ['DX_STATUS'], forDocuments: true, forFolders: false }]);
  assert.equal(scan.workflows[0].name, 'Invoice workflow');
  assert.deepEqual(scan.workflows[0].dxNodes.map((n) => n.role), ['OCR']);
  assert.ok(scan.workflows[0].diagram.length > 0, 'the diagram must be built in the browser');
});

test('S1: the Exchange stack request (id, file names, import.xml) is built in the browser', async () => {
  let touched = 0;
  const api = createApi({ static: true, fetchImpl: async () => { touched += 1; throw new Error('no request expected'); }, settings: () => settings });
  const { stacks } = await api('/api/preview', {
    files: [{ name: 'a.pdf', base64: 'AAAA' }, { name: 'b.png', base64: 'BBBB' }],
    mode: 'one-per-file', subsystem: 'Invoice', category: 'Invoice', priority: '3',
  });
  assert.equal(stacks.length, 2);
  assert.match(stacks[0].stackId, /^LAB_\d{8}T\d{6}_0$|^LAB_\d{14,17}_0$/);
  // The bytes stay in the page: only the names travel in the answer.
  assert.deepEqual(stacks[0].files, [{ name: '0000.pdf', originalName: 'a.pdf' }]);
  assert.match(stacks[0].importXml, /<STACK Category="Invoice" LocationType="File" Priority="3" StackID="LAB_/);
  assert.match(stacks[0].importXml, /LocationID="0000\.pdf"/);
  const batch = await api('/api/preview', { files: [{ name: 'a.pdf', base64: '' }, { name: 'b.pdf', base64: '' }], mode: 'batch', subsystem: 'Invoice', category: 'Rechnung' });
  assert.equal(batch.stacks.length, 1);
  assert.deepEqual(batch.stacks[0].files.map((f) => f.name), ['0000.pdf', '0001.pdf']);
  assert.equal(touched, 0, 'building the request must not touch the network');
});

test('S1: the SQL endpoints explain that a browser cannot open a SQL connection', () => {
  assert.equal(classify('/api/preview').kind, 'direct');
  assert.match(classify('/api/db').reason, /Transact-SQL/);
  assert.match(classify('/api/learn/list').reason, /SQL Server/);
  assert.match(classify('/api/learn/backups').reason, /server disk/);
});

test('S1: the version shown is derived from git, so it is never stale', () => {
  assert.deepEqual(labelFromDescribe('v0.9.0', '9.9.9'), { version: '0.9.0', base: '0.9.0', commitsAhead: 0, commit: '' });
  assert.deepEqual(labelFromDescribe('v0.9.0-3-g19a418c', '9.9.9'), { version: '0.9.0+3', base: '0.9.0', commitsAhead: 3, commit: '19a418c' });
  // A checkout with no tag, and a directory with no git at all, both fall back to package.json.
  assert.equal(labelFromDescribe('19a418c', '1.2.3').version, '1.2.3');
  assert.equal(labelFromDescribe('', '1.2.3').version, '1.2.3');

  const root = fileURLToPath(new URL('..', import.meta.url));
  const site = join(mkdtempSync(join(tmpdir(), 'dx-version-')), 'site');
  execFileSync(process.execPath, [join(root, 'scripts', 'build-static.mjs'), site], { cwd: root, stdio: 'pipe' });
  const written = JSON.parse(readFileSync(join(site, 'version.json'), 'utf8'));
  assert.equal(written.version, readVersionInfo(root).version, 'the build must write the version it derived');
  assert.match(written.version, /^\d+\.\d+\.\d+(\+\d+)?$/);
  assert.ok(written.builtAt, 'the build records when it ran');
});
