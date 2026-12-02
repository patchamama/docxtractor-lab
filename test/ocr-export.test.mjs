import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { layoutPage, toMarkdown, toHtml, toDocx } from '../lib/ocr-export.mjs';

// One page as the OCR returns it: words with a box in pixels. 30 px letters, a 60 px title, one table of three columns.
const word = (text, left, top, height = 30, width = text.length * 18) => ({ text, left, top, right: left + width, bottom: top + height });
const page = {
  width: 1240, height: 900,
  words: [
    word('Rechnung', 100, 50, 60, 300),
    word('Rechnungs-Nr.:', 100, 150), word('AW2026-7731', 400, 150),
    word('Lieferdatum:', 100, 190), word('22.11.2026', 400, 190),
    word('Pos', 100, 320), word('Artikel', 300, 320), word('Betrag', 700, 320),
    word('1', 100, 360), word('Monitor', 300, 360), word('27', 460, 360), word('Zoll', 520, 360), word('219,00', 700, 360),
    word('2', 100, 400), word('Tastatur', 300, 400), word('99,80', 700, 400),
    word('Zahlbar', 100, 560), word('in', 250, 560), word('14', 300, 560), word('Tagen.', 350, 560),
  ],
};

test('words become lines, and lines become a heading, paragraphs and a table', () => {
  const blocks = layoutPage(page);
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'paragraph', 'table', 'paragraph']);
  assert.equal(blocks[0].text, 'Rechnung');
  assert.deepEqual(blocks[1].lines, ['Rechnungs-Nr.:  AW2026-7731', 'Lieferdatum:  22.11.2026']);
  assert.deepEqual(blocks[2].rows, [['Pos', 'Artikel', 'Betrag'], ['1', 'Monitor 27 Zoll', '219,00'], ['2', 'Tastatur', '99,80']]);
  assert.equal(blocks[3].lines[0], 'Zahlbar in 14 Tagen.');
});

test('Markdown has a heading, a table with its separator row and the paragraphs', () => {
  const md = toMarkdown([page]);
  assert.match(md, /^# Rechnung$/m);
  assert.match(md, /^\| Pos \| Artikel \| Betrag \|$/m);
  assert.match(md, /^\| --- \| --- \| --- \|$/m);
  assert.match(md, /^\| 1 \| Monitor 27 Zoll \| 219,00 \|$/m);
  assert.match(md, /Zahlbar in 14 Tagen\./);
});

test('HTML escapes the text and has a table and a heading', () => {
  const html = toHtml([{ ...page, words: [...page.words, word('<b>&', 100, 700)] }], { title: 'a & b' });
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /<title>a &amp; b<\/title>/);
  assert.match(html, /<h1>Rechnung<\/h1>/);
  assert.match(html, /<table>[\s\S]*<td>Monitor 27 Zoll<\/td>[\s\S]*<\/table>/);
  assert.match(html, /&lt;b&gt;&amp;/);
  assert.doesNotMatch(html, /<b>&/);
});

// A tiny reader for the zip the exporter writes: enough to prove that a word processor can open its parts.
function readZip(buffer) {
  const entries = {};
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const crc = buffer.readUInt32LE(offset + 14);
    const size = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString('utf8');
    const start = offset + 30 + nameLength + extraLength;
    const raw = buffer.subarray(start, start + size);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    assert.equal(zlib.crc32(data), crc, `crc of ${name}`);
    entries[name] = data.toString('utf8');
    offset = start + size;
  }
  return entries;
}

test('the Word file is a zip with the parts Word needs, the text, a table and a heading', () => {
  const docx = toDocx([page]);
  const parts = readZip(docx);
  assert.deepEqual(Object.keys(parts).sort(), ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
  const body = parts['word/document.xml'];
  assert.match(body, /<w:tbl>/);
  assert.match(body, /<w:t[^>]*>Monitor 27 Zoll<\/w:t>/);
  assert.match(body, /<w:b\/>[\s\S]*Rechnung/);
  assert.match(parts['[Content_Types].xml'], /wordprocessingml\.document\.main\+xml/);
  assert.ok(docx.readUInt32LE(docx.length - 22) === 0x06054b50, 'ends with the zip end-of-directory record');
});

test('several pages are separated: a page break in Word, a rule in HTML and Markdown', () => {
  const two = [page, { ...page, words: [word('Seite', 100, 50, 60, 200), word('zwei', 100, 150)] }];
  assert.match(readZip(toDocx(two))['word/document.xml'], /w:br w:type="page"/);
  assert.match(toHtml(two), /<hr>/);
  assert.match(toMarkdown(two), /^---$/m);
});
