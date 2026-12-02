import test from 'node:test';
import assert from 'node:assert/strict';
import { parseXml, blocksFromAbbyyXml } from '../lib/abbyy-xml.mjs';
import { renderMarkdown, renderHtml } from '../lib/ocr-export.mjs';

// A cut-down FineReader XML: a big title, a paragraph, a plain 3-column table and a table row with a merged cell.
const line = (text, t, b, l = 100, r = 900) => `<par><line baseline="${b}" l="${l}" t="${t}" r="${r}" b="${b}"><formatting lang="German">${text}</formatting></line></par>`;
const cell = (text, attrs = '') => `<cell ${attrs}><text>${line(text, 500, 530)}</text></cell>`;
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<document xmlns="http://www.abbyy.com/FineReader_xml/FineReader10-schema-v1.xml"><page width="2479" height="3508">
<block blockType="Text"><text>${line('Rechnung &amp; Co', 100, 190)}</text></block>
<block blockType="Text"><text>${line('Zahlbar in 14 Tagen.', 300, 330)}${line('Danke f&#252;r Ihren Auftrag.', 340, 370)}</text></block>
<block blockType="Table"><row>${cell('Pos')}${cell('Artikel')}${cell('Betrag')}</row><row>${cell('1')}${cell('Monitor 27 Zoll')}${cell('219,00')}</row><row>${cell('2')}${cell('Tastatur')}${cell('99,80')}</row>
<row>${cell('Summe', 'colSpan="2"')}${cell('318,80')}</row></block>
<block blockType="Picture"><region><rect l="1" t="1" r="2" b="2"/></region></block>
</page></document>`;

test('the XML reader builds elements with attributes and decoded text', () => {
  const root = parseXml('<a x="1"><b>t&amp;u &#252;</b><c/></a>');
  assert.equal(root.name, 'a');
  assert.equal(root.attrs.x, '1');
  assert.equal(root.children[0].text(), 't&u ü');
  assert.equal(root.children[1].name, 'c');
});

test('FineReader XML becomes headings, paragraphs and tables', () => {
  const [page] = blocksFromAbbyyXml(xml);
  assert.deepEqual(page.blocks.map((b) => b.type), ['heading', 'paragraph', 'table', 'paragraph']);
  assert.equal(page.blocks[0].text, 'Rechnung & Co');
  assert.deepEqual(page.blocks[1].lines, ['Zahlbar in 14 Tagen.', 'Danke für Ihren Auftrag.']);
  assert.deepEqual(page.blocks[2].rows, [['Pos', 'Artikel', 'Betrag'], ['1', 'Monitor 27 Zoll', '219,00'], ['2', 'Tastatur', '99,80']]);
  // A row with a merged cell does not fit a Markdown table: it follows as a line of text.
  assert.deepEqual(page.blocks[3].lines, ['Summe  318,80']);
});

test('those blocks render as Markdown and HTML', () => {
  const pages = blocksFromAbbyyXml(xml);
  const md = renderMarkdown(pages.map((p) => p.blocks));
  assert.match(md, /^# Rechnung & Co$/m);
  assert.match(md, /^\| 1 \| Monitor 27 Zoll \| 219,00 \|$/m);
  assert.match(md, /^Summe {2}318,80$/m);
  assert.match(renderHtml(pages.map((p) => p.blocks), { title: 't' }), /<td>Monitor 27 Zoll<\/td>/);
});

test('a table whose first row is data gets an empty header, so a data row is not shown as the header', () => {
  const data = `<document><page><block blockType="Table"><row>${cell('1')}${cell('Monitor')}${cell('219,00')}</row><row>${cell('2')}${cell('Tastatur')}${cell('99,80')}</row></block></page></document>`;
  const [page] = blocksFromAbbyyXml(data);
  assert.equal(page.blocks[0].header, false);
  const md = renderMarkdown([page.blocks]);
  assert.match(md, /^\|  \|  \|  \|$/m);
  assert.match(md, /^\| 1 \| Monitor \| 219,00 \|$/m);
  assert.doesNotMatch(renderHtml([page.blocks]), /<thead>/);
  assert.equal(blocksFromAbbyyXml(xml)[0].blocks[2].header, true, 'a real header row stays the header');
});
