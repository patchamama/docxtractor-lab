import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleInvoices, randomInvoice, packageInvoice, invoicePdf, germanIban, germanDate, germanAmount } from '../lib/invoice.mjs';
import { evaluate, asNumber, analysisValues } from '../public/expect.js';

const NOW = new Date('2026-11-30T12:00:00Z');

test('there are five reference invoices with recent dates and unique numbers', () => {
  const samples = sampleInvoices(NOW);
  assert.equal(samples.length, 5);
  assert.equal(new Set(samples.map((s) => s.number)).size, 5);
  for (const s of samples) {
    const age = (NOW - new Date(`${s.date}T12:00:00Z`)) / 86_400_000;
    assert.ok(age >= 0 && age <= 14, `${s.id} is ${age} days old`);
    assert.ok(s.deliveryDate < s.date && s.dueDate > s.date);
  }
});

test('totals add up per VAT rate', () => {
  for (const s of sampleInvoices(NOW)) {
    const net = s.items.reduce((sum, i) => sum + i.total, 0);
    assert.ok(Math.abs(net - s.totals.net) < 0.005);
    assert.ok(Math.abs(s.totals.net + s.totals.tax - s.totals.gross) < 0.005);
  }
  assert.deepEqual(sampleInvoices(NOW)[2].totals.taxes.map((t) => t.rate), [19, 7]);
});

test('generated IBANs pass the modulo 97 check', () => {
  for (const s of sampleInvoices(NOW)) {
    const iban = s.vendor.iban;
    assert.equal(iban.length, 22);
    assert.equal(BigInt(`${iban.slice(4)}1314${iban.slice(2, 4)}`) % 97n, 1n);
  }
  assert.equal(germanIban('37040044', '0532013000'), 'DE89370400440532013000');
});

test('the PDF has a consistent cross-reference table and prints every expected text value', () => {
  for (const s of sampleInvoices(NOW)) {
    const pdf = invoicePdf(s).toString('latin1');
    const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
    assert.equal(pdf.slice(xref, xref + 4), 'xref');
    [...pdf.matchAll(/^(\d{10}) 00000 n /gm)].forEach((m, i) => assert.ok(pdf.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
    const printed = [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, '$1')).join(' ');
    const verdict = evaluate(packageInvoice(s).expected.textreader, printed);
    assert.deepEqual(verdict.rows.filter((r) => r.status !== 'match'), [], s.id);
  }
});

test('the generator is reproducible and validates its input', () => {
  assert.deepEqual(randomInvoice({ seed: 7, items: 5, rate: 'mixed' }, NOW), randomInvoice({ seed: 7, items: 5, rate: 'mixed' }, NOW));
  assert.equal(randomInvoice({ items: 500 }, NOW).items.length, 20);
  assert.throws(() => randomInvoice({ vendor: 'nobody' }, NOW), /Unknown vendor/);
  assert.throws(() => randomInvoice({ rate: 42 }, NOW), /VAT rate/);
  assert.throws(() => randomInvoice({ number: 'a) Tj (b' }, NOW), /invoice number/);
});

test('comparison tolerates formats but reports wrong and missing values', () => {
  assert.equal(asNumber('1.234,56 EUR'), 1234.56);
  assert.equal(asNumber('1234.56'), 1234.56);
  const verdict = evaluate([
    { field: 'a', expected: '2026-11-28', kind: 'date' }, { field: 'b', expected: 502.5, kind: 'amount' },
    { field: 'c', expected: 'DE68 6805', kind: 'code' }, { field: 'd', expected: 'X', kind: 'text' }, { field: 'e', expected: 'Y', kind: 'text' },
  ], { a: '20261128', b: '502.50', c: 'de686805', d: 'other' });
  assert.deepEqual(verdict.rows.map((r) => r.status), ['match', 'match', 'match', 'mismatch', 'missing']);
  assert.equal(verdict.percent, 60);
  assert.equal(germanDate('2026-11-28'), '28.11.2026');
  assert.equal(germanAmount(2125.88), '2.125,88');
});

test('analysis results expose the number of item rows', () => {
  const values = analysisValues({ fields: [{ name: 'A', value: 1 }], tables: [{ name: 'InvoiceItems', rows: [[], []] }] });
  assert.equal(values['InvoiceItems (rows)'], 2);
});
