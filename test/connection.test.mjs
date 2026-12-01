import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { suggestFor, loadHints, validBrowsePath, validVmName } from '../lib/connection.mjs';
import { createApp } from '../server.mjs';
import { readConfig } from '../lib/config.mjs';

const HINTS = [{ match: 'contelo', user: 'u1', password: 'p1', sql: { server: 'SRV\\EXPRESS', user: 'dbu', password: 'dbp' }, elo: { url: 'http://h:9090/ix-x', user: 'eu', password: 'ep' } }];

test('a machine name is matched against the local hints, ignoring case', () => {
  assert.deepEqual(suggestFor('Contelo 25', HINTS), HINTS[0]);
  assert.deepEqual(suggestFor('CONTELO-test', HINTS), HINTS[0]);
  assert.equal(suggestFor('Other VM', HINTS), null);
  assert.equal(suggestFor('', HINTS), null);
});

test('a missing or broken hints file gives no suggestions, and bad entries are dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hints-'));
  assert.deepEqual(loadHints(path.join(dir, 'none.json')), []);
  fs.writeFileSync(path.join(dir, 'bad.json'), '{ nope');
  assert.deepEqual(loadHints(path.join(dir, 'bad.json')), []);
  fs.writeFileSync(path.join(dir, 'ok.json'), JSON.stringify([{ match: 'a', user: 'u', password: 'p' }, { match: '(', user: 'x' }, { user: 'y' }, 'text']));
  assert.deepEqual(loadHints(path.join(dir, 'ok.json')).map((h) => h.match), ['a']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('only plain absolute drive paths may be browsed', () => {
  for (const ok of ['', 'C:\\', 'D:\\Data\\Docs', 'c:\\x']) assert.equal(validBrowsePath(ok), true, ok);
  for (const bad of ['\\\\server\\share', 'C:\\..\\Windows', 'C:\\a|b', 'C:\\a\u0000', 'relative', 'C:\\a\\..', '..\\x', 'C:']) assert.equal(validBrowsePath(bad), false, bad);
});

test('VM names are limited to plain names', () => {
  assert.equal(validVmName('Contelo 25'), true);
  for (const bad of ['', 'a;b', 'x'.repeat(200), 'a"b', '$(x)']) assert.equal(validVmName(bad), false, bad);
});

async function lab(run, overrides = {}) {
  const hintsFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hints-')), 'h.json');
  fs.writeFileSync(hintsFile, JSON.stringify(HINTS));
  const calls = [];
  const bridge = {
    async run(action, args, target, _timeout, credential) {
      calls.push({ action, args, target, credential });
      if (action === 'discover') return { targets: [{ type: 'vm', name: 'Contelo 25', state: 'Running' }, { type: 'vm', name: 'Other', state: 'Off' }], hyperVError: '' };
      if (action === 'probe') return { computer: 'SRV01', installs: [{ path: 'C:\\Apps\\Doc' }], elo: { textreader: true, ixRepositories: ['ix-Contelo'], addresses: ['10.0.0.5'] } };
      if (action === 'browse') return { path: args.path, parent: '', dirs: [{ name: 'Apps', marker: false }], marker: args.path === 'C:\\Apps\\Doc' };
      if (action === 'vm-power') return { name: args.name, state: args.op === 'stop' ? 'Off' : 'Running' };
      return { ok: true };
    },
  };
  const eloCalls = [];
  const eloFactory = (settings) => ({ call: async (op) => { eloCalls.push([settings.eloUrl, settings.eloUser, op]); return { sords: [] }; }, base: settings.eloUrl, parentId: '1' });
  const server = createApp({ config: { ...readConfig({}), vmUser: 'dflt', vmPassword: 'dp' }, bridge, elo: {}, hintsFile, eloFactory, ...overrides });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const post = async (route, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  const get = async (route) => {
    const r = await fetch(`http://127.0.0.1:${port}${route}`);
    return { status: r.status, text: await r.text() };
  };
  try { await run({ post, get, calls, eloCalls }); } finally { server.close(); fs.rmSync(path.dirname(hintsFile), { recursive: true, force: true }); }
}

test('the suggested credentials are used on the server and never sent to the browser', async () => {
  await lab(async ({ post, get, calls }) => {
    const list = await get('/api/targets');
    assert.match(list.text, /"suggestedUser":"u1"/);
    assert.doesNotMatch(list.text, /p1|dbp|"ep"/);
    const probe = await post('/api/target/probe', { type: 'vm', name: 'Contelo 25', useSuggested: true });
    assert.equal(probe.status, 200);
    assert.doesNotMatch(probe.text, /p1/);
    assert.deepEqual(calls.at(-1).credential, { user: 'u1', password: 'p1' });
  });
});

test('typed credentials win over suggestions and are reused for that machine', async () => {
  await lab(async ({ post, calls }) => {
    await post('/api/target/probe', { type: 'vm', name: 'Contelo 25', user: 'me', password: 'secret' });
    assert.deepEqual(calls.at(-1).credential, { user: 'me', password: 'secret' });
    await post('/api/browse', { type: 'vm', name: 'Contelo 25', path: 'C:\\' });
    assert.deepEqual(calls.at(-1).credential, { user: 'me', password: 'secret' });
  });
});

test('a folder is only selected when it holds a DocXtractor installation', async () => {
  await lab(async ({ post, get }) => {
    await post('/api/target/probe', { type: 'vm', name: 'Contelo 25', useSuggested: true });
    assert.equal((await post('/api/target', { type: 'vm', name: 'Contelo 25', dxRoot: 'C:\\Nothing' })).status, 400);
    assert.equal((await post('/api/target', { type: 'vm', name: 'Contelo 25', dxRoot: 'C:\\Apps\\Doc' })).status, 200);
    assert.equal(JSON.parse((await get('/api/config')).text).dxRoot, 'C:\\Apps\\Doc');
  });
});

test('the SQL Server and ELO data of the machine become the defaults, without their passwords', async () => {
  await lab(async ({ post, get, calls, eloCalls }) => {
    await post('/api/target/probe', { type: 'vm', name: 'Contelo 25', useSuggested: true });
    await post('/api/target', { type: 'vm', name: 'Contelo 25', dxRoot: 'C:\\Apps\\Doc' });
    const config = await get('/api/config');
    const shown = JSON.parse(config.text);
    assert.deepEqual([shown.dbServer, shown.dbUser, shown.dbPasswordSet], ['SRV\\EXPRESS', 'dbu', true]);
    assert.doesNotMatch(config.text, /dbp|"ep"/);
    await post('/api/db', {});
    const db = calls.findLast((c) => c.action === 'db');
    assert.deepEqual([db.args.server, db.args.user, db.args.password], ['SRV\\EXPRESS', 'dbu', 'dbp']);
    const probe = JSON.parse((await post('/api/target/probe', { type: 'vm', name: 'Contelo 25', useSuggested: true })).text);
    assert.deepEqual([probe.suggestedEloUser, probe.suggestedEloUrl], ['eu', 'http://h:9090/ix-x']);
    assert.equal((await post('/api/elo/connect', { url: '', useSuggested: true, machine: 'Contelo 25' })).status, 200);
    assert.deepEqual(eloCalls[0].slice(0, 2), ['http://h:9090/ix-x', 'eu']);
  });
});

test('browsing refuses paths that are not plain drive paths', async () => {
  await lab(async ({ post, calls }) => {
    assert.equal((await post('/api/browse', { type: 'local', path: '\\\\evil\\share' })).status, 400);
    assert.equal((await post('/api/browse', { type: 'local', path: 'C:\\..\\x' })).status, 400);
    assert.equal(calls.filter((c) => c.action === 'browse').length, 0);
  });
});

test('shutting a VM down or starting it needs confirmation and a real VM name', async () => {
  await lab(async ({ post, calls }) => {
    assert.equal((await post('/api/vm/power', { name: 'Contelo 25', op: 'stop' })).status, 400);
    assert.equal((await post('/api/vm/power', { name: 'Contelo 25', op: 'delete', confirm: 'POWER' })).status, 400);
    assert.equal((await post('/api/vm/power', { name: 'x;y', op: 'stop', confirm: 'POWER' })).status, 400);
    assert.equal(calls.filter((c) => c.action === 'vm-power').length, 0);
    assert.equal((await post('/api/vm/power', { name: 'Contelo 25', op: 'stop', confirm: 'POWER' })).status, 200);
  });
});

test('the ELO endpoint is tested before it is used, and its password is never reported', async () => {
  await lab(async ({ post, get, eloCalls }) => {
    const done = await post('/api/elo/connect', { url: 'http://10.0.0.5:9090/ix-Contelo', user: 'Administrator', password: 'pw-xyz' });
    assert.equal(done.status, 200);
    assert.deepEqual(eloCalls[0].slice(0, 2), ['http://10.0.0.5:9090/ix-Contelo', 'Administrator']);
    assert.doesNotMatch(done.text + (await get('/api/config')).text, /pw-xyz/);
    assert.equal((await post('/api/elo/connect', { url: 'ftp://x', user: 'a', password: 'b' })).status, 400);
    assert.equal((await post('/api/elo/connect', { url: 'http://h/ix', user: '', password: 'b' })).status, 400);
  });
});

test('the suggested ELO account only goes to an address this machine really reported', async () => {
  await lab(async ({ post, eloCalls }) => {
    await post('/api/target/probe', { type: 'vm', name: 'Contelo 25', useSuggested: true });
    const attempt = (url) => post('/api/elo/connect', { url, useSuggested: true, machine: 'Contelo 25' });
    assert.equal((await attempt('http://evil.example:9090/ix-x')).status, 400);
    assert.equal((await attempt('http://10.0.0.99:9090/ix-x')).status, 400);
    assert.equal((await attempt('http://10.0.0.5:9090/other-app')).status, 400);
    assert.equal(eloCalls.length, 0);
    assert.equal((await attempt('http://10.0.0.5:9090/ix-Contelo')).status, 200);
    assert.equal((await post('/api/elo/connect', { url: '', useSuggested: true, machine: 'Contelo 25' })).status, 200);
    assert.equal(eloCalls.length, 2);
  });
});

test('an Indexserver error is not echoed back to the page', async () => {
  const failing = { call: async () => { throw new Error('ELO findFirstSords failed (HTTP 500): <html>internal secret detail</html>'); }, base: 'x', parentId: '1' };
  await lab(async ({ post }) => {
    const answer = await post('/api/elo/connect', { url: 'http://10.0.0.5:9090/ix-x', user: 'a', password: 'b' });
    assert.equal(answer.status, 502);
    assert.doesNotMatch(answer.text, /secret detail/);
    assert.match(answer.text, /HTTP 500/);
  }, { eloFactory: () => failing });
});

test('the probe only looks at plain drive paths', async () => {
  await lab(async ({ post, calls }) => {
    const unc = await post('/api/target/probe', { type: 'local', dxRoot: '//evil/share' });
    assert.equal(unc.status, 400);
    assert.equal(calls.filter((c) => c.action === 'probe').length, 0);
  });
});

test('credentials typed for the folder check are kept once it worked', async () => {
  await lab(async ({ post, calls }) => {
    await post('/api/target', { type: 'vm', name: 'Contelo 25', dxRoot: 'C:/Apps/Doc'.replaceAll('/', String.fromCharCode(92)), user: 'me', password: 'pw' });
    await post('/api/browse', { type: 'vm', name: 'Contelo 25', path: '' });
    assert.deepEqual(calls.at(-1).credential, { user: 'me', password: 'pw' });
  });
});

test('the most specific hint wins, and VM names may contain letters like umlauts', () => {
  const hints = [{ match: 'dev', user: 'general', password: 'x' }, { match: 'dev-prod', user: 'special', password: 'y' }];
  assert.equal(suggestFor('dev-prod-2', hints).user, 'special');
  assert.equal(suggestFor('my-dev', hints).user, 'general');
  assert.equal(validVmName('Müller Test'), true);
  assert.equal(validVmName('x' + String.fromCharCode(10)), false);
});
