// Assembles the site that GitHub Pages publishes: everything in public/, plus the vendor files the pages load from
// node_modules (they are not in the repository). No server code, no runtime data, no secrets.
//   node scripts/build-static.mjs [output-directory]
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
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
// Pages must not run the files through Jekyll (it would drop paths such as vendor/).
await writeFile(join(OUT, '.nojekyll'), '');

const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
// There is no /api/config here, so the version travels with the page.
await writeFile(join(OUT, 'version.json'), `${JSON.stringify({ version })}\n`);
console.log(`Static build for v${version} in ${OUT}: public/ copied, ${VENDOR.length} vendor files, .nojekyll written.`);
