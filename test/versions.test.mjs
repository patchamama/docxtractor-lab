import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A version bump edits two files by hand. A lock file that stops parsing breaks `npm ci`, and in CI that is where it
// shows up, so this asserts both the syntax and the agreement between the two files.
test('package.json and package-lock.json carry the same version, and the lock still parses', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json needs a three-part version');
  assert.equal(lock.version, pkg.version, 'package-lock.json root version differs from package.json');
  assert.equal(lock.packages[''].version, pkg.version, 'package-lock.json packages[""] version differs from package.json');
  assert.ok(lock.lockfileVersion >= 1, 'package-lock.json needs a lockfileVersion');
});
