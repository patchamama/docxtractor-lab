import test from 'node:test';
import assert from 'node:assert/strict';
import { reportHtml, openTasks, tourFile } from '../lib/tour.mjs';

test('the report shows every step with its screenshot and escapes all text', () => {
  const html = reportHtml({ title: 'Tour <1>', language: 'en', startedAt: '2026-12-01T10:00:00Z', steps: [
    { time: '10:00:01', title: 'Filed & sent', text: 'Container <b>1</b>', image: 'step-01.png', facts: [['DX_STATUS', '"Start"']] },
    { time: '10:00:09', title: 'Waiting', text: 'No change', image: '', facts: [] },
  ] });
  assert.match(html, /<img src="step-01\.png"/);
  assert.equal([...html.matchAll(/<article/g)].length, 2);
  assert.match(html, /Filed &amp; sent/);
  assert.match(html, /Container &lt;b&gt;1&lt;\/b&gt;/);
  assert.match(html, /&quot;Start&quot;/);
  assert.doesNotMatch(html, /<b>1<\/b>|Tour <1>/);
});

test('only person tasks that were entered and not left count as open', () => {
  const flow = { id: 7, name: 'LAB demo x', nodes: [
    { id: 0, type: 1, enterDateIso: '1', exitDateIso: '1', name: 'start' },
    { id: 1, type: 2, enterDateIso: '1', exitDateIso: '', name: 'Extract', userName: 'ELO Service' },
    { id: 2, type: 2, enterDateIso: '', exitDateIso: '', name: 'Later' },
    { id: 3, type: 3, enterDateIso: '1', exitDateIso: '', name: 'Auto' },
  ] };
  assert.deepEqual(openTasks(flow), [{ flowId: 7, nodeId: 1, name: 'Extract', user: 'ELO Service' }]);
});

test('screenshot names cannot leave the tour folder', () => {
  assert.equal(tourFile('step-03.png'), 'step-03.png');
  for (const name of ['../x.png', 'a/b.png', 'x.exe', '..\\x.png']) assert.equal(tourFile(name), null);
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.mjs';
import { readConfig } from '../lib/config.mjs';

async function withApp(options, run) {
  const tourDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tours-'));
  fs.mkdirSync(path.join(tourDir, '20261201100000'));
  fs.writeFileSync(path.join(tourDir, '20261201100000', 'steps.json'), JSON.stringify({ id: '20261201100000', status: 'done', startedAt: 'x', steps: [{}, {}] }));
  fs.writeFileSync(path.join(tourDir, '20261201100000', 'step-01.png'), 'png');
  fs.writeFileSync(path.join(tourDir, 'secret.txt'), 'no');
  const server = createApp({ config: readConfig({}), bridge: {}, elo: {}, tourDir, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = (p) => `http://127.0.0.1:${server.address().port}${p}`;
  try { await run(url); } finally { server.close(); fs.rmSync(tourDir, { recursive: true, force: true }); }
}

test('tours are listed and only their own files are served', async () => {
  await withApp({}, async (url) => {
    const list = await (await fetch(url('/api/tours'))).json();
    assert.deepEqual(list.tours.map((t) => [t.id, t.status, t.steps]), [['20261201100000', 'done', 2]]);
    assert.equal((await fetch(url('/tours/20261201100000/step-01.png'))).status, 200);
    assert.equal((await fetch(url('/tours/20261201100000/step-01.png'))).headers.get('content-type').startsWith('image/png'), true);
    for (const bad of ['/tours/20261201100000/..%2Fsecret.txt', '/tours/20261201100000/secret.txt', '/tours/..%2F/steps.json', '/tours/20261201100000/x.exe']) {
      assert.equal((await fetch(url(bad))).status, 404, bad);
    }
  });
});

const WITH_ELO = { config: { ...readConfig({}), eloUrl: 'http://elo.test/ix-x', eloUser: 'u', eloPassword: 'p' } };

test('a tour needs a configured ELO', async () => {
  let started = 0;
  await withApp({ startTour: () => { started += 1; } }, async (url) => {
    assert.equal((await fetch(url('/api/tour/start'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 400);
  });
  assert.equal(started, 0);
});

test('only one tour runs at a time', async () => {
  let started = 0;
  await withApp({ ...WITH_ELO, startTour: () => { started += 1; } }, async (url) => {
    const post = () => fetch(url('/api/tour/start'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal((await post()).status, 200);
    assert.equal((await post()).status, 409);
  });
  assert.equal(started, 1);
});

test('a tour that cannot be launched does not block the next one', async () => {
  let attempts = 0;
  await withApp({ ...WITH_ELO, startTour: () => { attempts += 1; if (attempts === 1) throw new Error('spawn failed'); } }, async (url) => {
    const post = () => fetch(url('/api/tour/start'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.notEqual((await post()).status, 200);
    assert.equal((await post()).status, 200);
  });
});

test('only the tour reports may be framed by this app', async () => {
  await withApp({}, async (url) => {
    assert.match((await fetch(url('/'))).headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.match((await fetch(url('/tours/20261201100000/step-01.png'))).headers.get('content-security-policy'), /frame-ancestors 'self'/);
  });
});
