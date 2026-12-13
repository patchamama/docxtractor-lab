import test from 'node:test';
import assert from 'node:assert/strict';
import { extract } from '../lib/extract.mjs';
import { sampleInvoices, invoicePdf, expectedDocXtractor } from '../lib/invoice.mjs';

test('the rules provider reads the PDF layout of the test invoices without any AI', async () => {
  for (const invoice of sampleInvoices()) {
    const { analysis } = await extract({ name: 'a.pdf', base64: invoicePdf(invoice).toString('base64') });
    const { fields, tables } = analysis.data.analyseresult;
    for (const { field, expected, kind } of expectedDocXtractor(invoice)) {
      const actual = field.startsWith('InvoiceItems') ? tables.InvoiceItems.rows.length - 1 : fields[field].value;
      const want = kind === 'date' ? expected.replaceAll('-', '') : expected;
      assert.equal(String(actual), String(want), `${invoice.id} ${field}`);
    }
  }
});

test('a PDF without that layout and without XML is still refused', async () => {
  const other = '%PDF-1.4\n1 0 obj<<>>stream\nBT (Hello) Tj ET\nendstream\nendobj';
  await assert.rejects(extract({ name: 'a.pdf', base64: Buffer.from(other).toString('base64') }), /No electronic invoice XML/);
});
