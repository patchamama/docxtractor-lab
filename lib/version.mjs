// The version shown by the app is derived from git, so nobody has to remember to bump it: the tag names the release,
// the commits after it become "+N", and the commit id says exactly what is running.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// "v0.8.0" -> 0.8.0 · "v0.8.0-3-g19a418c" -> 0.8.0+3 with the commit · anything else -> the package version.
export function labelFromDescribe(describe, packageVersion = '0.0.0') {
  const text = String(describe ?? '').trim();
  const match = /^v?(\d+\.\d+\.\d+)(?:-(\d+)-g([0-9a-f]+))?$/i.exec(text);
  if (!match) return { version: String(packageVersion), base: String(packageVersion), commitsAhead: 0, commit: /^[0-9a-f]{7,}$/i.test(text) ? text : '' };
  const [, base, ahead, commit] = match;
  const commitsAhead = Number(ahead ?? 0);
  return { version: commitsAhead ? `${base}+${commitsAhead}` : base, base, commitsAhead, commit: commit ?? '' };
}

const run = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

// Works on a clone and on a checkout without tags; a directory with no git at all falls back to package.json.
export function readVersionInfo(root) {
  const packageVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  let describe = '';
  let commit = '';
  try {
    describe = run(root, ['describe', '--tags', '--always']);
    commit = run(root, ['rev-parse', '--short', 'HEAD']);
  } catch {
    return { version: packageVersion, base: packageVersion, commitsAhead: 0, commit: '', packageVersion };
  }
  const label = labelFromDescribe(describe, packageVersion);
  return { ...label, commit: label.commit || commit, packageVersion };
}
