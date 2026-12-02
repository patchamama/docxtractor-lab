import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCharPositions, wordsFromChars, ocrPositions } from '../lib/ocr-positions.mjs';

const utf16 = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
const sample = [
  '<page no=0 count=6>',
  '<ch idx=0 c=E org=E l=63 t=67, r=85 b=96 />',
  '<ch idx=1 c=L org=L l=90 t=67, r=110 b=96 />',
  '<ch idx=2 c=  org=  l=111 t=67, r=121 b=96 />',
  '<ch idx=3 c=1 org=7 l=150 t=67, r=160 b=96 />',
  '<ch idx=4 c=2 org=2 l=40 t=120, r=60 b=150 />',
  '<ch idx=5 c=  org=  l=0 t=0, r=0 b=0 />',
  '</page>',
].join('\r\n');

test('the character stream is parsed into boxes, keeping the recognised and the original character', () => {
  const { pages } = parseCharPositions(utf16(sample));
  assert.equal(pages.length, 1);
  assert.equal(pages[0].no, 0);
  assert.deepEqual(pages[0].chars[0], { c: 'E', org: 'E', left: 63, top: 67, right: 85, bottom: 96 });
  assert.equal(pages[0].chars[2].c, ' ');
  assert.equal(pages[0].chars[3].org, '7');
});

test('words are built from the characters; spaces, new lines and empty boxes end a word', () => {
  const { pages } = parseCharPositions(utf16(sample));
  const words = wordsFromChars(pages[0].chars);
  assert.deepEqual(words.map((w) => w.text), ['EL', '1', '2']);
  assert.deepEqual({ left: words[0].left, top: words[0].top, right: words[0].right, bottom: words[0].bottom }, { left: 63, top: 67, right: 110, bottom: 96 });
});

test('processOcr is asked for the XML character format and its stream is downloaded from the REST path', async () => {
  const seen = {};
  const elo = {
    call: async (operation, body) => { seen.operation = operation; seen.body = body; return { recognizeFile: { width: 1240, height: 900, textData: { contentType: 'application/ocr-charpos', stream: { url: 'getstream?serverid=0&messageid=0&streamid=1' } } } }; },
    download: async (url) => { seen.url = url; return utf16(sample); },
    base: 'http://elo/ix-Contelo',
  };
  const result = await ocrPositions(elo, { name: 'scan.PNG', base64: Buffer.from('x').toString('base64'), language: 'German' });
  assert.equal(seen.operation, 'processOcr');
  assert.equal(seen.body.ocrInfo.recognizeFile.outputFormat, 7);
  assert.equal(seen.body.ocrInfo.recognizeFile.imageData.contentType, '.png');
  assert.deepEqual(seen.body.ocrInfo.recognizeFile.recognizeLangs, ['German']);
  assert.equal(seen.url, 'http://elo/ix-Contelo/rest/getstream?serverid=0&messageid=0&streamid=1');
  assert.equal(result.width, 1240);
  assert.equal(result.height, 900);
  assert.equal(result.characters, 5);
  assert.deepEqual(result.words.map((w) => w.text), ['EL', '1', '2']);
  await assert.rejects(ocrPositions(elo, { name: 'x.docx', base64: 'eA==' }), /Unsupported file type/);
});

import { invoiceImageLines } from '../lib/invoice-image.mjs';
import { sampleInvoices, germanAmount, germanDate } from '../lib/invoice.mjs';

test('every sample invoice has the lines to paint it as an image: vendor, number, dates, items and totals', () => {
  for (const inv of sampleInvoices()) {
    const text = invoiceImageLines(inv).map((l) => l.text ?? '').join('\n');
    for (const expected of [inv.vendor.name, inv.vendor.vatId, inv.number, germanDate(inv.date), germanAmount(inv.totals.gross), inv.vendor.iban, inv.recipient.name, inv.items.at(-1).article]) {
      assert.ok(text.includes(expected), `${inv.id} lacks ${expected}`);
    }
    assert.equal(invoiceImageLines(inv).filter((l) => (l.text ?? '').includes(' x ')).length, inv.items.length);
  }
});

import { createApp } from '../server.mjs';

test('pdf.js and its worker are served as JavaScript so the browser can turn a PDF into an image', async () => {
  const server = createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    for (const route of ['/vendor/pdf.mjs', '/vendor/pdf.worker.mjs', '/pdfimage.js']) {
      const res = await fetch(`http://127.0.0.1:${server.address().port}${route}`);
      assert.equal(res.status, 200, route);
      assert.match(res.headers.get('content-type'), /javascript/, route);
      assert.ok((await res.text()).length > 500, route);
    }
  } finally { server.close(); }
});

test('a word also ends where the next character is on another line or far to the right, even without a space', () => {
  const box = (c, left, top, right, bottom) => ({ c, org: c, left, top, right, bottom });
  const words = wordsFromChars([
    box('a', 10, 10, 20, 30), box('b', 22, 10, 32, 30), // one word
    box('c', 200, 10, 210, 30),                           // same line, far to the right (another column)
    box('d', 212, 12, 222, 32),                           // continues "c"
    box('e', 214, 60, 224, 80),                           // below: the next line, to the right of the previous character
  ]);
  assert.deepEqual(words.map((w) => w.text), ['ab', 'cd', 'e']);
  assert.deepEqual({ top: words[1].top, bottom: words[1].bottom }, { top: 10, bottom: 32 });
});

test('punctuation, whose box is short, stays inside its word', () => {
  const box = (c, left, top, right, bottom) => ({ c, org: c, left, top, right, bottom });
  const words = wordsFromChars([
    box('C', 10, 10, 30, 40), box('B', 32, 10, 52, 40), box('-', 54, 26, 62, 28), box('2', 64, 10, 84, 40), // CB-2
    box('5', 120, 10, 140, 40), box(',', 142, 36, 146, 46), box('5', 148, 10, 168, 40),                      // 5,5 (comma hangs below)
  ]);
  assert.deepEqual(words.map((w) => w.text), ['CB-2', '5,5']);
});
