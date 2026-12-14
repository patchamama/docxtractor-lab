// The FineReader page: upload PDFs (or images) and download them as Word, HTML, Markdown and more, converted by the
// ABBYY FineReader Engine, either from a local copy (vendor-abbyy) or from a machine with ELO installed.
import { waiting } from './wait.js';
import { createApi, isStaticMode, unavailableMessage } from './static-mode.js';

// DOM helper: text children are always inserted as text, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

// Same helper as the main page: with the backend it calls /api, without it the static module refuses with the reason.
const api = createApi({ static: isStaticMode() });

const FORMATS = [
  ['docx', 'Word (.docx)', true, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['html', 'HTML', true, 'text/html'],
  ['md', 'Markdown (.md)', true, 'text/markdown'],
  ['rtf', 'RTF', false, 'application/rtf'],
  ['xlsx', 'Excel (.xlsx)', false, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['odt', 'OpenDocument (.odt)', false, 'application/vnd.oasis.opendocument.text'],
  ['txt', 'Text (.txt)', false, 'text/plain'],
];
// The shared label style stacks a label above its field: radios and checkboxes sit beside their text.
const INLINE = 'flex-direction:row;align-items:center;gap:6px';
const LANGUAGES = ['German', 'English', 'French', 'Spanish', 'Italian'];

const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(',')[1] });
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

const bytesOf = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const decodeUtf8 = (base64) => new TextDecoder('utf-8').decode(bytesOf(base64));

function save(file, baseName) {
  const type = FORMATS.find(([id]) => id === file.format)?.[3] ?? 'application/octet-stream';
  const link = h('a', { href: URL.createObjectURL(new Blob([bytesOf(file.base64)], { type })), download: `${baseName}.${file.format}` });
  link.click();
  URL.revokeObjectURL(link.href);
}

async function main() {
  const view = document.getElementById('view');
  // The whole page is about an engine on a machine: there is nothing to do without the backend.
  if (isStaticMode()) {
    view.append(h('section', { class: 'card' }, h('h2', {}, 'ABBYY FineReader'),
      h('p', { class: 'warn' }, unavailableMessage('the ABBYY engine is started as a local process')),
      h('p', { class: 'hint' }, 'Run the lab locally (npm start) to convert documents: the engine and its licence stay on that machine.')));
    return;
  }
  const status = await api('/api/finereader/status');
  const targets = await api('/api/targets').catch(() => ({ targets: [], hyperVError: 'This computer cannot list machines' }));

  // ---- 1. The engine
  const copy = status.localCopy;
  const engineChoice = h('input', { type: 'radio', name: 'engine', value: 'copy', checked: copy.available, disabled: !copy.available });
  const machineChoice = h('input', { type: 'radio', name: 'engine', value: 'machine', checked: !copy.available && !status.unavailable, disabled: Boolean(status.unavailable) });
  const machines = targets.targets.filter((t) => t.type === 'vm' || t.type === 'local');
  const machineSelect = h('select', {}, ...machines.map((t, i) => h('option', { value: String(i), selected: status.machine?.name === t.name }, `${t.type === 'local' ? 'This computer' : t.name}${t.state ? ` (${t.state})` : ''}`)));
  const user = h('input', { type: 'text', placeholder: 'user (only if none is saved)', autocomplete: 'off' });
  const password = h('input', { type: 'password', placeholder: 'password', autocomplete: 'off' });
  const machineOut = h('div', {}, status.machine ? h('p', { class: 'ok' }, `Machine in use: ${status.machine.name ?? 'this computer'}`) : null);
  const checkMachine = async () => {
    const t = machines[Number(machineSelect.value)];
    if (!t) { machineOut.replaceChildren(h('p', { class: 'bad' }, 'No machine to check.')); return; }
    machineOut.replaceChildren(waiting(h, `Looking for the ABBYY engine on ${t.name ?? 'this computer'}...`));
    try {
      const found = await api('/api/finereader/machine', { type: t.type, name: t.name, ...(user.value ? { user: user.value, password: password.value } : { useSuggested: Boolean(t.suggestedUser) }) });
      machineChoice.checked = true;
      machineOut.replaceChildren(h('p', { class: 'ok' }, `Found on ${found.computer} (ELO in ${found.eloRoot}, Textreader ${found.worker}). It is the machine in use.`));
    } catch (error) {
      machineOut.replaceChildren(h('p', { class: 'bad' }, error.message));
    }
  };

  // ---- 2. The documents
  const files = h('input', { type: 'file', multiple: true, accept: '.pdf,.tif,.tiff,.png,.jpg,.jpeg,.bmp' });
  const language = h('select', {}, ...LANGUAGES.map((l) => h('option', { value: l }, l)));
  const formatBoxes = FORMATS.map(([id, label, on]) => ({ id, box: h('input', { type: 'checkbox', checked: on }), label }));
  const results = h('div');

  const convert = async () => {
    const chosen = [...files.files];
    const formats = formatBoxes.filter((f) => f.box.checked).map((f) => f.id);
    if (!chosen.length || !formats.length) { results.replaceChildren(h('p', { class: 'warn' }, 'Choose at least one file and one format.')); return; }
    const engine = engineChoice.checked ? 'copy' : 'machine';
    results.replaceChildren();
    for (const file of chosen) {
      const box = h('section', { class: 'card' }, h('h2', {}, file.name), waiting(h, 'Converting with ABBYY (about 10-60 s; the first conversion loads the engine)...'));
      results.append(box);
      try {
        const upload = await readFile(file);
        const answer = await api('/api/ocr/direct', { engine, name: upload.name, base64: upload.base64, language: language.value, formats });
        const base = file.name.replace(/\.[^.]+$/, '');
        const md = answer.files.find((f) => f.format === 'md');
        const html = answer.files.find((f) => f.format === 'html');
        box.replaceChildren(
          h('h2', {}, file.name),
          h('p', { class: answer.files.length === formats.length ? 'ok' : 'warn' }, `${answer.files.length} of ${formats.length} formats converted in ${answer.seconds} s.`),
          h('div', { class: 'row' }, answer.files.map((f) => h('button', { class: 'primary', onclick: () => save(f, base) }, `Download ${f.format.toUpperCase()} (${f.size} bytes)`))),
          md ? h('details', {}, h('summary', {}, 'Markdown preview'), h('pre', {}, decodeUtf8(md.base64))) : null,
          // The HTML runs in a sandbox without scripts: it is only shown, never trusted.
          html ? h('details', {}, h('summary', {}, 'HTML preview'), h('iframe', { sandbox: '', srcdoc: decodeUtf8(html.base64), style: 'width:100%;height:480px;border:1px solid var(--line);background:#fff' })) : null,
          h('details', {}, h('summary', {}, 'Engine log'), h('pre', {}, answer.log.join('\n'))));
      } catch (error) {
        box.replaceChildren(h('h2', {}, file.name), h('p', { class: 'bad' }, error.message));
      }
    }
  };

  view.append(
    h('section', { class: 'card' },
      h('h2', {}, '1. Engine'),
      h('p', { class: 'hint' }, 'The ABBYY FineReader Engine is not part of this repository. Use the local copy kept in the folder vendor-abbyy (ignored by git), or the engine ELO installed on a machine.'),
      h('p', {}, h('label', { style: INLINE }, engineChoice, ' Local copy (vendor-abbyy): '), copy.available ? h('span', { class: 'ok' }, 'found') : h('span', { class: 'warn' }, copy.reason)),
      h('p', {}, h('label', { style: INLINE }, machineChoice, ' A machine with ELO installed: ')),
      status.unavailable ? h('p', { class: 'warn' }, status.unavailable) : h('div', { class: 'row' }, machineSelect, h('button', { onclick: () => checkMachine() }, 'Check this machine'),
        h('details', {}, h('summary', {}, 'Credentials'), user, password)),
      !status.unavailable && targets.hyperVError ? h('p', { class: 'hint' }, `Hyper-V: ${targets.hyperVError}`) : null,
      machineOut),
    h('section', { class: 'card' },
      h('h2', {}, '2. Documents'),
      h('div', { class: 'row' }, files, language),
      h('div', { class: 'row' }, formatBoxes.map((f) => h('label', { style: INLINE }, f.box, ` ${f.label}  `)), h('button', { class: 'primary', onclick: () => convert() }, 'Convert')),
      h('p', { class: 'hint' }, 'Word, HTML and the others are written by ABBYY. Markdown is not an ABBYY format: it is written from ABBYY\'s XML (lines and tables).')),
    results);
}

main().catch((error) => document.getElementById('view').replaceChildren(h('p', { class: 'bad' }, error.message)));
