// Writes the five reference invoices and their expected results to samples/.
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { sampleInvoices, packageInvoice } from '../lib/invoice.mjs';

const folder = fileURLToPath(new URL('../samples/', import.meta.url));
await mkdir(folder, { recursive: true });
for (const name of await readdir(folder)) {
  if (/^case-\d.*\.(pdf|json)$/.test(name)) await unlink(join(folder, name));
}
for (const sample of sampleInvoices().map(packageInvoice)) {
  await writeFile(join(folder, sample.fileName), Buffer.from(sample.base64, 'base64'));
  await writeFile(join(folder, sample.fileName.replace(/\.pdf$/, '.expected.json')), `${JSON.stringify({ invoice: sample.invoice, expected: sample.expected }, null, 2)}\n`);
  console.log(`${sample.fileName}  ${sample.invoice.date}  gross ${sample.invoice.totals.gross}`);
}
