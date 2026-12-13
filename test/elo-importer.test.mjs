import test from 'node:test';
import assert from 'node:assert/strict';
import { createIxSimulator, DX_FIELDS } from '../lib/simulator.mjs';
import { createElo, sendViaIxImporter, readObject } from '../lib/elo.mjs';
import { createImporter, ensureInvoiceForm } from '../lib/elo-importer.mjs';
import { sampleInvoices, invoicePdf } from '../lib/invoice.mjs';

test('the importer of the Docker installation answers documents sent to a plain ELO', async (t) => {
  // An ELO without DocXtractor: the simulator of the Indexserver with its own importer switched off.
  const ix = createIxSimulator({ delayMs: 1, importer: false });
  await new Promise((done) => ix.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => ix.close(done)));
  const elo = createElo({ eloUrl: `http://127.0.0.1:${ix.address().port}/ix-sim`, eloUser: 'u', eloPassword: 'p' });
  const invoice = sampleInvoices()[0];
  const sent = await sendViaIxImporter(elo, { name: 'a.pdf', base64: invoicePdf(invoice).toString('base64') });
  const importer = createImporter({ elo: () => elo, settings: () => ({ provider: 'rules' }) });
  assert.equal(await importer.poll(), 1);
  const { fields } = await readObject(elo, sent.containerId);
  assert.equal(fields.DX_STATUS, 'Done');
  assert.equal(fields.ACCOUNTING_NUMBER, invoice.number);
  assert.equal(await importer.poll(), 0);
});

test('the invoice form is created only when the repository has none', async () => {
  const calls = [];
  const elo = (exists) => ({ parentId: '1', call: async (operation, body) => {
    calls.push([operation, body]);
    if (operation === 'createSord') return { maskNames: exists ? [{ id: 5, name: 'Beleg' }] : [] };
    if (operation === 'createDocMask') return { lines: [] };
    if (operation === 'checkoutDocMask') return { id: 5, lines: (exists === 'partial' ? ['DX_STATUS'] : DX_FIELDS).map((key, id) => ({ key, id })) };
    return 9;
  } });
  assert.deepEqual(await ensureInvoiceForm(elo(true)), { created: false });
  assert.ok(!calls.some(([o]) => o === 'checkinDocMask'));
  assert.deepEqual(await ensureInvoiceForm(elo(false)), { created: true });
  let [, saved] = calls.find(([o]) => o === 'checkinDocMask');
  assert.equal(saved.docMask.name, 'Beleg');
  assert.ok(saved.docMask.lines.some((l) => l.key === 'DX_STATUS'));
  calls.length = 0;
  const { added } = await ensureInvoiceForm(elo('partial'));
  assert.equal(added.length, DX_FIELDS.length - 1);
  [, saved] = calls.find(([o]) => o === 'checkinDocMask');
  assert.equal(new Set(saved.docMask.lines.map((l) => l.id)).size, DX_FIELDS.length);
});
