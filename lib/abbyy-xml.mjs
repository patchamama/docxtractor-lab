// Reads the XML that the ABBYY FineReader Engine exports (FineReader10 schema): text blocks with lines and their
// boxes, and tables with rows and cells. The result uses the same blocks as lib/ocr-export.mjs
// ({ type: 'heading' | 'paragraph' | 'table' }), so Markdown, HTML and Word can be written from it.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, name) => {
  if (name.startsWith('#x')) return String.fromCodePoint(parseInt(name.slice(2), 16));
  if (name.startsWith('#')) return String.fromCodePoint(Number(name.slice(1)));
  return ENTITIES[name] ?? whole;
});

function element(name, attrs) {
  return {
    name, attrs, children: [], texts: [],
    all(tag) { return this.children.filter((c) => c.name === tag); },
    text() { return this.texts.join('') + this.children.map((c) => c.text()).join(''); },
  };
}

// A small XML reader: enough for the engine's export (no CDATA, no DTD).
export function parseXml(source) {
  const root = element('#root', {});
  const stack = [root];
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  for (const m of source.replace(/^﻿/, '').matchAll(token)) {
    const [, close, open, rawAttrs, selfClosing, text] = m;
    if (close) {
      if (stack.length > 1) stack.pop();
    } else if (open) {
      const attrs = {};
      for (const a of (rawAttrs ?? '').matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = decode(a[2]);
      const node = element(open, attrs);
      stack.at(-1).children.push(node);
      if (!selfClosing) stack.push(node);
    } else if (text !== undefined && stack.length > 1) {
      stack.at(-1).texts.push(decode(text));
    }
  }
  return root.children[0] ?? root;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

const parText = (par) => par.all('line').map((line) => line.text().trim()).filter(Boolean).join(' ');
const lineHeights = (block) => block.all('text').flatMap((t) => t.all('par')).flatMap((p) => p.all('line')).map((l) => Number(l.attrs.b) - Number(l.attrs.t)).filter((h) => h > 0);

function textBlocks(block, normal) {
  const out = [];
  for (const par of block.all('text').flatMap((t) => t.all('par'))) {
    const text = parText(par);
    if (!text) continue;
    const lines = par.all('line');
    const height = lines.length === 1 ? Number(lines[0].attrs.b) - Number(lines[0].attrs.t) : 0;
    if (normal && height >= normal * 1.4) {
      out.push({ type: 'heading', level: height >= normal * 1.8 ? 1 : 2, text });
    } else if (out.at(-1)?.type === 'paragraph') {
      out.at(-1).lines.push(text);
    } else {
      out.push({ type: 'paragraph', lines: [text] });
    }
  }
  return out;
}

// Rows without merged cells and with the same number of cells make a table; the others are written as lines.
function tableBlocks(block) {
  const rows = block.all('row').map((row) => {
    const cells = row.all('cell');
    return {
      cells: cells.map((c) => c.all('text').flatMap((t) => t.all('par')).map(parText).filter(Boolean).join(' ')),
      merged: cells.some((c) => Number(c.attrs.colSpan ?? 1) > 1 || Number(c.attrs.rowSpan ?? 1) > 1),
    };
  });
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length >= 2) out.push({ type: 'table', rows: run.map((r) => r.cells), header: !isDataRow(run[0].cells) });
    else for (const r of run) pushLine(out, r.cells.filter(Boolean).join('  '));
    run = [];
  };
  for (const row of rows) {
    if (!row.merged && row.cells.length >= 2 && (!run.length || run[0].cells.length === row.cells.length)) {
      run.push(row);
    } else {
      flush();
      if (!row.merged && row.cells.length >= 2) run.push(row);
      else pushLine(out, row.cells.filter(Boolean).join('  '));
    }
  }
  flush();
  return out;
}

// A row of amounts and numbers is data: a table that starts with one has no header row.
const isDataRow = (cells) => cells.filter((c) => /^[\d.,]+( ?(%|EUR|€))?$/.test(c.trim())).length >= 2;

function pushLine(blocks, text) {
  if (!text) return;
  if (blocks.at(-1)?.type === 'paragraph') blocks.at(-1).lines.push(text);
  else blocks.push({ type: 'paragraph', lines: [text] });
}

// -> [{ blocks }] one entry per page.
export function blocksFromAbbyyXml(xml) {
  const root = parseXml(xml);
  return root.all('page').map((page) => {
    const blocks = page.all('block');
    const normal = median(blocks.filter((b) => b.attrs.blockType === 'Text').flatMap(lineHeights));
    const out = [];
    for (const block of blocks) {
      if (block.attrs.blockType === 'Text') out.push(...textBlocks(block, normal));
      else if (block.attrs.blockType === 'Table') out.push(...tableBlocks(block));
    }
    return { blocks: out };
  });
}
