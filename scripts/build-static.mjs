// Assembles the site that GitHub Pages publishes: everything in public/, plus the vendor files the pages load from
// node_modules (they are not in the repository). No server code, no runtime data, no secrets.
//   node scripts/build-static.mjs [output-directory]
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { readVersionInfo } from '../lib/version.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = process.argv[2] ? process.argv[2] : join(ROOT, '_site');

// The same files server.mjs serves under /vendor. Keeping the list explicit means a missing dependency fails the build.
const VENDOR = [
  ['node_modules/pdfjs-dist/build/pdf.min.mjs', 'vendor/pdf.mjs'],
  ['node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'vendor/pdf.worker.mjs'],
  ['node_modules/mermaid/dist/mermaid.min.js', 'vendor/mermaid.js'],
];

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp(join(ROOT, 'public'), OUT, { recursive: true });
for (const [from, to] of VENDOR) await cp(join(ROOT, from), join(OUT, to));
// The guide and the workflow diagrams are markdown files in the repository.
await cp(join(ROOT, 'docs'), join(OUT, 'docs'), { recursive: true });
// The repository scan runs in the browser: the same modules the server uses, and only those (no server code).
await mkdir(join(OUT, 'lib'), { recursive: true });
for (const file of ['elo.mjs', 'discovery.mjs', 'workflow-docs.mjs', 'stack.mjs']) await cp(join(ROOT, 'lib', file), join(OUT, 'lib', file));

// The sample invoices are repository files, so the static page can send them to the Textreader.
const sampleFiles = (await readdir(join(ROOT, 'samples'))).filter((f) => f.endsWith('.pdf')).sort();
await mkdir(join(OUT, 'samples'), { recursive: true });
for (const file of sampleFiles) await cp(join(ROOT, 'samples', file), join(OUT, 'samples', file));
await writeFile(join(OUT, 'samples', 'index.json'), `${JSON.stringify(sampleFiles.map((file) => ({ file })), null, 1)}\n`);

// Pages must not run the files through Jekyll (it would drop paths such as vendor/).
await writeFile(join(OUT, '.nojekyll'), '');

// There is no /api/config here, so the version travels with the page. It is derived from git: the tag names the
// release, the commits after it add "+N", and the commit id says exactly what is deployed.
const info = readVersionInfo(ROOT);
await writeFile(join(OUT, 'version.json'), `${JSON.stringify({ version: info.version, base: info.base, commit: info.commit, builtAt: new Date().toISOString() })}\n`);
console.log(`Static build for v${info.version} (${info.commit}) in ${OUT}: public/ copied, ${VENDOR.length} vendor files, ${sampleFiles.length} sample invoices, .nojekyll written.`);
