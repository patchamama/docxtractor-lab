// A window that shows one file of an Exchange stack: text with highlighting, logs coloured,
// PDF and images in a viewer. Everything read from the machine is inserted as text, never as HTML.
import { highlight } from './markdown.js';
import { colorLog } from './logview.js';
import { documentViewer } from './viewer.js';
import { waiting } from './wait.js';

const TEXT = /\.(xml|json|txt|csv|cfg|ini|log|sfl|sft|xsd|spl|html?|md|ya?ml|properties|sf\w*)$/i;
const IMAGE = /\.(png|jpe?g|gif|bmp|webp)$/i;
const MAX_TEXT = 400_000;
// The highlighter slows down sharply on very large inputs: bigger files are shown as plain text.
const MAX_HIGHLIGHT = 100_000;

export const decodeText = (bytes) => {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
};

// The kind of file decides how it is shown.
export function kindOf(name) {
  if (/\.pdf$/i.test(name)) return 'pdf';
  if (IMAGE.test(name)) return 'image';
  if (/\.tiff?$/i.test(name)) return 'tiff';
  if (/\.(log|sfl)$/i.test(name)) return 'log';
  if (/\.xml$/i.test(name)) return 'xml';
  if (/\.json$/i.test(name)) return 'json';
  return TEXT.test(name) ? 'text' : 'binary';
}

export async function openFileModal({ h, api, subsystem, stackId, name, onOpenFolder }) {
  const dialog = h('dialog', { class: 'file-modal' });
  const body = h('div', {}, waiting(h, `Reading ${name}...`));
  const message = h('span', { class: 'hint' });
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.append(
    h('h2', {}, name),
    h('p', { class: 'hint' }, `${subsystem} / ${stackId}`),
    h('div', { class: 'row' },
      onOpenFolder ? h('button', { onclick: async () => { message.textContent = ''; message.textContent = await onOpenFolder(); } }, 'Open the containing folder') : null,
      h('button', { onclick: close }, 'Close'), message),
    body);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();

  try {
    const file = await api(`/api/file?subsystem=${encodeURIComponent(subsystem)}&stackId=${encodeURIComponent(stackId)}&name=${encodeURIComponent(name)}`);
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    const kind = kindOf(name);
    const download = h('button', { onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([bytes])), download: name }); a.click(); URL.revokeObjectURL(a.href); } }, `Download (${bytes.length} bytes)`);
    if (kind === 'pdf') return body.replaceChildren(h('p', {}, download), documentViewer({ name, base64: file.base64 }));
    if (kind === 'image') return body.replaceChildren(h('p', {}, download), h('img', { src: URL.createObjectURL(new Blob([bytes])), alt: name, style: 'max-width:100%' }));
    if (kind === 'tiff' || kind === 'binary') {
      return body.replaceChildren(h('p', { class: 'hint' }, kind === 'tiff' ? 'Browsers do not display TIFF images. Download the file to open it.' : 'This is not a text file.'), h('p', {}, download));
    }
    let text = decodeText(bytes);
    const cut = text.length > MAX_TEXT;
    if (cut) text = text.slice(0, MAX_TEXT);
    let shown;
    const plain = (kind === 'xml' || kind === 'json') && text.length > MAX_HIGHLIGHT;
    if (plain) {
      shown = h('pre', {}, text);
    } else if (kind === 'json') {
      let pretty = text;
      try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not valid JSON: shown as it is */ }
      shown = h('pre', { html: highlight(pretty, 'json') });
    } else if (kind === 'xml') {
      shown = h('pre', { html: highlight(text, 'xml') });
    } else if (kind === 'log') {
      shown = h('pre', { html: text.split(/\r?\n/).map((line) => colorLog(line, '')).join('\n') });
    } else {
      shown = h('pre', {}, text);
    }
    body.replaceChildren(h('p', {}, download), ...(plain ? [h('p', { class: 'hint' }, `Shown as plain text: the file is larger than ${MAX_HIGHLIGHT / 1000} KB.`)] : []), ...(cut ? [h('p', { class: 'warn' }, `Only the first ${MAX_TEXT / 1000} KB are shown.`)] : []), shown);
  } catch (error) {
    body.replaceChildren(h('p', { class: 'bad' }, `Error: ${error.message}`));
  }
}
