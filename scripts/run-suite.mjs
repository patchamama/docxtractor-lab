// Live acceptance run: sends the five reference invoices through the running lab and
// reports expected versus returned values. Usage: npm run suite -- docxtractor textreader elo
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { evaluate, analysisValues } from '../public/expect.js';

const base = process.env.LAB_URL || `http://127.0.0.1:${process.env.LAB_PORT || 5200}`;
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ['docxtractor', 'textreader'];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path, body) {
  const response = await fetch(base + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
}

async function until(read, minutes = 6) {
  const started = Date.now();
  while (Date.now() - started < minutes * 60_000) {
    const value = await read();
    if (value !== undefined) return value;
    await sleep(5000);
  }
  throw new Error(`No result after ${minutes} minutes`);
}

const run = {
  async docxtractor(sample) {
    const { sent } = await api('/api/send', { files: [{ name: sample.fileName, base64: sample.base64 }], subsystem: 'Invoice', category: 'Invoice' });
    return until(async () => {
      const stack = await api(`/api/stack?subsystem=Invoice&stackId=${sent[0].stackId}`);
      if (stack.state.phase.endsWith('error')) throw new Error(stack.state.phase);
      const result = [stack.results].flat().find((r) => r?.analysis);
      return result && analysisValues(result.analysis);
    });
  },
  async elo(sample) {
    const sent = await api('/api/elo/send', { name: sample.fileName, base64: sample.base64, docType: 'INCOMING' });
    return until(async () => {
      const { fields } = await api(`/api/elo/object?id=${sent.containerId}`);
      if (/kann nicht|fehler|error/i.test(fields.DX_STATUS ?? '')) throw new Error(fields.DX_STATUS);
      return /^done$/i.test(fields.DX_STATUS ?? '') ? fields : undefined;
    });
  },
  async textreader(sample) {
    return (await api('/api/ocr', { name: sample.fileName, base64: sample.base64 })).text;
  },
};

const format = process.env.FORMAT || 'pdf';
const { samples } = await api(`/api/samples?format=${format}`);
const report = [];
for (const engine of engines) {
  if (!run[engine]) throw new Error(`Unknown engine: ${engine}`);
  for (const sample of samples) {
    try {
      const actual = await run[engine](sample);
      const verdict = evaluate(sample.expected[engine], actual);
      report.push({ engine, file: sample.fileName, ...verdict, returned: actual });
      console.log(`${engine.padEnd(12)} ${sample.invoice.id}  ${verdict.matched}/${verdict.total} (${verdict.percent} %)`);
      for (const row of verdict.rows.filter((r) => r.status !== 'match')) {
        console.log(`    ${row.status.padEnd(8)} ${row.field}: expected "${row.expected}" got "${row.actual}"`);
      }
    } catch (error) {
      report.push({ engine, file: sample.fileName, error: error.message });
      console.log(`${engine.padEnd(12)} ${sample.invoice.id}  FAILED: ${error.message}`);
    }
  }
}
const folder = fileURLToPath(new URL('../runtime/', import.meta.url));
await mkdir(folder, { recursive: true });
const file = `${folder}suite-${format}-${engines.join('-')}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
await writeFile(file, JSON.stringify(report, null, 2));
console.log(`Report: ${file}`);
