// Converts with a local copy of the ABBYY FineReader Engine kept in the git-ignored folder `vendor-abbyy`
// (the engine's folder, ELO's OCR worker jars with the licence, and ELO's Java, copied from an ELO machine).
// Nothing of it is ever committed. The same Java program as on a machine with ELO does the work.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function findLocalEngine(vendorDir, platform = process.platform) {
  if (platform !== 'win32') return { available: false, reason: 'The local copy of the engine is for Windows (its libraries are Windows DLLs)' };
  if (!fs.existsSync(vendorDir)) return { available: false, reason: 'The folder vendor-abbyy was not found next to the lab' };
  const java = path.join(vendorDir, 'java', 'bin', 'java.exe');
  const workerDir = path.join(vendorDir, 'ocr-worker');
  const dllDir = path.join(vendorDir, 'FineReader Engine', 'Bin64');
  if (!fs.existsSync(java)) return { available: false, reason: 'vendor-abbyy has no java\\bin\\java.exe' };
  const jars = fs.existsSync(workerDir) ? fs.readdirSync(workerDir) : [];
  if (!jars.some((f) => /^FREngine-.*\.jar$/.test(f)) || !jars.some((f) => /^eloixocrsrv-.*\.jar$/.test(f))) return { available: false, reason: 'vendor-abbyy has no ocr-worker folder with FREngine and eloixocrsrv jars' };
  if (!fs.existsSync(dllDir)) return { available: false, reason: 'vendor-abbyy has no FineReader Engine\\Bin64 folder' };
  return { available: true, java, workerDir, dllDir };
}

// Runs a program without a shell and collects its output; a conversion that takes too long is stopped.
export function runProgram(command, args, { timeoutMs = 280_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, JAVA_TOOL_OPTIONS: '' }, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('The conversion took longer than 280 s and was stopped')); }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', () => { clearTimeout(timer); resolve({ stdout, stderr }); });
  });
}

export async function convertWithLocalCopy({ vendorDir, name, base64, language, formats, source, platform = process.platform }, run = runProgram) {
  const engine = findLocalEngine(vendorDir, platform);
  if (!engine.available) throw new Error(engine.reason);
  const extension = path.extname(name).toLowerCase();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-abbyy-'));
  try {
    const input = path.join(work, `in${extension}`);
    const program = path.join(work, 'Convert.java');
    const outDir = path.join(work, 'out');
    fs.writeFileSync(input, Buffer.from(base64, 'base64'));
    fs.writeFileSync(program, source, 'utf8');
    const started = Date.now();
    const { stdout, stderr } = await run(engine.java, ['-Xmx700m', '-cp', path.join(engine.workerDir, '*'), program, input, outDir, engine.dllDir, language, formats.join(',')]);
    const output = `${stdout}\n${stderr}`;
    const log = output.split(/\r?\n/).filter((l) => /^(ENGINE|PROCESS|EXPORT)|exception|error/i.test(l)).map((l) => l.slice(0, 300));
    if (/commit_memory|errno=1455|OutOfMemory/.test(output)) throw new Error('The machine has no free memory for the ABBYY engine (it needs about 1 GB). Close programs or restart the ELO Textreader, then try again.');
    const files = formats.flatMap((format) => {
      const file = path.join(outDir, `result.${format}`);
      if (!fs.existsSync(file)) return [];
      const bytes = fs.readFileSync(file);
      return [{ format, size: bytes.length, base64: bytes.toString('base64') }];
    });
    return { files, log, seconds: Math.round((Date.now() - started) / 1000) };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
