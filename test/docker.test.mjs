import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';
import { readConfig } from '../lib/config.mjs';

const env = async () => ({
  LAB_MODE: 'docker', DX_ROOT: await mkdtemp(join(tmpdir(), 'dx-')), ELO_IX_URL: 'http://server:9090/repository/ix', ELO_USER: 'Administrator', ELO_PASSWORD: 'elo',
  ELO_PUBLIC_URL: 'http://localhost:9290', DB_SERVER: 'mssql', DB_USER: 'sa', DB_PASSWORD: 'Secret#1', LAB_SERVICES: 'ELO-Textreader=http://tr2:9090',
});
const noPowerShell = { run: async () => { throw new Error('PowerShell must not be used in Docker mode'); }, stop() {} };

async function start(extra = {}) {
  const config = readConfig(await env());
  const connected = [];
  const app = createApp({
    config, bridge: noPowerShell, fetchImpl: async () => ({ status: 200 }),
    eloFactory: (c) => { connected.push(c); return { call: async () => ({}) }; },
    elo: { call: async () => ({}) }, ...extra,
  });
  await new Promise((done) => app.listen(0, '127.0.0.1', done));
  const { port } = app.address();
  config.port = port;
  const api = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    return { status: response.status, body: await response.json() };
  };
  return { api, config, connected, close: () => new Promise((done) => app.close(done)) };
}

test('a Docker installation starts connected to its own DocXtractor folder, without PowerShell', async (t) => {
  const lab = await start();
  t.after(lab.close);
  const config = (await lab.api('/api/config')).body;
  assert.equal(config.mode, 'docker');
  assert.equal(config.target.type, 'docker');
  assert.equal(config.dxRoot, lab.config.dxRoot);
  assert.equal(config.dbPasswordSet, true);
  assert.ok(!JSON.stringify(config).includes('Secret#1'));
  const targets = (await lab.api('/api/targets')).body;
  assert.deepEqual(targets.targets.map((x) => x.type), ['docker']);
  const status = (await lab.api('/api/status')).body;
  assert.deepEqual(status.services.map((s) => [s.name, s.status]), [['smartFIX CoordinatorKernel', 'Running'], ['ELO-Textreader', 'Running']]);
  assert.equal(status.subsystems[0].exchange, join(lab.config.dxRoot, 'Invoice', 'Exchange'));
});

test('probing the Docker installation reports its folder and the public web links', async (t) => {
  const lab = await start();
  t.after(lab.close);
  const probe = (await lab.api('/api/target/probe', { type: 'docker' })).body;
  assert.deepEqual(probe.installs.map((i) => i.path), [lab.config.dxRoot]);
  assert.equal(probe.links[0].url, 'http://localhost:9290/repository/plugin/de.elo.ix.plugin.proxy/web/');
  const chosen = await lab.api('/api/target', { type: 'docker', name: 'Docker', dxRoot: probe.installs[0].path });
  assert.equal(chosen.status, 200);
});

test('a file sent to the Exchange folder is written into the DocXtractor folder', async (t) => {
  const lab = await start();
  t.after(lab.close);
  const sent = await lab.api('/api/send', { files: [{ name: 'a.pdf', base64: Buffer.from('%PDF-1.4').toString('base64') }], subsystem: 'Invoice', category: 'Invoice' });
  assert.equal(sent.status, 200);
  assert.ok((await readdir(join(lab.config.dxRoot, 'Invoice', 'Exchange'))).includes(sent.body.sent[0].stackId));
});

test('the preset ELO password is used only for the configured Indexserver', async (t) => {
  const lab = await start();
  t.after(lab.close);
  const ok = await lab.api('/api/elo/connect', { url: 'http://server:9090/repository/ix', user: 'Administrator', password: '' });
  assert.equal(ok.status, 200);
  assert.equal(lab.connected.at(-1).eloPassword, 'elo');
  const other = await lab.api('/api/elo/connect', { url: 'http://elsewhere:9090/repository/ix', user: 'Administrator', password: '' });
  assert.equal(other.status, 400);
});

test('the direct ABBYY conversion says it needs Windows, without trying PowerShell', async (t) => {
  const lab = await start();
  t.after(lab.close);
  assert.match((await lab.api('/api/finereader/status')).body.unavailable, /Windows machine with ELO/);
  for (const [path, body] of [['/api/finereader/machine', { type: 'local' }], ['/api/ocr/direct', { name: 'a.pdf', base64: 'QQ==', language: 'English', formats: ['txt'] }]]) {
    const res = await lab.api(path, body);
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Windows machine with ELO/);
  }
});
