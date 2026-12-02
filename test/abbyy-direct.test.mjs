import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { engineFormats, finishFiles } from '../lib/abbyy-direct.mjs';
import { findLocalEngine, convertWithLocalCopy } from '../lib/abbyy-local.mjs';

const xml = `<document><page><block blockType="Text"><text><par><line l="1" t="10" r="9" b="60"><formatting>Titel</formatting></line></par>
<par><line l="1" t="100" r="9" b="120"><formatting>Text eins</formatting></line></par><par><line l="1" t="130" r="9" b="150"><formatting>Text zwei</formatting></line></par></text></block></page></document>`;
const file = (format, content) => ({ format, size: Buffer.byteLength(content), base64: Buffer.from(content).toString('base64') });

test('Markdown is asked from the engine as its XML export, once, and the other formats are kept', () => {
  assert.deepEqual(engineFormats(['docx', 'md']), ['docx', 'xml']);
  assert.deepEqual(engineFormats(['md', 'xml', 'txt']), ['xml', 'txt']);
  assert.deepEqual(engineFormats(['html']), ['html']);
});

test('the Markdown file is written from the XML, and the XML is dropped unless it was asked for', () => {
  const result = { files: [file('docx', 'WORD'), file('xml', xml)], log: [], seconds: 3 };
  const out = finishFiles(result, ['md', 'docx']);
  assert.deepEqual(out.files.map((f) => f.format), ['md', 'docx']);
  const md = Buffer.from(out.files[0].base64, 'base64').toString('utf8');
  assert.match(md, /^# Titel$/m);
  assert.match(md, /Text eins/);
  assert.equal(out.seconds, 3);
  assert.deepEqual(finishFiles(result, ['xml']).files.map((f) => f.format), ['xml']);
});

// A copy of the engine as `vendor-abbyy` has it, with empty files.
function fakeVendor() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vendor-'));
  for (const f of ['java/bin/java.exe', 'ocr-worker/FREngine-12.5.15.7.jar', 'ocr-worker/eloixocrsrv-25.jar', 'FineReader Engine/Bin64/FREngine.dll']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '');
  }
  return dir;
}

test('the local copy is found only when its Java, its jars and its engine are all there', () => {
  const dir = fakeVendor();
  assert.equal(findLocalEngine(dir, 'win32').available, true);
  assert.equal(findLocalEngine(dir, 'linux').available, false);
  assert.match(findLocalEngine(dir, 'linux').reason, /Windows/);
  fs.rmSync(path.join(dir, 'ocr-worker'), { recursive: true });
  assert.match(findLocalEngine(dir, 'win32').reason, /ocr-worker/);
  assert.match(findLocalEngine(path.join(dir, 'missing'), 'win32').reason, /vendor-abbyy|not found/i);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the conversion runs the copy\'s Java with the program, returns the files and removes its temporary folder', async () => {
  const dir = fakeVendor();
  let seen;
  const run = async (command, args) => {
    seen = { command, args };
    const outDir = args[args.indexOf('-cp') + 3 + 1]; // <classpath> <Convert.java> <input> <outDir>
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'result.docx'), 'WORD');
    return { stdout: 'ENGINE loaded\nPROCESS ok in 5 ms, pages=1\nEXPORT docx ok 4 bytes\n', stderr: '' };
  };
  const result = await convertWithLocalCopy({ vendorDir: dir, name: 'a.pdf', base64: Buffer.from('%PDF').toString('base64'), language: 'German', formats: ['docx'], source: 'class Convert {}', platform: 'win32' }, run);
  assert.equal(seen.command, path.join(dir, 'java', 'bin', 'java.exe'));
  assert.ok(seen.args.includes(path.join(dir, 'ocr-worker', '*')));
  assert.ok(seen.args.includes(path.join(dir, 'FineReader Engine', 'Bin64')));
  assert.ok(seen.args.includes('German') && seen.args.includes('docx'));
  assert.deepEqual(result.files.map((f) => f.format), ['docx']);
  assert.equal(Buffer.from(result.files[0].base64, 'base64').toString(), 'WORD');
  assert.match(result.log.join('\n'), /PROCESS ok/);
  const work = path.dirname(seen.args[seen.args.indexOf('-cp') + 2]);
  assert.equal(fs.existsSync(work), false, 'the temporary folder is removed');

  const oom = async () => ({ stdout: '', stderr: "OpenJDK 64-Bit Server VM warning: INFO: os::commit_memory(0x1, 5, 0) failed; error='x' (DOS error/errno=1455)" });
  await assert.rejects(convertWithLocalCopy({ vendorDir: dir, name: 'a.pdf', base64: 'JVBERg==', language: 'German', formats: ['docx'], source: 'x', platform: 'win32' }, oom), /no free memory/);
  fs.rmSync(dir, { recursive: true, force: true });
});
