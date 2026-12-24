import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';
import { readConfig } from '../lib/config.mjs';

async function engines(env, run) {
  const config = readConfig(env);
  const app = createApp({ config, bridge: { run, stop() {} }, elo: { call: async () => ({}) } });
  await new Promise((done) => app.listen(0, '127.0.0.1', done));
  config.port = app.address().port;
  const answer = await (await fetch(`http://127.0.0.1:${config.port}/api/engines`)).json();
  await new Promise((done) => app.close(done));
  return answer;
}
const coordinator = (status) => async () => ({ services: status ? [{ name: 'smartFIX CoordinatorKernel', status }] : [] });

test('the panel tells whether the real DocXtractor runs', async () => {
  assert.equal((await engines({}, coordinator('Running'))).native.state, 'running');
  assert.equal((await engines({}, coordinator('Stopped'))).native.state, 'stopped');
  assert.equal((await engines({}, coordinator())).native.state, 'not-detected');
  assert.equal((await engines({}, async () => { throw new Error('no PowerShell'); })).native.state, 'not-detected');
  assert.equal((await engines({}, coordinator('Running'))).simulator.state, 'off');
});

test('in Docker mode the simulator runs and no real DocXtractor can be seen', async () => {
  const answer = await engines({ LAB_MODE: 'docker', DX_ROOT: '/tmp/dx-none' }, async () => { throw new Error('PowerShell must not be used'); });
  assert.equal(answer.native.state, 'unavailable');
  assert.equal(answer.simulator.state, 'active');
});

test('in Docker mode Ollama is looked for on this computer, not in the container', async () => {
  const config = readConfig({ LAB_MODE: 'docker', DX_ROOT: '/tmp/dx-none' });
  const asked = [];
  const app = createApp({ config, bridge: { run: async () => ({}), stop() {} }, elo: { call: async () => ({}) }, fetchImpl: async (url) => { asked.push(url); return { ok: true, status: 200, text: async () => '{"models":[]}' }; } });
  await new Promise((done) => app.listen(0, '127.0.0.1', done));
  config.port = app.address().port;
  await fetch(`http://127.0.0.1:${config.port}/api/sim/models`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"provider":"ollama"}' });
  await new Promise((done) => app.close(done));
  assert.deepEqual(asked, ['http://host.docker.internal:11434/api/tags']);
});
