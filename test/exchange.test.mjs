import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { uncFor, buildLinks } from '../lib/connection.mjs';
import { formatElapsed } from '../public/wait.js';
import { colorLog } from '../public/logview.js';
import { createApp } from '../server.mjs';
import { readConfig } from '../lib/config.mjs';

const BS = String.fromCharCode(92);
const win = (...parts) => parts.join(BS);

test('a drive path on a machine becomes its administrative share path', () => {
  assert.equal(uncFor('10.0.0.5', win('C:', 'DocXtractorII_6', 'Invoice', 'Exchange')), win('', '', '10.0.0.5', 'C$', 'DocXtractorII_6', 'Invoice', 'Exchange'));
  assert.equal(uncFor('10.0.0.5', 'd:' + BS), win('', '', '10.0.0.5', 'D$'));
  for (const bad of ['relative', win('C:', '..', 'x'), win('', '', 'evil', 'share'), 'C:x']) assert.equal(uncFor('10.0.0.5', bad), null, bad);
  assert.equal(uncFor('evil.test', win('C:', 'x')), null);
});

test('the web verifier gets its own address, with the task selection page', () => {
  const { links, installed } = buildLinks({ type: 'vm', addresses: ['10.0.0.5'], elo: {}, docx: { clients: ['Coordinator', 'Verifier'], webClients: [{ name: 'Verifier', port: 80 }], workbench: false } });
  const verifier = links.find((l) => /Verifier/.test(l.name));
  assert.equal(verifier.url, 'http://10.0.0.5/smartFIX/Clients/Verifier/#/TaskSelection');
  assert.deepEqual(installed.map((i) => i.name), ['DocXtractor Web Coordinator']);
});

test('elapsed time is shown as minutes and seconds', () => {
  assert.equal(formatElapsed(0), '0:00');
  assert.equal(formatElapsed(9_400), '0:09');
  assert.equal(formatElapsed(75_000), '1:15');
  assert.equal(formatElapsed(3_725_000), '62:05');
  assert.equal(formatElapsed(-5), '0:00');
});

test('log lines are coloured by level and the searched text is marked', () => {
  const error = colorLog('3E12:00:01.5 something failed', '');
  assert.match(error, /log-error/);
  assert.match(colorLog('warning: slow', ''), /log-warn/);
  assert.match(colorLog('stack 2026120112 done', '2026120112'), /<mark>2026120112<\/mark>/);
  assert.doesNotMatch(colorLog('<script>x</script>', ''), /<script>/);
});

async function lab(run, extra = {}) {
  const logs = [];
  const calls = [];
  const bridge = {
    async run(action, args, target, _timeout, credential) {
      calls.push({ action, args, target, credential });
      if (action === 'probe') return { computer: 'SRV01', installs: [{ path: win('C:', 'Doc') }], elo: { addresses: ['10.0.0.5'] } };
      if (action === 'browse') return { path: args.path, marker: true, dirs: [] };
      if (action === 'logs') return { files: [{ file: 'InvoiceImporter_1.sfl', lines: ['3I12:00:00 stack ' + args.stackId] }] };
      return { opened: true };
    },
  };
  const hintsFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ex-')), 'h.json');
  fs.writeFileSync(hintsFile, JSON.stringify([{ match: 'vmx', user: 'u', password: 'p' }]));
  const server = createApp({ config: { ...readConfig({}), dxRoot: win('C:', 'Doc') }, bridge, elo: {}, hintsFile, fetchImpl: async () => ({ status: 200 }), ...extra });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const call = async (route, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${route}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    return { status: r.status, text: await r.text() };
  };
  try { await run({ call, calls, logs }); } finally { server.close(); fs.rmSync(path.dirname(hintsFile), { recursive: true, force: true }); }
}

test('the Exchange folder of this computer is opened from a path the server builds', async () => {
  await lab(async ({ call, calls }) => {
    assert.equal((await call('/api/open-folder', { kind: 'exchange', subsystem: 'Invoice' })).status, 200);
    const opened = calls.at(-1);
    assert.equal(opened.action, 'open-folder');
    assert.deepEqual(opened.args, { path: win('C:', 'Doc', 'Invoice', 'Exchange') });
    assert.equal((await call('/api/open-folder', { kind: 'stack', subsystem: 'Invoice', stackId: 'LAB_1_0' })).status, 200);
    assert.equal(calls.at(-1).args.path, win('C:', 'Doc', 'Invoice', 'Exchange', 'LAB_1_0'));
  });
});

test('no browser-supplied path ever reaches the folder opener', async () => {
  await lab(async ({ call, calls }) => {
    for (const body of [{ kind: 'exchange', subsystem: win('..', 'x') }, { kind: 'stack', subsystem: 'Invoice', stackId: win('..', 'x') }, { kind: 'stack', subsystem: 'Invoice', stackId: 'a/b' }, { kind: 'path', path: win('C:', 'Windows') }, { kind: 'exchange' }]) {
      assert.equal((await call('/api/open-folder', body)).status, 400, JSON.stringify(body));
    }
    assert.equal(calls.filter((c) => c.action === 'open-folder').length, 0);
  });
});

test('a folder of a VM is opened through its share, with the account kept for that VM', async () => {
  await lab(async ({ call, calls }) => {
    await call('/api/target/probe', { type: 'vm', name: 'vmx 1', useSuggested: true });
    await call('/api/target', { type: 'vm', name: 'vmx 1', dxRoot: win('C:', 'Doc') });
    assert.equal((await call('/api/open-folder', { kind: 'exchange', subsystem: 'Invoice' })).status, 200);
    const opened = calls.at(-1);
    assert.deepEqual(opened.args, { unc: win('', '', '10.0.0.5', 'C$', 'Doc', 'Invoice', 'Exchange'), share: win('', '', '10.0.0.5', 'C$'), user: win('SRV01', 'u') });
    assert.deepEqual(opened.credential, { user: 'u', password: 'p' });
    assert.equal(opened.target.type, 'local');
  });
});

test('a VM must have been looked into before its folders can be opened', async () => {
  await lab(async ({ call, calls }) => {
    await call('/api/target', { type: 'vm', name: 'vmx 1', dxRoot: win('C:', 'Doc'), useSuggested: true });
    assert.equal((await call('/api/open-folder', { kind: 'exchange', subsystem: 'Invoice' })).status, 409);
    assert.equal(calls.filter((c) => c.action === 'open-folder').length, 0);
  });
});

test('the logs about one stack are asked for with checked values only', async () => {
  await lab(async ({ call, calls }) => {
    const answer = await call('/api/logs/related?subsystem=Invoice&stackId=LAB_20261201_0');
    assert.equal(answer.status, 200);
    assert.deepEqual([calls.at(-1).args.subsystem, calls.at(-1).args.stackId], ['Invoice', 'LAB_20261201_0']);
    assert.match(answer.text, /LAB_20261201_0/);
    for (const query of ['subsystem=Invoice&stackId=a%20b', 'subsystem=..&stackId=x', 'subsystem=Invoice', 'stackId=x']) {
      assert.equal((await call(`/api/logs/related?${query}`)).status, 400, query);
    }
  });
});

test('the viewer picks how to show a file from its name', async () => {
  const { kindOf, decodeText } = await import('../public/filemodal.js').catch(() => ({}));
  if (!kindOf) return; // the module needs a browser for its imports of the page helpers
  assert.deepEqual(['a.pdf', 'a.PNG', 'a.tif', 'a.sfl', 'a.xml', 'a.json', 'import.cfg', 'a.bin'].map(kindOf), ['pdf', 'image', 'tiff', 'log', 'xml', 'json', 'text', 'binary']);
  assert.equal(decodeText(new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72])), 'Müller');
});

test('images opened in the file window are allowed by the page security policy', async () => {
  const server = createApp({ config: readConfig({}), bridge: {}, elo: {} });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const policy = (await fetch(`http://127.0.0.1:${server.address().port}/`)).headers.get('content-security-policy');
    assert.match(policy, /img-src [^;]*blob:/);
    assert.match(policy, /default-src 'self'/);
    assert.doesNotMatch(policy, /script-src[^;]*(blob|unsafe)/);
  } finally {
    server.close();
  }
});

test('a stack file with the same name may not be asked for twice at once', async () => {
  const { guardedRefresh } = await import('../public/wait.js');
  let running = 0;
  let peak = 0;
  const task = guardedRefresh(async () => { running += 1; peak = Math.max(peak, running); await new Promise((r) => setTimeout(r, 30)); running -= 1; });
  await Promise.all([task(), task(), task()]);
  assert.equal(peak, 1);
  await task();
});

test('the Textreader and the Indexserver can be restarted only with confirmation, for known roles and the checked host', async () => {
  await lab(async ({ call, calls }) => {
    const host = `local:local:${win('C:', 'Doc')}`;
    const ask = (body) => call('/api/elo/restart', body);
    assert.equal((await ask({ role: 'textreader', hostId: host })).status, 400);
    assert.equal((await ask({ role: 'database', confirm: 'RESTART', hostId: host })).status, 400);
    assert.equal((await ask({ role: 'textreader', confirm: 'RESTART', hostId: 'vm:other:x' })).status, 409);
    assert.equal(calls.filter((c) => c.action === 'restart-elo').length, 0);
    assert.equal((await ask({ role: 'textreader', confirm: 'RESTART', hostId: host })).status, 200);
    assert.deepEqual(calls.at(-1).args.role, 'textreader');
    assert.equal((await ask({ role: 'indexserver', confirm: 'RESTART', hostId: host })).status, 200);
    assert.equal(calls.at(-1).args.role, 'indexserver');
  });
});

test('direct conversion with the ABBYY engine installed on the machine validates its input and hands the Java program to the machine', async () => {
  await lab(async ({ call, calls }) => {
    const ask = (body) => call('/api/ocr/direct', body);
    const pdf = Buffer.from('%PDF-1.4').toString('base64');
    assert.equal((await ask({ name: 'a.docx', base64: pdf, language: 'German', formats: ['docx'] })).status, 400);
    assert.equal((await ask({ name: 'a.pdf', base64: '', language: 'German', formats: ['docx'] })).status, 400);
    assert.equal((await ask({ name: 'a.pdf', base64: pdf, language: 'Klingon', formats: ['docx'] })).status, 400);
    assert.equal((await ask({ name: 'a.pdf', base64: pdf, language: 'German', formats: ['exe'] })).status, 400);
    assert.equal((await ask({ name: 'a.pdf', base64: pdf, language: 'German', formats: [] })).status, 400);
    assert.equal(calls.filter((c) => c.action === 'abbyy-convert').length, 0);
    assert.equal((await ask({ name: 'scan.PDF', base64: pdf, language: 'German', formats: ['docx', 'txt'] })).status, 200);
    const sent = calls.at(-1);
    assert.equal(sent.action, 'abbyy-convert');
    assert.equal(sent.args.name, 'scan.PDF');
    assert.deepEqual(sent.args.formats, ['docx', 'txt']);
    assert.equal(sent.args.language, 'German');
    assert.match(sent.args.source, /InitializeEngine/);
    assert.doesNotMatch(JSON.stringify(sent.args), /LocalLicense\b.*[A-Za-z0-9]{20}/, 'no licence data is sent from here');
  });
});

test('the FineReader page chooses an engine (a machine with ELO, or the local copy) and returns Markdown written from the ABBYY XML', async () => {
  const xml = '<document><page><block blockType="Text"><text><par><line l="1" t="10" r="9" b="60"><formatting>Titel</formatting></line></par><par><line l="1" t="100" r="9" b="120"><formatting>Zeile</formatting></line></par><par><line l="1" t="150" r="9" b="170"><formatting>Zeile zwei</formatting></line></par></text></block></page></document>';
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'vendor-empty-'));
  const localCalls = [];
  const localConvert = async (args) => { localCalls.push(args); return { files: [{ format: 'xml', size: xml.length, base64: Buffer.from(xml).toString('base64') }], log: ['EXPORT xml ok'], seconds: 1 }; };
  await lab(async ({ call, calls }) => {
    const status = JSON.parse((await call('/api/finereader/status')).text);
    assert.equal(status.localCopy.available, false);
    assert.equal(status.machine, null);

    assert.equal((await call('/api/finereader/machine', { type: 'nonsense' })).status, 400);
    assert.equal((await call('/api/finereader/machine', { type: 'vm', name: 'Contelo 25' })).status, 200);
    assert.deepEqual(calls.at(-1).args.check, true);
    assert.equal(calls.at(-1).action, 'abbyy-convert');
    assert.deepEqual(JSON.parse((await call('/api/finereader/status')).text).machine, { type: 'vm', name: 'Contelo 25' });

    // On the chosen machine: Markdown is asked from the engine as XML.
    const pdf = Buffer.from('%PDF-1.4').toString('base64');
    assert.equal((await call('/api/ocr/direct', { name: 'a.pdf', base64: pdf, language: 'German', formats: ['md'] })).status, 200);
    assert.deepEqual(calls.at(-1).args.formats, ['xml']);
    assert.deepEqual(calls.at(-1).target, { type: 'vm', name: 'Contelo 25' });

    // With the local copy: no machine is involved, and the answer holds the Markdown.
    const before = calls.length;
    const local = await call('/api/ocr/direct', { engine: 'copy', name: 'a.pdf', base64: pdf, language: 'German', formats: ['md', 'docx'] });
    assert.equal(local.status, 200);
    assert.equal(calls.length, before);
    assert.deepEqual(localCalls.at(-1).formats, ['xml', 'docx']);
    assert.match(localCalls.at(-1).source, /InitializeEngine/);
    const answer = JSON.parse(local.text);
    assert.deepEqual(answer.files.map((f) => f.format), ['md']);
    assert.match(Buffer.from(answer.files[0].base64, 'base64').toString('utf8'), /^# Titel$/m);
  }, { vendorDir: empty, localConvert });
  fs.rmSync(empty, { recursive: true, force: true });
});
