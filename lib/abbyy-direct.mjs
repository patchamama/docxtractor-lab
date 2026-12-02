// What the direct conversion with the ABBYY engine accepts, and how its results become the files the user asked for.
// Markdown is not an ABBYY format: it is written from ABBYY's XML export (lines, boxes and tables).
import { blocksFromAbbyyXml } from './abbyy-xml.mjs';
import { renderMarkdown } from './ocr-export.mjs';

export const DIRECT_LANGUAGES = ['German', 'English', 'French', 'Spanish', 'Italian'];
export const DIRECT_FORMATS = ['docx', 'html', 'rtf', 'xlsx', 'odt', 'txt', 'md', 'xml'];
export const DIRECT_INPUT = /\.(pdf|tiff?|png|jpe?g|bmp)$/i;

// The formats to ask the engine for: md needs the XML export.
export function engineFormats(formats) {
  return [...new Set(formats.map((f) => (f === 'md' ? 'xml' : f)))];
}

// The engine's files -> the requested ones, in the requested order.
export function finishFiles(result, requested) {
  const byFormat = new Map((result.files ?? []).map((f) => [f.format, f]));
  const files = [];
  for (const format of requested) {
    if (format === 'md') {
      const xml = byFormat.get('xml');
      if (!xml) continue;
      const markdown = Buffer.from(renderMarkdown(blocksFromAbbyyXml(Buffer.from(xml.base64, 'base64').toString('utf8')).map((p) => p.blocks)), 'utf8');
      files.push({ format: 'md', size: markdown.length, base64: markdown.toString('base64') });
    } else if (byFormat.has(format)) {
      files.push(byFormat.get(format));
    }
  }
  return { ...result, files };
}
