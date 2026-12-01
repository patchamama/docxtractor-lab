import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { needsInstall, markInstalled, browserCommand } from '../scripts/launch.mjs';

function project(dependencies, installed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies }));
  for (const [name, version] of Object.entries(installed)) {
    fs.mkdirSync(path.join(dir, 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ version }));
  }
  return dir;
}

test('installs when a dependency is missing or has another pinned version', (t) => {
  const dirs = [project({ a: '1.0.0' }, {}), project({ a: '1.0.0' }, { a: '0.9.0' }), project({ a: '1.0.0' }, { a: '1.0.0' })];
  t.after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
  markInstalled(dirs[2]);
  assert.deepEqual(dirs.map(needsInstall), [true, true, false]);
});

test('opens the default browser with the command of each platform', () => {
  const url = 'http://127.0.0.1:5200';
  assert.deepEqual(browserCommand('win32', url), ['cmd', ['/c', 'start', '', url]]);
  assert.deepEqual(browserCommand('darwin', url), ['open', [url]]);
  assert.deepEqual(browserCommand('linux', url), ['xdg-open', [url]]);
});

test('an install that never finished is repeated', (t) => {
  const dir = project({ a: '1.0.0' }, { a: '1.0.0' });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(needsInstall(dir), true);
  markInstalled(dir);
  assert.equal(needsInstall(dir), false);
});
