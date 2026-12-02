import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sampleInvoices } from '../lib/invoice.mjs';
import { ciiXml, packageAs, embeddedXml, zugferdPdf } from '../lib/einvoice.mjs';
import { extract, validateResult, parseModelJson, buildPrompt, pdfText, SCHEMAS } from '../lib/extract.mjs';
import { createSimulatorBridge, createIxSimulator } from '../lib/simulator.mjs';
import { planStacks } from '../lib/stack.mjs';
import { parseAnalysisJson } from '../lib/results.mjs';
import { evaluate, analysisValues } from '../public/expect.js';
import { createElo, sendViaIxImporter, readObject, textreaderExtract } from '../lib/elo.mjs';

const samples = sampleInvoices(new Date('2026-11-30T12:00:00Z'));
const values = (analysis) => analysisValues(parseAnalysisJson(JSON.stringify(analysis)));

test('the schema is the real DocXtractor one: 63 fields and 3 tables', () => {
  assert.equal(SCHEMAS.invoice.fields.length, 63);
  assert.deepEqual(Object.keys(SCHEMAS.invoice.tables).sort(), ['InvoiceItems', 'Orders', 'TermOfPayment']);
});

test('XML and ZUGFeRD round-trip to every expected DocXtractor value', async () => {
  for (const invoice of samples) {
    for (const format of ['xml', 'zugferd']) {
      const packaged = packageAs(invoice, format);
      const result = await extract({ name: packaged.fileName, base64: packaged.base64 });
      const verdict = evaluate(packaged.expected.docxtractor, values(result.analysis));
      assert.deepEqual(verdict.rows.filter((r) => r.status !== 'match'), [], `${invoice.id} ${format}`);
      assert.ok(result.modelFormat.valid && result.resultFormat.valid);
    }
  }
});

test('the ZUGFeRD PDF embeds the XML and keeps a consistent cross-reference table', () => {
  const pdf = zugferdPdf(samples[0]);
  assert.equal(embeddedXml(pdf), ciiXml(samples[0], { profile: 'zugferd' }));
  const source = pdf.toString('latin1');
  const offsets = [...source.matchAll(/^(\d{10}) 00000 n /gm)];
  assert.equal(offsets.length, 9);
  offsets.forEach((m, i) => assert.ok(source.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
  assert.match(pdfText(pdf), /Rechnungsbetrag/);
  assert.doesNotMatch(pdfText(pdf), /CrossIndustryInvoice/);
});

test('XML keeps special characters', () => {
  const invoice = { ...samples[0], number: 'A&<B>"1' };
  assert.match(ciiXml(invoice), /A&amp;&lt;B&gt;&quot;1/);
});

test('validation reports every missing, unknown and mistyped entry', () => {
  const report = validateResult({ fields: { INV_NUMBER: '1', MADE_UP: 'x', INV_DATE: { wrong: 1 } }, tables: { InvoiceItems: [{ INVI_POS_NO: 1 }] } });
  assert.equal(report.valid, false);
  assert.equal(report.missingFields.length, 61);
  assert.deepEqual(report.unknownFields, ['MADE_UP']);
  assert.deepEqual(report.wrongTypes, ['INV_DATE']);
  assert.deepEqual(report.missingTables.sort(), ['Orders', 'TermOfPayment']);
  assert.ok(report.missingColumns.includes('InvoiceItems.INVI_ARTICLE_NO'));
  assert.equal(validateResult(null).valid, false);
});

test('an incomplete model answer is reported, while the envelope still has every entry', async () => {
  for (const [provider, wrap] of [
    ['anthropic', (t) => ({ content: [{ type: 'text', text: t }] })],
    ['openai', (t) => ({ choices: [{ message: { content: t } }] })],
    ['ollama', (t) => ({ message: { content: t } })],
  ]) {
    let sent;
    const fakeFetch = async (url, init) => {
      sent = { url, headers: init.headers, body: JSON.parse(init.body) };
      return new Response(JSON.stringify(wrap('```json\n{"fields":{"INV_NUMBER":"X-1"}}\n```')));
    };
    const packaged = packageAs(samples[0], 'xml');
    const result = await extract({ name: packaged.fileName, base64: packaged.base64 }, { provider, model: 'm', apiKey: 'secret-key' }, {}, fakeFetch);
    assert.equal(result.modelFormat.valid, false, provider);
    assert.equal(result.modelFormat.missingFields.length, 62, provider);
    assert.equal(result.resultFormat.valid, true, provider);
    assert.equal(values(result.analysis).INV_NUMBER, 'X-1');
    assert.match(JSON.stringify(sent.body), /EVERY name listed/);
    if (provider === 'anthropic') assert.equal(sent.headers['x-api-key'], 'secret-key');
    if (provider === 'ollama') assert.doesNotMatch(JSON.stringify(sent), /secret-key/);
  }
});

test('LLM errors do not echo the API key, and missing settings are refused', async () => {
  const file = { name: 'a.xml', base64: Buffer.from('<a/>').toString('base64') };
  await assert.rejects(extract(file, { provider: 'openai', model: 'm', apiKey: 'sk-secret' }, {}, async () => new Response('bad sk-secret', { status: 401 })), (e) => !e.message.includes('sk-secret'));
  await assert.rejects(extract(file, { provider: 'anthropic' }), /API key/);
  await assert.rejects(extract(file, { provider: 'ollama' }), /model/);
  await assert.rejects(extract(file, { provider: 'rules' }, { documentType: 'contract' }), /only reads invoices/);
  assert.throws(() => parseModelJson('no json'), /no JSON/);
  assert.match(buildPrompt('contract'), /CON_NOTICE_PERIOD/);
});

test('the simulator speaks the Exchange protocol, including errors and path safety', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dxsim-'));
  try {
    const sim = createSimulatorBridge(root, { delayMs: 1 });
    const packaged = packageAs(samples[2], 'zugferd');
    const [stack] = planStacks([{ name: packaged.fileName, base64: packaged.base64 }], { subsystem: 'Invoice', category: 'Invoice' });
    await sim.run('submit', stack);
    let state;
    for (let i = 0; i < 200; i += 1) {
      state = await sim.run('stack', { subsystem: 'Invoice', stackId: stack.stackId });
      if (state.results.length) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.deepEqual(state.triggers.map((t) => t.state), ['sf_import_finished']);
    assert.equal(parseAnalysisJson(Buffer.from(state.results[0].base64, 'base64').toString()).meta.taskId, stack.stackId);

    // A hostile import.xml written by an external sender must not read outside the stack.
    await mkdir(join(root, 'Invoice', 'Exchange', 'EVIL'));
    await writeFile(join(root, 'Invoice', 'Exchange', 'EVIL', 'import.xml'), '<STACK><IMAGE LocationID="../../../secret.xml"/></STACK>');
    await writeFile(join(root, 'Invoice', 'Exchange', 'EVIL.sf_import_start'), '');
    await sim.processPending();
    assert.ok((await readdir(join(root, 'Invoice', 'Exchange'))).includes('EVIL.sf_import_reading_error'));
    await assert.rejects(sim.run('file', { subsystem: 'Invoice', stackId: 'EVIL', name: '..\\..\\..\\secret' }), /outside/);
    await assert.rejects(sim.run('license', {}), /no "license" action/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the unchanged lab ELO client works against the Indexserver simulator', async () => {
  const server = createIxSimulator({ delayMs: 1 });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const elo = createElo({ eloUrl: `http://127.0.0.1:${server.address().port}/ix-sim`, eloUser: 'x', eloPassword: 'y' });
    const packaged = packageAs(samples[1], 'zugferd');
    const sent = await sendViaIxImporter(elo, { name: packaged.fileName, base64: packaged.base64 });
    let object;
    for (let i = 0; i < 200; i += 1) {
      object = await readObject(elo, sent.containerId);
      if (object.fields.DX_STATUS === 'Done') break;
      await new Promise((r) => setTimeout(r, 10));
    }
    const verdict = evaluate(packaged.expected.elo.filter((r) => r.field !== 'ACCOUNTING_DUE_DATE'), object.fields);
    assert.deepEqual(verdict.rows.filter((r) => r.status !== 'match'), []);
    const text = await textreaderExtract(elo, { name: packaged.fileName, base64: packaged.base64, intervalMs: 5 });
    assert.equal(evaluate(packaged.expected.textreader, text.text).percent, 100);
  } finally {
    server.close();
  }
});

test('the Textreader returns the preview PDF of a non-PDF document, and says when the source is itself a PDF or the preview is not ready', async () => {
  const run = async (options, file, extract = {}) => {
    const server = createIxSimulator({ delayMs: 1, ...options });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    try {
      const elo = createElo({ eloUrl: `http://127.0.0.1:${server.address().port}/ix-sim`, eloUser: 'x', eloPassword: 'y' });
      return await textreaderExtract(elo, { ...file, intervalMs: 5, ...extract });
    } finally { server.close(); }
  };
  const note = { name: 'note.html', base64: Buffer.from('Hello preview').toString('base64') };
  const ready = await run({}, note);
  assert.equal(ready.previewState, 'ready');
  assert.equal(Buffer.from(ready.preview.base64, 'base64').subarray(0, 4).toString(), '%PDF');
  assert.equal(ready.preview.ext, 'pdf');
  assert.equal(ready.text, 'Hello preview');

  const pdf = await run({}, { name: 'a.pdf', base64: packageAs(samples[0], 'pdf').base64 });
  assert.equal(pdf.previewState, 'source');
  assert.equal(pdf.preview, null);

  const plain = await run({}, { name: 'note.txt', base64: Buffer.from('Hello text').toString('base64') });
  assert.equal(plain.previewState, 'source');
  assert.equal(plain.preview, null);

  const late = await run({ previews: false }, note, { previewTimeoutMs: 30 });
  assert.equal(late.previewState, 'not-ready');
  assert.equal(late.preview, null);
  assert.equal(late.text, 'Hello preview');
});
