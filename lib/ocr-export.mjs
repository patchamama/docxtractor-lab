// Builds Word, HTML and Markdown documents from the words the OCR found, using their positions:
// words on the same height make a line, wide gaps split a line into cells, big letters make a heading,
// consecutive lines with the same number of cells make a table, and a larger vertical gap starts a paragraph.
import zlib from 'node:zlib';

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};
const COLUMN_GAP = 1.2; // a gap wider than this many letter heights separates cells
const PARAGRAPH_GAP = 0.9; // a vertical gap wider than this many letter heights starts a paragraph
const HEADING_RATIO = 1.4; // letters this much taller than the median are a heading

function buildLines(words) {
  const sorted = words.filter((w) => w.text?.trim()).sort((a, b) => (a.top + a.bottom) - (b.top + b.bottom));
  const lines = [];
  for (const w of sorted) {
    const centre = (w.top + w.bottom) / 2;
    const line = lines.at(-1);
    if (line && Math.abs(centre - line.centre) < Math.max(line.height, w.bottom - w.top) / 2) {
      line.words.push(w);
      line.centre = line.words.reduce((s, x) => s + (x.top + x.bottom) / 2, 0) / line.words.length;
    } else {
      lines.push({ words: [w], centre, height: 0 });
    }
  }
  for (const line of lines) {
    line.words.sort((a, b) => a.left - b.left);
    line.height = median(line.words.map((w) => w.bottom - w.top));
    line.top = Math.min(...line.words.map((w) => w.top));
    line.bottom = Math.max(...line.words.map((w) => w.bottom));
    line.cells = [];
    for (const w of line.words) {
      const cell = line.cells.at(-1);
      if (cell && w.left - cell.right <= line.height * COLUMN_GAP) { cell.text += ` ${w.text}`; cell.right = Math.max(cell.right, w.right); } else line.cells.push({ text: w.text, right: w.right });
    }
    line.text = line.cells.map((c) => c.text).join('  ');
  }
  return lines;
}

// Page -> blocks: { type: 'heading', level, text } | { type: 'paragraph', lines } | { type: 'table', rows }
export function layoutPage({ words }) {
  const lines = buildLines(words);
  const normal = median(lines.map((l) => l.height));
  const blocks = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.cells.length === 1 && normal && line.height >= normal * HEADING_RATIO) {
      blocks.push({ type: 'heading', level: line.height >= normal * 1.8 ? 1 : 2, text: line.text });
      index += 1;
      continue;
    }
    if (line.cells.length >= 3) {
      let end = index;
      while (end + 1 < lines.length && lines[end + 1].cells.length === line.cells.length) end += 1;
      if (end > index) {
        blocks.push({ type: 'table', rows: lines.slice(index, end + 1).map((l) => l.cells.map((c) => c.text)) });
        index = end + 1;
        continue;
      }
    }
    const paragraph = { type: 'paragraph', lines: [line.text] };
    let previous = line;
    index += 1;
    while (index < lines.length) {
      const next = lines[index];
      const heading = next.cells.length === 1 && normal && next.height >= normal * HEADING_RATIO;
      const row = next.cells.length >= 3 && lines[index + 1]?.cells.length === next.cells.length;
      if (heading || row || next.top - previous.bottom > previous.height * PARAGRAPH_GAP) break;
      paragraph.lines.push(next.text);
      previous = next;
      index += 1;
    }
    blocks.push(paragraph);
  }
  return blocks;
}

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeXml = escapeHtml;

// The render functions take pages of blocks (from layoutPage here, from lib/abbyy-xml.mjs for ABBYY's own XML).
export const toMarkdown = (pages) => renderMarkdown(pages.map(layoutPage));
export const toHtml = (pages, options) => renderHtml(pages.map(layoutPage), options);
export const toDocx = (pages) => renderDocx(pages.map(layoutPage));

export function renderMarkdown(pagesBlocks) {
  const cell = (text) => String(text).replace(/\|/g, '\\|');
  return pagesBlocks.map((blocks) => blocks.map((block) => {
    if (block.type === 'heading') return `${'#'.repeat(block.level)} ${block.text}`;
    if (block.type === 'table') {
      // A table that starts with data (no header row) gets an empty header, so a data row is not shown as the header.
      const noHeader = block.header === false;
      const head = noHeader ? block.rows[0].map(() => '') : block.rows[0];
      const rows = noHeader ? block.rows : block.rows.slice(1);
      return [`| ${head.map(cell).join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
    }
    return block.lines.join('  \n');
  }).join('\n\n')).join('\n\n---\n\n') + '\n';
}

export function renderHtml(pagesBlocks, { title = 'Document' } = {}) {
  const body = pagesBlocks.map((blocks) => blocks.map((block) => {
    if (block.type === 'heading') return `<h${block.level}>${escapeHtml(block.text)}</h${block.level}>`;
    if (block.type === 'table') {
      const noHeader = block.header === false;
      const head = noHeader ? [] : block.rows[0];
      const rows = noHeader ? block.rows : block.rows.slice(1);
      return `<table>\n${noHeader ? '' : `<thead><tr>${head.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>\n`}<tbody>\n${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('\n')}\n</tbody>\n</table>`;
    }
    return `<p>${block.lines.map(escapeHtml).join('<br>\n')}</p>`;
  }).join('\n')).join('\n<hr>\n');
  return `<!doctype html>\n<html lang="de">\n<head>\n<meta charset="utf-8">\n<title>${escapeHtml(title)}</title>\n<style>body{font-family:Arial,sans-serif;max-width:60em;margin:2em auto}table{border-collapse:collapse}th,td{border:1px solid #999;padding:.25em .6em;text-align:left}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

const run = (text, { bold = false, size = 0 } = {}) => `<w:r>${bold || size ? `<w:rPr>${bold ? '<w:b/>' : ''}${size ? `<w:sz w:val="${size}"/>` : ''}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;

function docxBody(pagesBlocks) {
  const parts = [];
  pagesBlocks.forEach((blocks, i) => {
    if (i > 0) parts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    for (const block of blocks) {
      if (block.type === 'heading') parts.push(`<w:p>${run(block.text, { bold: true, size: block.level === 1 ? 40 : 30 })}</w:p>`);
      else if (block.type === 'table') {
        const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`).join('');
        const rows = block.rows.map((row, r) => `<w:tr>${row.map((c) => `<w:tc><w:p>${run(c, { bold: r === 0 && block.header !== false })}</w:p></w:tc>`).join('')}</w:tr>`).join('');
        parts.push(`<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr>${rows}</w:tbl><w:p/>`);
      } else parts.push(`<w:p>${block.lines.map((line) => run(line)).join('<w:r><w:br/></w:r>')}</w:p>`);
    }
  });
  return parts.join('');
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

// A zip with only stored names and deflated data: all a .docx needs.
function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const packed = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26); local.writeUInt16LE(0, 28);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x0800, 8); entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(0, 12); entry.writeUInt16LE(0x21, 14); entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed);
    central.push(entry, nameBytes);
    offset += local.length + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

export function renderDocx(pagesBlocks) {
  return zip({
    '[Content_Types].xml': `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `${XML_HEAD}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${docxBody(pagesBlocks)}</w:body></w:document>`,
  });
}

const TYPES = {
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  html: ['text/html; charset=utf-8', 'html'],
  md: ['text/markdown; charset=utf-8', 'md'],
};

// Used by the route: { pages: [{ words }], name, format } -> a file the browser can save.
export function exportPages({ pages, name = 'document', format }) {
  if (!Object.hasOwn(TYPES, format)) throw new Error('Choose docx, html or md');
  if (!Array.isArray(pages) || !pages.length || pages.length > 100) throw new Error('Send between 1 and 100 pages of words');
  const clean = pages.map((p) => ({ words: (p.words ?? []).slice(0, 20000).map((w) => ({ text: String(w.text ?? ''), left: Number(w.left), top: Number(w.top), right: Number(w.right), bottom: Number(w.bottom) })) }));
  const title = String(name).replace(/\.[^.]+$/, '');
  const content = format === 'docx' ? toDocx(clean) : Buffer.from(format === 'html' ? toHtml(clean, { title }) : toMarkdown(clean), 'utf8');
  return { fileName: `${title}.${TYPES[format][1]}`, contentType: TYPES[format][0], base64: content.toString('base64') };
}
