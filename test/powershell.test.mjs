import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The PowerShell actions run on another machine, so a syntax error only shows up there, as a broken tab.
const folders = ['../ps/', '../ps/actions/', '../scripts/abbyy/'].map((p) => fileURLToPath(new URL(p, import.meta.url)));
const files = folders.flatMap((folder) => fs.readdirSync(folder).filter((n) => n.endsWith('.ps1')).map((n) => folder + n));
const hasPowerShell = process.platform === 'win32' && spawnSync('powershell.exe', ['-NoProfile', '-Command', '1'], { encoding: 'utf8' }).status === 0;

test('every PowerShell script parses', { skip: !hasPowerShell && 'Windows PowerShell is not available' }, () => {
  const script = `$bad = 0; foreach ($f in $input) { $e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($f, [ref]$null, [ref]$e); if ($e) { $bad++; "$f : $($e[0].Message) (line $($e[0].Extent.StartLineNumber))" } }; if ($bad) { exit 1 }`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { input: files.join('\n'), encoding: 'utf8' });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.ok(files.length >= 10);
});
