import { renderMarkdown, highlight, escapeHtml } from './markdown.js';
import { evaluate, analysisValues } from './expect.js';
import { documentViewer } from './viewer.js';
import { learningTab } from './learning.js';
import { tourTab } from './tour.js';
import { connectionCards } from './connection.js';
import { waiting, formatElapsed, guardedRefresh } from './wait.js';
import { colorLog } from './logview.js';
import { openFileModal } from './filemodal.js';
import { ocrOverlay } from './ocrview.js';
import { DIRECT_FORMATS, exchangeSubsystems, mediaTypeOf } from './choices.js';
import { pdfPageToPng } from './pdfimage.js';
import { openPreviewModal } from './previewmodal.js';
import { CURL_EXAMPLE } from './textreader-curl.js';
import { availabilitySummary, createApi, directConnectionCard, isStaticMode, probeEndpoints, readSettings, saveSettings, staticVersion, statusKind, statusText, unavailableMessage } from './static-mode.js';

// DOM helper: text children are always inserted as text, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'html') el.innerHTML = value; // only for output of highlight()/renderMarkdown()
    else if (value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

// One request helper for both builds. With the backend it calls /api as before; without it, the static module answers
// what the browser can do alone and refuses the rest with a message that names what it would need.
const STATIC_BUILD = isStaticMode();
const api = createApi({ static: STATIC_BUILD });

// Tabs that cannot do anything in the static build: the message replaces the tab instead of a half broken panel.
const STATIC_UNAVAILABLE = {
  'Test invoices': 'the test invoices are files on the server disk',
  'Viewer': 'the previews are rendered from files on the server disk',
  'Simulator': 'the simulated DocXtractor runs in the local backend',
  'Watcher': 'it watches a folder on the local machine',
  'Compare': 'it compares two runs held by the local backend',
  'Learning': 'the learning files are on the server disk',
  'Guided tour': 'the guided tours are files on the server disk',
  'License': 'the licence files are on the server disk',
  'Logs': 'the logs are files on the server disk',
};

const list = (value) => [value ?? []].flat();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const card = (title, ...children) => h('section', { class: 'card' }, title ? h('h2', {}, title) : null, ...children);
const errorBox = (error) => h('p', { class: 'bad' }, `Error: ${error.message}`);
const code = (text, language) => h('pre', { html: highlight(text, language) });
const field = (label, input) => h('label', {}, label, input);
const select = (options, value) => {
  const el = h('select', {}, options.map((o) => h('option', { value: o }, o)));
  if (value) el.value = value;
  return el;
};
const table = (columns, rows, rowClass) => h('div', { class: 'scroll' }, h('table', {},
  h('thead', {}, h('tr', {}, columns.map((c) => h('th', {}, c)))),
  h('tbody', {}, rows.map((r, i) => h('tr', { class: rowClass?.(i) }, r.map((c, j) => h('td', { class: j === 1 ? 'value' : '' }, c instanceof Node ? c : String(c ?? ''))))))));

async function busy(target, task, text = 'Working...') {
  // A spinner and the time that has passed: a slow step must never look frozen.
  target.replaceChildren(waiting(h, text));
  try {
    await task();
  } catch (error) {
    target.replaceChildren(errorBox(error));
  }
}

const readFiles = (input) => Promise.all([...input.files].map((file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(',')[1] });
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
})));

function download(name, text) {
  const link = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name });
  link.click();
  URL.revokeObjectURL(link.href);
}

// Graphical flow: nodes before `current` are done, `current` pulses until the run ends.
function flow(steps, current, { failed = false, finished = false } = {}) {
  return h('ol', { class: 'flow' }, steps.map(([title, detail], i) => {
    let state = i < current ? 'done' : '';
    if (i === current) state = failed ? 'failed' : finished ? 'done' : 'active';
    return h('li', { class: state }, h('div', { class: 'node' }, `${i + 1}. ${title}`, h('small', {}, detail)));
  }));
}

// Results kept for the session so different runs and channels can be compared.
const runs = [];
function remember(label, values) {
  runs.unshift({ label: `${new Date().toLocaleTimeString()} ${label}`, values });
}

function resultView(result) {
  const raw = h('div', {}, h('h3', {}, `Raw ${result.name}`),
    h('button', { onclick: () => download(result.name, result.raw) }, 'Download'),
    code(result.name.endsWith('.json') ? pretty(result.raw) : result.raw, result.name.endsWith('.json') ? 'json' : 'xml'));
  if (result.error) return h('div', {}, errorBox(new Error(result.error)), raw);
  if (result.xmlRows) {
    return h('div', {}, h('h3', {}, `Export XML: ${result.xmlRows.length} named elements`),
      table(['Name', 'Value', 'Element'], result.xmlRows.map((r) => [r.name, r.value, r.element])), raw);
  }
  const { meta, fields, tables } = result.analysis;
  const filter = h('input', { placeholder: 'Filter fields or values' });
  const onlyFilled = h('input', { type: 'checkbox', checked: true });
  const holder = h('div');
  const draw = () => {
    const needle = filter.value.toLowerCase();
    const rows = fields.filter((f) => (!onlyFilled.checked || String(f.value) !== '') && `${f.name} ${f.value}`.toLowerCase().includes(needle));
    holder.replaceChildren(table(['Field', 'Value', 'Verified', 'Check', 'Changed by', 'Page', 'Position (left, top, width, height)'], rows.map((f) => [
      f.name, String(f.value), h('span', { class: f.verified ? 'ok' : 'warn' }, f.verified ? 'yes' : 'no'), f.checkState, f.alteredBy,
      f.page === null ? '' : f.page + 1, f.geo ? `${f.geo.left}, ${f.geo.top}, ${f.geo.width}, ${f.geo.height}` : '',
    ])));
  };
  filter.addEventListener('input', draw);
  onlyFilled.addEventListener('change', draw);
  draw();
  return h('div', {},
    h('p', {}, ['documentClass', 'documentType', 'state', 'category'].map((k) => h('span', { class: 'badge' }, `${k}: ${meta[k]}`)),
      h('span', { class: 'badge ok' }, `${fields.filter((f) => String(f.value) !== '').length} of ${fields.length} fields filled`)),
    h('div', { class: 'row' }, filter, h('label', {}, 'Only filled', onlyFilled)),
    holder,
    tables.map((t) => h('div', {}, h('h3', {}, `Table ${t.name} (${t.rows.length} rows)`), t.rows.length ? table(t.columns, t.rows.map((r) => r.map(String))) : null)),
    raw);
}

function pretty(text) {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}

// ---------------------------------------------------------------- Connection
// What the static build says in place of a tab that needs the backend.
const staticNotice = (what, reason) => [
  card(what, h('p', { class: 'warn' }, unavailableMessage(reason)),
    h('p', { class: 'hint' }, 'This page has no backend behind it. Run the lab locally (npm start or docker compose up) to use it: the work happens on that machine and on its disk.')),
];

// The Exchange channel writes into a folder of the local machine, but the request it builds (the stack id, the file
// names and import.xml) is computed here: that part is shown, the writing stays local.
function staticExchangeTab(view) {
  const files = h('input', { type: 'file', multiple: true, accept: '.pdf,.tif,.tiff,.xml,.jpg,.png' });
  const mode = select([['one-per-file', 'One stack per file'], ['batch', 'All files in one stack']], 'one-per-file');
  const subsystem = select(['Invoice', 'Order'], 'Invoice');
  const category = h('input', { value: 'Invoice', size: 14 });
  const priority = h('input', { type: 'number', min: '1', max: '9', value: '5', style: 'width:4em' });
  const out = h('div');
  const preview = () => busy(out, async () => {
    const chosen = await readFiles(files);
    if (!chosen.length) throw new Error('Choose at least one file');
    const { stacks } = await api('/api/preview', { files: chosen, mode: mode.value, subsystem: subsystem.value, category: category.value, priority: priority.value });
    out.replaceChildren(
      h('p', { class: 'ok' }, list(stacks).length === 1 ? '1 stack' : `${list(stacks).length} stacks`),
      ...list(stacks).map((stack) => card(stack.stackId,
        table(['File in the stack', 'Original name'], list(stack.files).map((f) => [f.name, f.originalName])),
        h('h3', {}, 'import.xml'), code(stack.importXml, 'xml'))));
  }, 'Building the stack request...');
  view.append(
    card('Exchange folder (preview only)', h('p', { class: 'hint' }, 'The Standard XML Import request is built in this page: stack id, file names and import.xml. Writing it into the exchange folder, the folder watch and the logs stay with the local backend.')),
    card('Files', h('div', { class: 'row' }, h('label', {}, 'Files', files), h('label', {}, 'Mode', mode), h('label', {}, 'Subsystem', subsystem), h('label', {}, 'Category', category), h('label', {}, 'Priority', priority),
      h('button', { class: 'primary', onclick: preview }, 'Preview the stack')), out),
    ...staticNotice('Writing the stack into the exchange folder', 'the exchange folder is written on the server disk'),
    ...staticNotice('Following the import and reading its results', 'it watches a folder and reads its files on the local machine'));
}

// A browser cannot open a SQL connection: it gets a link to the client you already run, and the reason.
function staticDatabaseTab(view) {
  const stored = readSettings();
  const url = h('input', { type: 'url', placeholder: 'https://cloudbeaver.example:8978', value: stored.databaseClientUrl ?? '' });
  const out = h('p', { class: 'hint' }, 'The URL is kept in this browser, like the Indexserver settings.');
  const open = () => {
    const target = url.value.trim();
    if (!target) { out.replaceChildren(h('span', { class: 'warn' }, 'Enter the URL of your web SQL client first.')); return; }
    saveSettings({ ...stored, databaseClientUrl: target });
    window.open(target, '_blank', 'noopener');
    out.replaceChildren(h('span', { class: 'ok' }, `Opened ${target}`));
  };
  view.append(
    card('Database', h('p', { class: 'hint' }, 'This page cannot open a connection to SQL Server or PostgreSQL: a browser has no TCP sockets, and neither database speaks HTTP. The lab reads the DocXtractor tables through its own backend, with the mssql driver.'))
    , card('Open your SQL client', h('div', { class: 'row' }, h('label', {}, 'Web client URL', url), h('button', { class: 'primary', onclick: open }, 'Open')), out,
      h('p', { class: 'hint' }, 'For example the CloudBeaver of the ELO stack installer, which already has the SQL Server connection defined. Any browser-based client works: it is just a link.')),
    ...staticNotice('Reading the DocXtractor tables here', 'a browser cannot open a Transact-SQL connection: it needs the local backend'),
    ...staticNotice('The learning tables and their backups', 'the learning tables live in the SQL Server'));
}

// The static build has no server to configure: the connection is the Indexserver URL typed in this browser.
function staticOverview(view) {
  const whatWorks = [
    'Textreader: send a file or a sample invoice (archived in ELO, full text and preview waited for), OCR with character positions, and the OCR language list.',
    'ELO / DATEV: send a PDF or TIFF through the IX importer, list objects by mask and read one object by id.',
    'Workflows: the read-only scan of the repository (storage forms, workflow templates, ribbon buttons).',
    'Documentation: the guide and the workflow diagrams, shipped with this build.',
  ];
  view.append(directConnectionCard(h, { onSaved: () => { staticVerdict = null; refreshHealth(); } }),
    card('What works in this build',
      h('p', { class: 'hint' }, 'This page runs in your browser and talks straight to the ELO Indexserver: no backend, no files on disk.'),
      h('ul', {}, whatWorks.map((text) => h('li', {}, text)))),
    card('What needs the local backend',
      h('p', { class: 'hint' }, 'Every other option says so in its tab. These are the reasons it gives:'),
      h('ul', {}, availabilitySummary().slice(0, 60).map(({ path, reason }) => h('li', {}, h('code', {}, path), ' — ', reason)))),
  );
}

async function overview(view) {
  if (STATIC_BUILD) return staticOverview(view);
  const status = h('div');
  const loadStatus = () => busy(status, async () => {
    const s = await api('/api/status');
    status.replaceChildren(
      h('p', {}, `Computer ${s.computer}, root ${s.dxRoot}`),
      h('h3', {}, 'Services'),
      table(['Service', 'Status'], list(s.services).map((x) => [x.name, h('span', { class: x.status === 'Running' ? 'ok' : 'bad' }, x.status)])),
      h('h3', {}, `Running components (${list(s.components).length})`),
      table(['Component', 'PID', 'Since'], list(s.components).map((c) => [c.name, c.pid, c.since])),
      h('h3', {}, 'Subsystems (tenants)'),
      table(['Subsystem', 'Intake channel', 'Categories', 'smartBlocks', 'Custom import/export scripts'], list(s.subsystems).map((x) => [
        x.name, intake(list(x.blocks)), list(x.categories).join(', '), list(x.blocks).join(', '), list(x.customScripts).join(', '),
      ])));
  }, 'Reading services, components and subsystems...');
  const cards = connectionCards({ h, api, card, field, table, busy, onSelected: () => { refreshHealth(); loadStatus(); } });
  view.append(...cards, card('Status of the selected target', h('button', { onclick: loadStatus }, 'Refresh'), status));
  loadStatus();
}

function intake(blocks) {
  const channels = [];
  if (blocks.includes('StdXmlImport')) channels.push('Exchange directory (Standard XML)');
  if (blocks.includes('IXImporter')) channels.push('ELO repository (IX Importer)');
  if (blocks.includes('MailImport')) channels.push('E-mail');
  if (blocks.includes('SimpleFileImporter')) channels.push('Watched folder');
  return channels.join(' + ') || 'none by smartBlock';
}

// ---------------------------------------------------------------- Exchange channel
const EXCHANGE_STEPS = [['Stack folder', 'files + import.xml'], ['Trigger', 'sf_import_start'], ['Importer', 'sf_import_reading'], ['Analyser', 'OCR and extraction'], ['Result', 'analysis JSON'], ['Export', 'export XML after verification']];

async function exchange(view) {
  if (STATIC_BUILD) return staticExchangeTab(view);
  const files = h('input', { type: 'file', multiple: true, accept: '.pdf,.tif,.tiff,.xml,.jpg,.png' });
  const subsystem = h('select');
  const subsystemNote = h('span', { class: 'hint' });
  let offered = [];
  const offer = (choices) => {
    const chosen = subsystem.value;
    offered = choices;
    subsystem.replaceChildren(...choices.map((s) => h('option', { value: s.name, disabled: !s.usable }, s.label)));
    subsystem.value = (choices.find((s) => s.name === chosen && s.usable) ?? choices.find((s) => s.usable) ?? choices[0]).name;
  };
  offer(exchangeSubsystems());
  const category = h('input', { value: 'Invoice', size: 14 });
  const mode = select(['one-per-file', 'batch'], 'one-per-file');
  const priority = h('input', { type: 'number', min: 1, max: 9, value: 5, style: 'width:70px' });
  const preview = h('div');
  const output = h('div');
  const folderMessage = h('span', { class: 'hint' });
  subsystem.addEventListener('change', () => { category.value = offered.find((s) => s.name === subsystem.value)?.category ?? subsystem.value; });
  // The machine says which subsystems it has; this can take a moment, so the tab does not wait for it.
  api('/api/status').then((s) => {
    offer(exchangeSubsystems(s.subsystems));
    subsystemNote.textContent = `Subsystems read from ${s.computer ?? 'the machine'}. Only Invoice and Order were tested with this lab.`;
  }).catch(() => { subsystemNote.textContent = 'The machine did not answer: only the two tested subsystems are offered.'; });
  const request = async () => ({ files: await readFiles(files), subsystem: subsystem.value, category: category.value, mode: mode.value, priority: priority.value });

  const showPreview = () => busy(preview, async () => {
    const { stacks } = await api('/api/preview', await request());
    preview.replaceChildren(...stacks.map((s) => h('details', { open: true }, h('summary', {}, `import.xml of ${s.stackId} (${s.files.map((f) => `${f.originalName} as ${f.name}`).join(', ')})`), code(s.importXml, 'xml'))));
  });

  const send = () => busy(output, async () => {
    const { sent } = await api('/api/send', await request());
    output.replaceChildren();
    for (const stack of sent) {
      const box = card(`Stack ${stack.stackId}`);
      output.append(box);
      follow(box, stack);
    }
  }, 'Checking CoordinatorKernel and writing the stack...');

  view.append(card('Send invoices through the Exchange directory',
    h('p', { class: 'hint' }, 'The app creates a folder per stack in <root>\\<subsystem>\\Exchange, copies the files, writes import.xml and finally the empty trigger file. The importer polls every few seconds (Invoice: 60 s).'),
    h('div', { class: 'row' }, field('Invoices (one or many)', files), field('Subsystem', subsystem), field('Category', category), field('Stacking', mode), field('Priority', priority),
      h('button', { onclick: showPreview }, 'Review trigger and import.xml'), h('button', { class: 'primary', onclick: send }, 'Send to DocXtractor')),
    h('p', {}, h('button', { onclick: async () => { folderMessage.textContent = await openFolderOf({ kind: 'exchange', subsystem: subsystem.value }); } }, 'Open the Exchange folder of this subsystem'), ' ', folderMessage),
    h('p', {}, subsystemNote),
    flow(EXCHANGE_STEPS, -1), preview), output);
}

// Opens a folder of the DocXtractor installation in the Explorer of this computer (also for a VM, through its share).
async function openFolderOf(body) {
  try {
    await api('/api/open-folder', body);
    return 'Opened in the Explorer of this computer.';
  } catch (error) {
    return `Could not open it: ${error.message}`;
  }
}

function follow(box, stack) {
  const live = h('div');
  const steps = h('details', { open: true }, h('summary', {}, 'What was written, step by step'), list(stack.steps).map((s) => h('div', {},
    h('p', {}, h('span', { class: 'badge' }, s.step), h('code', {}, s.path), s.originalName ? ` from ${s.originalName}` : '', s.bytes !== undefined ? ` (${s.bytes} bytes)` : ''),
    s.step === 'import-xml' ? code(s.content, 'xml') : null,
    s.step === 'trigger-file' ? h('p', { class: 'hint' }, 'The trigger is an empty file. Its name carries the stack ID, its suffix carries the state, and DocXtractor renames it as it works.') : null)));
  const folderMessage = h('span', { class: 'hint' });
  const logsBox = h('div');
  box.append(
    h('div', { class: 'row' },
      h('button', { onclick: async () => { folderMessage.textContent = await openFolderOf({ kind: 'stack', subsystem: stack.subsystem, stackId: stack.stackId }); } }, 'Open the stack folder'),
      h('button', { onclick: async () => { folderMessage.textContent = await openFolderOf({ kind: 'exchange', subsystem: stack.subsystem }); } }, 'Open the Exchange folder'),
      folderMessage),
    steps, live, logsBox);
  const started = Date.now();
  const wait = waiting(h, 'Waiting for DocXtractor', { since: started });
  // The log lines that mention this stack, coloured; refreshed while the stack is processed.
  let lastLogs = 0;
  // One request at a time: reading logs is slow on a big installation and must never pile up.
  const refreshLogs = guardedRefresh(async () => {
    lastLogs = Date.now();
    const title = h('h3', {}, 'Log lines about this stack');
    try {
      const data = await api(`/api/logs/related?subsystem=${encodeURIComponent(stack.subsystem)}&stackId=${encodeURIComponent(stack.stackId)}`);
      const found = list(data.files);
      logsBox.replaceChildren(title, ...(found.length
        ? found.map((f) => h('details', { open: true }, h('summary', {}, `${f.file} (${list(f.lines).length} lines)`), h('pre', { html: list(f.lines).map((l) => colorLog(l, stack.stackId)).join('\n') })))
        : [h('p', { class: 'hint' }, 'No log line mentions this stack yet. Components write logs at the level set in System\\Config\\Components.cfg: NoLog writes nothing (see the Logs tab).')]));
    } catch (error) {
      logsBox.replaceChildren(title, errorBox(error));
    }
  });
  refreshLogs();
  (async () => {
    while (box.isConnected && Date.now() - started < 15 * 60_000) {
      try {
        const s = await api(`/api/stack?subsystem=${encodeURIComponent(stack.subsystem)}&stackId=${encodeURIComponent(stack.stackId)}`);
        const failed = s.state.phase.endsWith('error');
        // Only Invoice has the lab hook that writes analysis JSON; elsewhere the import marker is the last visible step.
        const stop = s.state.done || (stack.subsystem !== 'Invoice' && s.state.phase === 'analysing' && list(s.files).some((f) => f.name.endsWith('.sft')));
        wait.setText(`Phase: ${s.state.phase}`);
        if (stop || failed) wait.stop();
        const viewFile = (f) => h('button', { onclick: () => openFileModal({
          h, api, subsystem: stack.subsystem, stackId: stack.stackId, name: f.name,
          onOpenFolder: () => openFolderOf({ kind: 'stack', subsystem: stack.subsystem, stackId: stack.stackId }),
        }) }, 'View');
        live.replaceChildren(
          flow(EXCHANGE_STEPS, s.state.step, { failed, finished: stop }),
          stop || failed ? h('p', {}, `Phase: ${s.state.phase}, after ${formatElapsed(Date.now() - started)}.`) : wait,
          h('details', { open: true }, h('summary', {}, 'Files in the stack folder and trigger state'),
            h('p', {}, h('code', {}, s.directory)),
            table(['File', 'Bytes', 'Time', ''], [...list(s.triggers).map((t) => [`..\\${t.name}`, 0, t.time, '']), ...list(s.files).map((f) => [f.name, f.bytes, f.time, viewFile(f)])])),
          ...list(s.results).slice(0, 1).map(resultView),
          ...list(s.results).filter((r) => r.xmlRows).slice(0, 1).map(resultView));
        if (stop || failed || Date.now() - lastLogs > 15_000) refreshLogs();
        if (stop) {
          const best = list(s.results).find((r) => r.analysis);
          if (best) remember(`Exchange ${stack.subsystem} ${list(stack.steps).find((x) => x.originalName)?.originalName ?? stack.stackId}`, Object.fromEntries(best.analysis.fields.map((f) => [f.name, String(f.value)])));
          else if (!list(s.results).length && !failed) live.append(h('p', { class: 'warn' }, 'This subsystem writes no analysis JSON. Open the Verifier, or wait for the export XML and use the Watcher tab.'));
          return;
        }
      } catch (error) {
        live.replaceChildren(errorBox(error));
      }
      await sleep(5000);
    }
  })();
}

// ---------------------------------------------------------------- ELO channel
const ELO_STEPS = [['Container', 'metadata form Beleg'], ['Document', 'upload PDF/TIFF'], ['Map value', 'ACCOUNTING_DATEV_DOCTYPE'], ['DX_STATUS', 'Start'], ['DocXtractor', 'in DX Verarbeitung'], ['Metadata', 'Done']];

async function eloTab(view) {
  if (STATIC_BUILD) return staticEloTab(view);
  const file = h('input', { type: 'file', accept: '.pdf,.tif,.tiff' });
  const container = h('input', { value: 'Beleg' });
  const documentMask = h('input', { value: '0' }); // the basic entry form, whatever its language
  const docType = select(['INCOMING', 'OUTGOING']);
  const output = h('div');
  const queue = h('div');
  const send = () => busy(output, async () => {
    const [upload] = await readFiles(file);
    if (!upload) throw new Error('Select a file first');
    const sent = await api('/api/elo/send', { ...upload, containerMask: container.value, documentMask: documentMask.value, docType: docType.value });
    const live = h('div');
    output.replaceChildren(card(`ELO object ${sent.containerId}`, live, h('h3', {}, 'HTTP requests sent (reproducible with curl)'),
      list(sent.trace).map((t, i) => h('details', {}, h('summary', {}, `${i + 1}. ${t.operation} -> HTTP ${t.status}${t.ms ? ` in ${t.ms} ms` : ''}`),
        t.curl ? code(t.curl, 'bash') : h('code', {}, t.url), t.response !== undefined ? code(JSON.stringify(t.response, null, 2).slice(0, 4000), 'json') : null))));
    const started = Date.now();
    const wait = waiting(h, 'Waiting for DocXtractor', { since: started });
    while (live.isConnected && Date.now() - started < 10 * 60_000) {
      const object = await api(`/api/elo/object?id=${sent.containerId}`);
      const status = object.fields.DX_STATUS ?? '';
      const failed = /kann nicht|fehler|error/i.test(status);
      const done = /^done$/i.test(status);
      const step = done ? 5 : failed || /verarbeitung|importiert/i.test(status) ? 4 : 3;
      wait.setText(`DX_STATUS: ${status || 'not set yet'}`);
      if (done || failed) wait.stop();
      live.replaceChildren(flow(ELO_STEPS, step, { failed, finished: done }),
        done || failed ? h('p', {}, `DX_STATUS: ${status}, after ${formatElapsed(Date.now() - started)}.`) : wait,
        h('h3', {}, 'Metadata DocXtractor wrote to ELO'),
        table(['Field', 'Value'], Object.entries(object.fields)));
      if (done || failed) {
        if (done) remember(`ELO ${upload.name}`, object.fields);
        break;
      }
      await sleep(5000);
    }
  }, 'Creating the ELO objects...');
  const showQueue = () => busy(queue, async () => {
    const { objects } = await api(`/api/elo/queue?mask=${encodeURIComponent(container.value)}`);
    queue.replaceChildren(table(['Object ID', 'Name', 'DX_STATUS', 'DX_DOC_CLASS'], objects.map((o) => [o.id, o.name, o.status, o.docClass])));
  });
  view.append(card('Send an invoice through ELO (Invoice4Datev, IX Importer)',
    h('p', { class: 'hint' }, 'DocXtractor searches ELO for the metadata form below with DX_STATUS = Start. This creates real objects in the folder "DocXtractor Lab".'),
    h('div', { class: 'row' }, field('Invoice', file), field('Container form', container), field('Document form', documentMask), field('DATEV document type', docType),
      h('button', { class: 'primary', onclick: send }, 'Create in ELO and start')),
    flow(ELO_STEPS, -1)), output, card('Objects with this form', h('button', { onclick: showQueue }, 'List'), queue));
}

// ---------------------------------------------------------------- Textreader
// The preview the Textreader makes is what ELO clients show for a document: a PDF.
function previewView(upload, result) {
  if (result.previewState === 'ready') {
    const name = `${upload.name.replace(/.[^.]+$/, '')}.preview.pdf`;
    return h('p', {}, h('button', { class: 'primary', onclick: () => openPreviewModal({ h, name, base64: result.preview.base64, note: 'The preview PDF the Textreader made for this document: what ELO clients show.' }) }, 'Show the preview'),
      h('span', { class: 'hint' }, ` ${result.preview.size} bytes, ${result.preview.contentType}`));
  }
  if (result.previewState === 'source' && !/.pdf$/i.test(upload.name)) {
    return h('p', { class: 'hint' }, 'A plain text file gets no preview: ELO shows the text itself.');
  }
  if (result.previewState === 'source') {
    return h('p', {}, h('button', { onclick: () => openPreviewModal({ h, name: upload.name, base64: upload.base64, note: 'A PDF gets no separate preview: ELO clients show the PDF itself.' }) }, 'Show the PDF'),
      h('span', { class: 'hint' }, ' A PDF gets no separate preview: ELO shows the PDF itself.'));
  }
  return h('p', { class: 'warn' }, 'The Textreader had not made the preview yet when the wait ended; ELO adds it later.');
}

// Static build: the Textreader flows that are Indexserver calls, made by the browser. Everything else says why not.
async function staticOcrTab(view) {
  const samples = await fetch('samples/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const loadSample = async (file) => {
    const response = await fetch(`samples/${file}`);
    if (!response.ok) throw new Error(`The sample could not be read (HTTP ${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return { name: file, base64: btoa(binary) };
  };
  const output = h('div');
  const toTextreader = (upload) => busy(output, async () => {
    const result = await api('/api/ocr', upload);
    output.replaceChildren(
      h('p', { class: 'ok' }, `Object ${result.documentId} · ${result.text.length} characters · waited ${Math.round(result.waitedMs / 1000)} s`),
      h('div', { class: 'row' }, h('button', { onclick: () => download(`${upload.name}.txt`, result.text) }, 'Download text')),
      previewView(upload, result),
      h('pre', {}, result.text),
      ...list(result.trace).length ? [h('details', {}, h('summary', {}, `HTTP requests sent (${list(result.trace).length})`),
        list(result.trace).map((t, i) => h('details', {}, h('summary', {}, `${i + 1}. ${t.operation} -> HTTP ${t.status}`), h('code', {}, t.url))))] : []);
  }, 'Archiving the file in ELO and waiting for the Textreader...');

  // Samples: the invoices in the repository travel with the static build.
  const sampleChoice = h('select', {}, ...samples.map((s) => h('option', { value: s.file }, s.file.replace(/\.pdf$/i, ''))));
  const sendSample = async () => {
    if (!sampleChoice.value) { output.replaceChildren(h('p', { class: 'warn' }, 'This build has no sample invoices.')); return; }
    await toTextreader(await loadSample(sampleChoice.value));
  };
  const uploadFile = h('input', { type: 'file', accept: '.pdf,.tif,.tiff,.jpg,.jpeg,.png,.docx,.xlsx,.txt,.xml,.html' });
  const sendUpload = async () => {
    const [upload] = await readFiles(uploadFile);
    if (!upload) { output.replaceChildren(h('p', { class: 'warn' }, 'Choose a file first.')); return; }
    await toTextreader(upload);
  };

  // OCR with positions: one processOcr call, no archive.
  const imageFile = h('input', { type: 'file', accept: '.png,.jpg,.jpeg,.pdf' });
  const pageNumber = h('input', { type: 'number', min: '1', value: '1', title: 'Page of the PDF', style: 'width:5em' });
  const language = h('select', {}, ...['German', 'English', 'French', 'Spanish', 'Italian'].map((l) => h('option', { value: l }, l)));
  const positionsOut = h('div');
  const runPositions = async () => {
    let upload = (await readFiles(imageFile))[0];
    if (!upload) { positionsOut.replaceChildren(h('p', { class: 'warn' }, 'Choose a PNG, JPEG or PDF file first.')); return; }
    if (/\.pdf$/i.test(upload.name)) {
      try {
        const page = await pdfPageToPng(upload.base64, Number(pageNumber.value));
        upload = { name: `${upload.name.replace(/\.pdf$/i, '')}-page-${page.page}.png`, base64: page.base64 };
      } catch (error) {
        positionsOut.replaceChildren(h('p', { class: 'bad' }, `The PDF could not be turned into an image: ${error.message}`));
        return;
      }
    }
    const mime = /\.jpe?g$/i.test(upload.name) ? 'image/jpeg' : 'image/png';
    const src = `data:${mime};base64,${upload.base64}`;
    await busy(positionsOut, async () => {
      const result = await api('/api/ocr/positions', { ...upload, language: language.value });
      const picture = h('div');
      const draw = (mode) => picture.replaceChildren(ocrOverlay(src, result, mode));
      const mode = h('select', { onchange: () => draw(mode.value) }, h('option', { value: 'words' }, 'Boxes per word'), h('option', { value: 'chars' }, 'Boxes per character'));
      draw('words');
      positionsOut.replaceChildren(
        h('p', { class: 'ok' }, `${result.width} x ${result.height} px · ${result.characters} characters · ${result.words.length} words`),
        h('div', { class: 'row' }, mode, h('button', { onclick: () => download(`${upload.name}.positions.json`, JSON.stringify(result.words, null, 1)) }, 'Download words (JSON)')),
        picture, h('pre', {}, result.text));
    }, 'Running the OCR on the image through the Indexserver...');
  };

  view.append(
    card('ELO Textreader', h('p', { class: 'hint' }, 'These flows are Indexserver calls made by this page: no backend, no files on disk.')),
    card('Send a sample invoice to the Textreader',
      h('p', { class: 'hint' }, 'The invoice is archived in ELO and the page waits for the full text the Textreader produces.'),
      h('div', { class: 'row' }, h('label', {}, 'Sample', sampleChoice), h('button', { class: 'primary', onclick: sendSample }, 'Send to the Textreader'))),
    card('Send your own file to the Textreader',
      h('div', { class: 'row' }, h('label', {}, 'File', uploadFile), h('button', { class: 'primary', onclick: sendUpload }, 'Send to the Textreader'))),
    card('OCR with positions',
      h('p', { class: 'hint' }, 'One processOcr call with output format 7: no archive, no backend.'),
      h('div', { class: 'row' }, h('label', {}, 'Image or PDF', imageFile), h('label', {}, 'Page', pageNumber), h('label', {}, 'Language', language), h('button', { class: 'primary', onclick: runPositions }, 'Run the OCR')), positionsOut),
    output,
    ...staticNotice('Word, HTML and Markdown from the words', 'Word, HTML and Markdown are built by the local backend'),
    ...staticNotice('Direct ABBYY conversion', 'the ABBYY engine is started as a local process'),
    ...staticNotice('Restarting the Textreader or the Indexserver', 'it restarts a local process'));
}

// Static build: the ELO channel is also Indexserver calls: create the container, upload the file, set the map value
// and DX_STATUS, then read the object back while DocXtractor works.
function staticEloTab(view) {
  const file = h('input', { type: 'file', accept: '.pdf,.tif,.tiff' });
  const container = h('input', { value: 'Beleg' });
  const documentMask = h('input', { value: '0' });
  const docType = select(['INCOMING', 'OUTGOING']);
  const output = h('div');
  const send = () => busy(output, async () => {
    const [upload] = await readFiles(file);
    if (!upload) throw new Error('Select a file first');
    const sent = await api('/api/elo/send', { ...upload, containerMask: container.value, documentMask: documentMask.value, docType: docType.value });
    const live = h('div');
    output.replaceChildren(card(`ELO object ${sent.containerId}`, live, h('h3', {}, 'HTTP requests sent'),
      list(sent.trace).map((t, i) => h('details', {}, h('summary', {}, `${i + 1}. ${t.operation} -> HTTP ${t.status}${t.ms ? ` in ${t.ms} ms` : ''}`), h('code', {}, t.url)))));
    const started = Date.now();
    const wait = waiting(h, 'Waiting for DocXtractor', { since: started });
    while (live.isConnected && Date.now() - started < 10 * 60_000) {
      const object = await api(`/api/elo/object?id=${sent.containerId}`);
      const status = object.fields.DX_STATUS ?? '';
      const failed = /kann nicht|fehler|error/i.test(status);
      const done = /^done$/i.test(status);
      const step = done ? 5 : failed || /verarbeitung|importiert/i.test(status) ? 4 : 3;
      wait.setText(`DX_STATUS: ${status || 'not set yet'}`);
      if (done || failed) wait.stop();
      live.replaceChildren(flow(ELO_STEPS, step, { failed, finished: done }),
        done || failed ? h('p', {}, `DX_STATUS: ${status}, after ${formatElapsed(Date.now() - started)}.`) : wait,
        h('p', { class: 'hint' }, `Container ${sent.containerId}, document ${sent.documentId}.`));
      if (done || failed) return;
      await sleep(5000);
    }
  }, 'Creating the container, uploading the file and setting DX_STATUS...');

  const queueOut = h('div');
  const mask = h('input', { value: 'Beleg', size: 14 });
  const loadQueue = () => busy(queueOut, async () => {
    const { objects } = await api(`/api/elo/queue?mask=${encodeURIComponent(mask.value)}`);
    queueOut.replaceChildren(list(objects).length
      ? table(['Object', 'Name', 'Mask', 'DX_STATUS', 'DX_DOC_CLASS'], list(objects).map((o) => [o.id, o.name, o.mask, o.status, o.docClass]))
      : h('p', { class: 'hint' }, `No object has the mask ${mask.value}.`));
  }, 'Reading the objects through the Indexserver...');

  const objectId = h('input', { value: '', placeholder: 'object id', size: 12 });
  const objectOut = h('div');
  const readObject = () => busy(objectOut, async () => {
    const object = await api(`/api/elo/object?id=${encodeURIComponent(objectId.value)}`);
    objectOut.replaceChildren(
      h('p', { class: 'ok' }, `Object ${object.id} · ${object.name} · mask ${object.mask}`),
      table(['Field', 'Value'], Object.entries(object.fields ?? {}).map(([name, value]) => [name, value])));
  }, 'Reading the object through the Indexserver...');

  view.append(
    card('ELO / DATEV', h('p', { class: 'hint' }, 'The IX importer channel, done by this page: the browser creates the container, uploads the file, sets the DATEV map value and DX_STATUS = Start.')),
    card('Send a document to DocXtractor',
      h('div', { class: 'row' }, h('label', {}, 'File (PDF or TIFF)', file), h('label', {}, 'Container mask', container), h('label', {}, 'Document mask', documentMask), h('label', {}, 'Doc type', docType),
        h('button', { class: 'primary', onclick: send }, 'Send')), output),
    card('Objects by mask', h('div', { class: 'row' }, h('label', {}, 'Mask', mask), h('button', { class: 'primary', onclick: loadQueue }, 'Read')), queueOut),
    card('Read an object', h('div', { class: 'row' }, h('label', {}, 'Object id', objectId), h('button', { class: 'primary', onclick: readObject }, 'Read')), objectOut));
}

async function ocrTab(view) {
  if (STATIC_BUILD) return staticOcrTab(view);
  const files = h('input', { type: 'file', multiple: true, accept: '.pdf,.tif,.tiff,.jpg,.jpeg,.png,.docx,.xlsx,.txt,.xml,.html' });
  const output = h('div');
  const run = async () => {
    const uploads = await readFiles(files);
    output.replaceChildren();
    for (const upload of uploads) {
      const box = h('div');
      output.append(card(upload.name, box));
      await busy(box, async () => {
        const result = await api('/api/ocr', upload);
        remember(`Textreader ${upload.name}`, { 'text.characters': String(result.text.length) });
        box.replaceChildren(flow([['Archive', `object ${result.documentId}`], ['Textreader', `${Math.round(result.waitedMs / 1000)} s`], ['Full text', `${result.text.length} characters`]], 2, { finished: true }),
          h('button', { onclick: () => download(`${upload.name}.txt`, result.text) }, 'Download text'), previewView(upload, result), h('pre', {}, result.text));
      }, 'Archiving and waiting for the Textreader...');
    }
  };
  // OCR with positions: the image the OCR read, with the box of every word or character drawn over it.
  const imageFile = h('input', { type: 'file', accept: '.png,.jpg,.jpeg,.pdf' });
  const pageNumber = h('input', { type: 'number', min: '1', value: '1', title: 'Page of the PDF', style: 'width:5em' });
  const language = h('select', {}, ...['German', 'English', 'French', 'Spanish', 'Italian'].map((l) => h('option', { value: l }, l)));
  const positionsOut = h('div');
  // A sample invoice is painted on a canvas (white page, black text) and sent as a PNG, like a scan.
  const paintInvoice = (lines) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1240;
    canvas.height = 120 + lines.reduce((sum, l) => sum + (l.gap ? 24 : (l.size ?? 26) + 12), 0);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'top';
    let y = 60;
    for (const line of lines) {
      if (line.gap) { y += 24; continue; }
      const size = line.size ?? 26;
      ctx.font = `${line.bold ? 'bold ' : ''}${size}px Arial`;
      ctx.fillText(line.text, 60, y);
      y += size + 12;
    }
    return canvas.toDataURL('image/png').split(',')[1];
  };
  const sampleList = (await api('/api/ocr/samples')).samples;
  const sampleChoice = h('select', {}, ...sampleList.map((s) => h('option', { value: s.id }, `${s.title} (${s.number})`)));
  const useSample = () => {
    const sample = sampleList.find((s) => s.id === sampleChoice.value);
    return showPositions({ name: `${sample.id}_${sample.number}.png`, base64: paintInvoice(sample.lines) });
  };
  // The whole document as Word, HTML and Markdown, rebuilt from the words and their positions.
  const MAX_CONVERT_PAGES = 30;
  const convertOut = h('div');
  const convertProgress = h('p', { class: 'hint' });
  const saveFile = (file) => {
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    const link = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: file.contentType })), download: file.fileName });
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const convertDocument = async () => {
    const [upload] = await readFiles(imageFile);
    if (!upload) { convertOut.replaceChildren(h('p', { class: 'warn' }, 'Choose a PDF or an image first.')); return; }
    const isPdf = /\.pdf$/i.test(upload.name);
    await busy(convertOut, async () => {
      const pages = [];
      let total = 1;
      for (let n = 1; n <= Math.min(total, MAX_CONVERT_PAGES); n += 1) {
        convertProgress.textContent = `Page ${n} of ${total}: image and OCR...`;
        let image = upload;
        if (isPdf) {
          const page = await pdfPageToPng(upload.base64, n);
          total = page.pages;
          image = { name: `${upload.name.replace(/\.pdf$/i, '')}-page-${n}.png`, base64: page.base64 };
        }
        pages.push({ words: (await api('/api/ocr/positions', { ...image, language: language.value })).words });
      }
      const name = upload.name.replace(/\.[^.]+$/, '');
      const files = {};
      for (const format of ['docx', 'html', 'md']) files[format] = await api('/api/ocr/export', { pages, name, format });
      convertProgress.textContent = '';
      convertOut.replaceChildren(
        h('p', { class: 'ok' }, `${pages.length} page(s) converted${total > pages.length ? ` (only the first ${MAX_CONVERT_PAGES} of ${total})` : ''}. Rebuilt from the words and their positions: headings, paragraphs and tables are guessed from the layout.`),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => saveFile(files.docx) }, 'Download Word (.docx)'),
          h('button', { class: 'primary', onclick: () => saveFile(files.html) }, 'Download HTML'),
          h('button', { class: 'primary', onclick: () => saveFile(files.md) }, 'Download Markdown')));
    }, 'Converting the document (one OCR run per page)...');
  };
  const showPositions = async (given) => {
    let upload = given ?? (await readFiles(imageFile))[0];
    if (!upload) { positionsOut.replaceChildren(h('p', { class: 'warn' }, 'Choose a PNG, JPEG or PDF file, or a sample invoice, first.')); return; }
    let converted = '';
    if (/.pdf$/i.test(upload.name)) {
      // A PDF is turned into an image first (pdf.js, in this browser); the OCR then reads that image.
      try {
        const page = await pdfPageToPng(upload.base64, Number(pageNumber.value));
        upload = { name: `${upload.name.replace(/.pdf$/i, '')}-page-${page.page}.png`, base64: page.base64 };
        converted = `PDF page ${page.page} of ${page.pages} converted to an image. `;
      } catch (error) {
        positionsOut.replaceChildren(h('p', { class: 'bad' }, `The PDF could not be turned into an image: ${error.message}`));
        return;
      }
    }
    const mime = /.jpe?g$/i.test(upload.name) ? 'image/jpeg' : 'image/png';
    const src = `data:${mime};base64,${upload.base64}`;
    await busy(positionsOut, async () => {
      const result = await api('/api/ocr/positions', { ...upload, language: language.value });
      remember(`OCR positions ${upload.name}`, { 'ocr.characters': String(result.characters), 'ocr.words': String(result.words.length) });
      const picture = h('div');
      const draw = (mode) => picture.replaceChildren(ocrOverlay(src, result, mode));
      const mode = h('select', { onchange: () => draw(mode.value) }, h('option', { value: 'words' }, 'Boxes per word'), h('option', { value: 'chars' }, 'Boxes per character'));
      draw('words');
      positionsOut.replaceChildren(
        flow([['Image', `${result.width} x ${result.height} px`], ['OCR', `${result.characters} characters`], ['Words', String(result.words.length)]], 2, { finished: true }),
        h('p', { class: 'hint' }, `${converted}Coordinates are pixels of the image, origin at the top left. Hover a box to see its text and [left, top, right, bottom].`),
        h('div', { class: 'row' }, mode, h('button', { onclick: () => download(`${upload.name}.positions.json`, JSON.stringify(result.words, null, 1)) }, 'Download words (JSON)')),
        picture, h('pre', {}, result.text));
    }, 'Running the OCR on the image...');
  };

  // Direct conversion: the ABBYY FineReader Engine installed with ELO converts the document on that machine.
  const directFile = h('input', { type: 'file', accept: '.pdf,.tif,.tiff,.png,.jpg,.jpeg,.bmp' });
  const directLanguage = h('select', {}, ...['German', 'English', 'French', 'Spanish', 'Italian'].map((l) => h('option', { value: l }, l)));
  const directChoices = DIRECT_FORMATS.map(([value, label, on]) => ({ value, box: h('input', { type: 'checkbox', checked: on }), label }));
  const engine = await api('/api/finereader/status').catch(() => ({ localCopy: { available: false } }));
  const directEngine = h('select', {}, h('option', { value: 'machine', disabled: Boolean(engine.unavailable) }, 'Engine of the ELO machine'), h('option', { value: 'copy', disabled: !engine.localCopy.available, selected: engine.localCopy.available }, 'Local copy (vendor-abbyy)'));
  const directOut = h('div');
  const convertDirect = async () => {
    const [upload] = await readFiles(directFile);
    const formats = directChoices.filter((c) => c.box.checked).map((c) => c.value);
    if (!upload || !formats.length) { directOut.replaceChildren(h('p', { class: 'warn' }, 'Choose a file and at least one format.')); return; }
    await busy(directOut, async () => {
      const result = await api('/api/ocr/direct', { ...upload, engine: directEngine.value, language: directLanguage.value, formats });
      const base = upload.name.replace(/\.[^.]+$/, '');
      const save = (file) => {
        const link = h('a', { href: URL.createObjectURL(new Blob([Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))], { type: mediaTypeOf(file.format) })), download: `${base}.${file.format}` });
        link.click();
        URL.revokeObjectURL(link.href);
      };
      directOut.replaceChildren(
        h('p', { class: result.files.length === formats.length ? 'ok' : 'warn' }, `${result.files.length} of ${formats.length} formats converted in ${result.seconds} s by the ABBYY engine.`),
        h('div', { class: 'row' }, result.files.map((file) => h('button', { class: 'primary', onclick: () => save(file) }, `Download ${file.format.toUpperCase()} (${file.size} bytes)`))),
        h('pre', {}, result.log.join('\n')));
    }, 'Starting the ABBYY engine and converting (about 10-60 s)...');
  };

  // Restart: bound to the machine shown now, so that a later change of machine cannot restart another one.
  const restartBox = h('div');
  const [seen, shown] = await Promise.all([api('/api/learn/options'), api('/api/config')]);
  const machine = shown.target.type === 'local' ? 'this computer' : shown.target.name ?? shown.target.type;
  const restart = async (role) => {
    const what = role === 'textreader' ? 'the ELO Textreader' : 'the ELO Indexserver';
    const effect = role === 'textreader'
      ? 'Documents being converted right now are retried.'
      : 'ELO is not available for about three minutes: every user and DocXtractor lose the connection meanwhile.';
    if (!window.confirm(`Restart ${what} on ${machine}?\n${effect}`)) return;
    await busy(restartBox, async () => {
      const result = await api('/api/elo/restart', { role, confirm: 'RESTART', hostId: seen.hostId });
      restartBox.replaceChildren(h('p', { class: result.ready ? 'ok' : 'warn' },
        `${list(result.restarted).join(', ')} restarted in ${result.seconds} s.${result.ready ? ' It is ready: try the extraction again.' : ' It did not answer yet: wait a minute and try again.'}`));
    }, `Restarting ${what}; this can take a few minutes`);
  };
  view.append(card('ELO Textreader',
    h('p', { class: 'hint' }, 'The file is archived in "DocXtractor Lab/Textreader"; the app then downloads the full text ELO Textreader produced. The Textreader returns plain text, not invoice fields.'),
    h('div', { class: 'row' }, files, h('button', { class: 'primary', onclick: () => run() }, 'Extract text'))), output,
  card('How the Textreader is called and what it returns',
    h('details', {},
      h('summary', {}, 'Show the API calls and the possible results'),
      h('p', {}, 'The lab never talks to the Textreader itself. It talks to the ELO Indexserver over its REST API (', h('code', {}, 'POST {IX}/rest/IXServicePortIF/<operation>'), ', Basic authentication); the Indexserver hands the work to the Textreader and keeps the results. There are two ways in:'),
      h('h3', {}, 'A. Archive the file (the Textreader tab, button "Extract text")'),
      h('ol', {},
        h('li', {}, h('code', {}, 'createDoc'), ' + ', h('code', {}, 'checkinDocBegin'), ': a document is created in "DocXtractor Lab/Textreader" and ELO returns an upload URL.'),
        h('li', {}, 'The file bytes are sent to that URL (', h('code', {}, 'POST'), ', ', h('code', {}, 'application/octet-stream'), ') and ', h('code', {}, 'checkinDocEnd'), ' archives it.'),
        h('li', {}, 'The Indexserver queues one job per conversion for the Textreader (visible as ', h('code', {}, '...-FT-...'), ' and ', h('code', {}, '...-PV-...'), ' in its report log). Nothing is returned to the caller: the call is asynchronous.'),
        h('li', {}, 'The lab asks ', h('code', {}, 'checkoutDoc'), ' every 4 s. When ', h('code', {}, 'docs[0].fulltextContent'), ' has a URL the job is done, and the text is downloaded from that URL (Basic authentication). For images, Word and similar documents it also holds ', h('code', {}, 'docs[0].preview'), ', the PDF preview ELO clients show (a separate job that can finish later). A PDF and a plain .txt get no preview: ELO shows them as they are.'),
        h('li', {}, 'Typical times on the test VM: 38-70 s for a PDF, 85-100 s for a PNG while the queue is busy.')),
      h('h3', {}, 'B. Direct OCR on image data (the card below)'),
      h('ol', {},
        h('li', {}, h('code', {}, 'processOcr'), ' with the image in ', h('code', {}, 'recognizeFile.imageData'), ' and an ', h('code', {}, 'outputFormat'), ': the call is synchronous.'),
        h('li', {}, 'The answer holds a stream URL (', h('code', {}, '/ix-Contelo/rest/getstream?...'), ') that can be read only once: format 7 gives the character positions as XML, format 4 a searchable PDF.')),
      h('h3', {}, 'What can come back'),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, "Result"), h('th', {}, "Format"), h('th', {}, "How to get it"), h('th', {}, "Seen in this lab"))), h('tbody', {}, h('tr', {}, h('td', {}, "Full text"), h('td', {}, "text/plain (UTF-8)"), h('td', {}, "A: docs[0].fulltextContent"), h('td', {}, "Yes")), h('tr', {}, h('td', {}, "Preview PDF (what ELO clients show)"), h('td', {}, "application/pdf"), h('td', {}, "A: docs[0].preview (images, Word, ...; none for a PDF or .txt source) / B: output format 4 (searchable PDF)"), h('td', {}, "Yes: from a PNG and a Word file")), h('tr', {}, h('td', {}, "Character positions"), h('td', {}, "application/ocr-charpos"), h('td', {}, "B: output format 7 (XML, one box per character)"), h('td', {}, "Yes")), h('tr', {}, h('td', {}, "Word, enriched Word, HTML"), h('td', {}, "-"), h('td', {}, "Not offered"), h('td', {}, "No: no log line or API result produced one")))),
      h('h3', {}, 'Example with curl'),
      h('p', { class: 'hint' }, 'Each command was run against the test VM. jq is used to read the JSON.'),
      h('pre', {}, CURL_EXAMPLE),
      h('p', { class: 'hint' }, 'Sources the Textreader converted in its logs: PDF, PNG, HTML and XML. Its configuration names the HTTP port 8100, but on the test VM nothing listens there: the Textreader listens on 9060 (HTTP: every path tried answered 404, so no usable API was found), 9061, 50666 and 50667. Its ABBYY FineReader Engine 12.5 runs as child processes of the Textreader with an ELO OEM licence file that ELO writes to a temporary folder at each start; that licence data is inside the ELO jar, so a small Java program (scripts/abbyy/Convert.java in the lab) can start the same engine: on the test VM it converted a PDF invoice to DOCX, HTML, RTF, XLSX, ODT and TXT. Only the FineReader Engine is installed (no FineReader window, and an OEM Engine licence). The button below works anywhere and needs no licence: Word, HTML and Markdown are built by the lab from the word boxes: the button Convert to Word, HTML and Markdown (card below) rebuilds headings, paragraphs and tables from the layout, so they are a good guess, not ABBYY output.')),
    ),

  card('OCR with character positions',
    h('p', { class: 'hint' }, 'Upload an image or a PDF (a PDF page is turned into an image in the browser first). It is sent straight to the OCR of the Indexserver (processOcr) and draws what it recognised over the image. The Textreader tab above only returns plain text; this shows the position of each character, which is what the OCR produces for ELO (application/ocr-charpos).'),
    h('div', { class: 'row' }, imageFile, h('label', { class: 'hint' }, 'PDF page ', pageNumber), language, h('button', { class: 'primary', onclick: () => showPositions() }, 'Recognise and draw boxes')),
    h('div', { class: 'row' }, h('span', { class: 'hint' }, 'Or test with a sample invoice:'), sampleChoice, h('button', { onclick: () => useSample() }, 'Test with this invoice')),
    h('div', { class: 'row' }, h('span', { class: 'hint' }, 'Convert the chosen file (every page of a PDF) to an editable document:'), h('button', { onclick: () => convertDocument() }, 'Convert to Word, HTML and Markdown')),
    convertProgress, convertOut,
    positionsOut),
  card('Direct conversion with ABBYY FineReader',
    h('p', { class: 'hint' }, 'Uses the ABBYY FineReader Engine that ELO installed for its Textreader, on the machine chosen in the Connection tab, or the local copy in the git-ignored folder vendor-abbyy if there is one. It returns the real ABBYY result in the formats you tick, more faithful than the reconstruction above. Markdown is not an ABBYY format: it is written from its XML. Without a local copy it needs a machine with ELO installed (not the simulator).'),
    h('div', { class: 'row' }, directFile, directLanguage, directEngine),
    h('div', { class: 'row' }, directChoices.map((c) => h('label', {}, c.box, ` ${c.label}  `)), h('button', { class: 'primary', onclick: () => convertDirect() }, 'Convert with ABBYY')),
    directOut),
  card('Restart',
    h('p', { class: 'hint' }, `The Textreader gets its documents from the Indexserver. If every file ends with "no full text", restart them on ${machine}. On the test VM, restarting the Indexserver was what unblocked a queue that had been stuck since the day before.`),
    h('div', { class: 'row' },
      h('button', { onclick: () => restart('textreader') }, 'Restart the Textreader'),
      h('button', { onclick: () => restart('indexserver') }, 'Restart the Indexserver')),
    restartBox));
}

// ---------------------------------------------------------------- Test invoices
async function waitForExchange(sample, note) {
  const { sent } = await api('/api/send', { files: [{ name: sample.fileName, base64: sample.base64 }], subsystem: 'Invoice', category: 'Invoice' });
  const stackId = sent[0].stackId;
  const started = Date.now();
  while (Date.now() - started < 6 * 60_000) {
    const state = await api(`/api/stack?subsystem=Invoice&stackId=${stackId}`);
    note(`${stackId}: ${state.state.phase}`);
    const result = list(state.results).find((r) => r.analysis);
    if (result) return analysisValues(result.analysis);
    if (state.state.phase.endsWith('error')) throw new Error(state.state.phase);
    await sleep(5000);
  }
  throw new Error(`No result for ${stackId} after 6 minutes`);
}

async function waitForElo(sample, note) {
  const sent = await api('/api/elo/send', { name: sample.fileName, base64: sample.base64, docType: 'INCOMING' });
  const started = Date.now();
  while (Date.now() - started < 6 * 60_000) {
    const object = await api(`/api/elo/object?id=${sent.containerId}`);
    const status = object.fields.DX_STATUS ?? '';
    note(`object ${sent.containerId}: ${status || 'waiting for DX_STATUS'}`);
    if (/^done$/i.test(status)) return object.fields;
    if (/kann nicht|fehler|error/i.test(status)) throw new Error(status);
    await sleep(5000);
  }
  throw new Error('No result from ELO after 6 minutes');
}

const ENGINES = {
  docxtractor: { label: 'DocXtractor (Invoice, Exchange)', run: waitForExchange },
  elo: { label: 'DocXtractor (Invoice4Datev, ELO)', run: waitForElo },
  textreader: {
    label: 'ELO Textreader',
    run: async (sample, note) => {
      note('archiving and waiting for the full text');
      return (await api('/api/ocr', { name: sample.fileName, base64: sample.base64 })).text;
    },
  },
};

function downloadPdf(sample) {
  const bytes = Uint8Array.from(atob(sample.base64), (c) => c.charCodeAt(0));
  const type = sample.fileName.endsWith('.xml') ? 'application/xml' : 'application/pdf';
  const link = h('a', { href: URL.createObjectURL(new Blob([bytes], { type })), download: sample.fileName });
  link.click();
  URL.revokeObjectURL(link.href);
}

function expectedView(sample) {
  return h('details', {}, h('summary', {}, `Expected values of ${sample.fileName}`),
    Object.entries(sample.expected).map(([engine, rows]) => h('div', {}, h('h3', {}, ENGINES[engine].label), table(['Field', 'Expected'], rows.map((r) => [r.field, r.expected])))));
}

async function testInvoices(view, format = 'pdf') {
  const data = await api(`/api/samples?format=${format}`);
  const formatSelect = select(['pdf', 'zugferd', 'xml'], format);
  formatSelect.addEventListener('change', () => {
    view.replaceChildren();
    testInvoices(view, formatSelect.value).catch((error) => view.append(errorBox(error)));
  });
  const preview = h('div');
  const checks = Object.entries(ENGINES).map(([key, engine]) => [key, h('input', { type: 'checkbox', checked: key !== 'elo' }), engine.label]);
  const output = h('div');
  const summaryBox = h('div');
  const summary = [];
  const draw = () => summaryBox.replaceChildren(h('h3', {}, 'Summary'), table(['Invoice', 'Engine', 'Matched', 'Score'],
    summary.map((r) => [r.invoice, r.engine, r.matched, h('span', { class: r.percent === 100 ? 'ok' : r.percent >= 70 ? 'warn' : 'bad' }, r.score)])));

  const runOne = async (sample, engine) => {
    const progress = waiting(h, 'Starting...');
    const box = card(`${sample.invoice.title}: ${ENGINES[engine].label}`, progress);
    output.prepend(box);
    const entry = { invoice: sample.fileName, engine: ENGINES[engine].label, matched: '', score: 'failed', percent: 0 };
    try {
      const actual = await ENGINES[engine].run(sample, (message) => progress.setText(message));
      const verdict = evaluate(sample.expected[engine], actual);
      Object.assign(entry, { matched: `${verdict.matched} / ${verdict.total}`, score: `${verdict.percent} %`, percent: verdict.percent });
      progress.stop();
      progress.className = 'hint';
      progress.textContent =`${verdict.matched} of ${verdict.total} expected values matched (${verdict.percent} %).`;
      box.append(
        table(['Field', 'Expected', 'Returned', 'Status'], verdict.rows.map((r) => [r.field, r.expected, r.actual, h('span', { class: r.status === 'match' ? 'ok' : r.status === 'mismatch' ? 'bad' : 'warn' }, r.status)]), (i) => (verdict.rows[i].status === 'match' ? '' : 'differs')),
        typeof actual === 'string' ? h('details', {}, h('summary', {}, 'Full text returned'), h('pre', {}, actual)) : h('details', {}, h('summary', {}, 'All values returned'), code(JSON.stringify(actual, null, 2), 'json')));
      remember(`${ENGINES[engine].label} ${sample.fileName}`, typeof actual === 'string' ? { 'text.matched': entry.matched } : Object.fromEntries(Object.entries(actual).map(([k, v]) => [k, String(v)])));
    } catch (error) {
      progress.replaceWith(errorBox(error));
    }
    summary.push(entry);
    draw();
  };

  let running = false;
  const runSuite = async (samples) => {
    const engines = checks.filter(([, box]) => box.checked).map(([key]) => key);
    if (running || !engines.length) return;
    running = true;
    try {
      for (const sample of samples) {
        for (const engine of engines) await runOne(sample, engine);
      }
    } finally {
      running = false;
    }
  };

  const sampleRows = data.samples.map((sample) => [
    sample.invoice.title, sample.invoice.number, sample.invoice.date, `${sample.invoice.vendor.name}${sample.invoice.vendor.known ? ' (known)' : ''}`,
    sample.invoice.totals.gross.toFixed(2), sample.invoice.purpose,
    h('span', {}, h('button', { onclick: () => preview.replaceChildren(documentViewer({ name: sample.fileName, base64: sample.base64 })) }, 'View'), ' ',
      h('button', { onclick: () => downloadPdf(sample) }, 'Download'), ' ', h('button', { onclick: () => runSuite([sample]) }, 'Run')),
  ]);

  const vendor = h('select', {}, data.vendors.map((v) => h('option', { value: v.key }, `${v.name}${v.known ? ' (known)' : ''}`)));
  const rate = select(['19', '7', '0', 'mixed'], '19');
  const items = h('input', { type: 'number', min: 1, max: 20, value: 4, style: 'width:80px' });
  const daysAgo = h('input', { type: 'number', min: 0, max: 60, value: 3, style: 'width:80px' });
  const seed = h('input', { type: 'number', min: 1, value: Math.floor(Math.random() * 9000) + 1000, style: 'width:100px' });
  const number = h('input', { placeholder: 'automatic' });
  const credit = h('input', { type: 'checkbox' });
  const generated = h('div');
  const generate = () => busy(generated, async () => {
    const sample = await api('/api/generate', {
      vendor: vendor.value, rate: rate.value === 'mixed' ? 'mixed' : Number(rate.value), items: items.value,
      daysAgo: daysAgo.value, seed: seed.value, number: number.value, creditNote: credit.checked, format: formatSelect.value,
    });
    generated.replaceChildren(h('p', {}, h('code', {}, sample.fileName), ` dated ${sample.invoice.date}, gross ${sample.invoice.totals.gross.toFixed(2)} EUR`),
      h('div', { class: 'row' }, h('button', { onclick: () => downloadPdf(sample) }, 'Download'),
        h('button', { onclick: () => preview.replaceChildren(documentViewer({ name: sample.fileName, base64: sample.base64 })) }, 'View'),
        h('button', { class: 'primary', onclick: () => runSuite([sample]) }, 'Test with the selected engines'),
        h('button', { onclick: () => { seed.value = Number(seed.value) + 1; generate(); } }, 'Another one')),
      expectedView(sample));
  });

  view.append(
    card('Engines and format', h('div', { class: 'row' }, field('Invoice format (also used by the generator)', formatSelect), checks.map(([, box, label]) => h('label', {}, label, box))), h('p', { class: 'hint' }, 'The demo license allows 50 pages per day and every DocXtractor run uses pages. The ELO engine and the Textreader both create objects in the repository.')),
    card('Five reference invoices (dates are relative to today)', table(['Case', 'Number', 'Date', 'Vendor', 'Gross EUR', 'What it checks', ''], sampleRows),
      h('button', { class: 'primary', onclick: () => runSuite(data.samples) }, 'Run all five'), data.samples.map(expectedView)),
    card('Invoice generator', h('div', { class: 'row' }, field('Vendor', vendor), field('VAT', rate), field('Line items', items), field('Days ago', daysAgo), field('Seed', seed), field('Invoice number', number), field('Credit note', credit),
      h('button', { onclick: generate }, 'Generate')), generated),
    card('Viewer', preview),
    card('Results', summaryBox, output));
}

// ---------------------------------------------------------------- Workflows
async function workflows(view) {
  const output = h('div');
  const scan = () => busy(output, async () => {
    const data = await api('/api/elo/integration');
    const buttonTable = (rows) => table(['Ribbon tab', 'Button', 'Group', 'Action definition', 'Creates form', 'Starts workflow'], rows.map((b) => [b.tab, b.button, b.group, b.action, b.createsForm, b.startsWorkflow]));
    const diagrams = [];
    output.replaceChildren(
      h('p', {}, `Scanned ${data.scanned.forms} storage forms, ${data.scanned.workflowTemplates} workflow templates and ${data.scanned.buttons} ribbon buttons.`),
      ...list(data.warnings).map((w) => h('p', { class: 'warn' }, w)),
      card('Storage forms with DocXtractor fields', table(['Form', 'Fields', 'Documents', 'Folders'], list(data.forms).map((f) => [f.name, list(f.fields).join(', '), f.forDocuments ? 'yes' : 'no', f.forFolders ? 'yes' : 'no']))),
      card(`Workflow templates that talk to DocXtractor or OCR (${list(data.workflows).length})`, list(data.workflows).map((w) => {
        const diagram = h('div', { class: 'mermaid' }, w.diagram);
        const details = h('details', {}, h('summary', {}, `${w.name}: ${list(w.dxNodes).length} of ${w.nodeCount} nodes involved`),
          h('p', {}, list(w.calledBy).length ? `Referenced by: ${list(w.calledBy).join(', ')}` : 'No other template references this one.'),
          table(['Node', 'Name', 'Role', 'Configuration'], list(w.dxNodes).map((n) => [n.id, n.name, n.role, n.config])),
          h('p', { class: 'hint' }, 'Highlighted nodes are the ones listed above.'), diagram);
        diagrams.push([details, diagram]);
        return details;
      })),
      card('Ribbon buttons of the related solutions', buttonTable(list(data.buttons).filter((b) => b.related)),
        h('details', {}, h('summary', {}, 'All ribbon buttons'), buttonTable(list(data.buttons)))));
    for (const [details, node] of diagrams) {
      details.addEventListener('toggle', () => { if (details.open) drawDiagram(node); }, { once: true });
    }
  }, 'Reading storage forms, workflow templates and action definitions...');
  view.append(card('How does ELO hand documents to DocXtractor?', h('p', { class: 'hint' }, 'Read-only scan of the connected repository. Buttons defined by client scripts instead of action definitions are not detected.'),
    h('button', { class: 'primary', onclick: scan }, 'Scan the repository')), output);
}

// ---------------------------------------------------------------- Viewer
async function viewerTab(view) {
  const file = h('input', { type: 'file', accept: '.pdf,.xml' });
  const output = h('div');
  file.addEventListener('change', () => busy(output, async () => {
    const [upload] = await readFiles(file);
    if (upload) output.replaceChildren(documentViewer(upload));
  }));
  view.append(card('Invoice viewer', h('p', { class: 'hint' }, 'Opens PDF, electronic invoice XML (CII or UBL) and ZUGFeRD PDFs. The file stays in your browser.'), file), card('', output));
}

// ---------------------------------------------------------------- Simulator
function formatReport(title, report) {
  const lists = ['missingFields', 'unknownFields', 'missingTables', 'missingColumns', 'wrongTypes'].filter((key) => list(report[key]).length);
  return h('div', {}, h('p', { class: report.valid ? 'ok' : 'bad' }, `${title}: ${report.valid ? 'complete' : 'incomplete'} (${report.presentFields} of ${report.requiredFields} required fields present)`),
    lists.map((key) => h('details', {}, h('summary', {}, `${key}: ${list(report[key]).length}`), h('p', {}, list(report[key]).join(', ')))));
}

async function simulatorTab(view) {
  const state = await api('/api/sim');
  const provider = h('select', {}, Object.entries(state.providers).map(([key, p]) => h('option', { value: key }, p.label)));
  provider.value = state.provider;
  const model = h('input', { value: state.model, placeholder: 'model name', size: 24 });
  const baseUrl = h('input', { value: state.baseUrl, placeholder: 'default', size: 28 });
  const apiKey = h('input', { type: 'password', placeholder: state.keySet ? 'key configured' : 'API key', size: 24 });
  const documentType = select(state.documentTypes, state.documentType);
  const note = h('div');
  // The list stays next to the free text field: a model that is not listed can still be typed.
  const models = h('select', { 'aria-label': 'Available models' });
  const modelNote = h('span', { class: 'hint' });
  models.hidden = true;
  models.addEventListener('change', () => { model.value = models.value; });
  const loadModels = async () => {
    modelNote.textContent = 'Loading models...';
    models.hidden = true;
    try {
      const { models: found } = await api('/api/sim/models', { provider: provider.value, baseUrl: baseUrl.value, apiKey: apiKey.value });
      models.replaceChildren(...found.map((m) => h('option', { value: m.id }, `${m.id}${provider.value === 'ollama' && m.vision ? ' (reads images: OCR)' : ''}`)));
      models.hidden = !found.length;
      if (found.length) { if (!found.some((m) => m.id === model.value)) model.value = found[0].id; models.value = model.value; }
      modelNote.textContent = found.length ? `${found.length} models` : 'No models found';
    } catch (error) { modelNote.textContent = error.message; }
  };
  const hints = () => {
    const p = state.providers[provider.value];
    model.placeholder = p.model || 'model name';
    baseUrl.placeholder = p.baseUrl || 'not used';
  };
  provider.addEventListener('change', () => {
    const p = state.providers[provider.value];
    model.value = '';
    baseUrl.value = p.prefill ? p.baseUrl : '';
    models.hidden = true;
    modelNote.textContent = '';
    hints();
    if (provider.value === 'ollama') loadModels();
  });
  hints();
  if (state.providers[provider.value].prefill && !baseUrl.value) baseUrl.value = state.providers[provider.value].baseUrl;
  if (provider.value === 'ollama' || state.keySet) loadModels();
  const save = async () => {
    const saved = await api('/api/sim/config', form());
    // The key stays on the server; it is not kept in the page.
    apiKey.value = '';
    apiKey.placeholder = saved.keySet ? 'key configured' : 'API key';
  };
  const form = () => ({ provider: provider.value, model: model.value, baseUrl: baseUrl.value, apiKey: apiKey.value, documentType: documentType.value });
  const testLlm = () => busy(note, async () => {
    const answer = await api('/api/sim/test', form());
    note.replaceChildren(h('p', { class: 'ok' }, `Connection works: ${answer.provider}, model ${answer.model}, ${answer.ms} ms. Choose Save to use it.`));
  }, 'Testing the connection...');
  const file = h('input', { type: 'file', accept: '.pdf,.xml' });
  const result = h('div');
  const test = () => busy(result, async () => {
    const [upload] = await readFiles(file);
    if (!upload) throw new Error('Select a PDF or XML file');
    await save();
    // A model with vision reads scans itself: the pages of a PDF go to it as pictures.
    if (asImages.checked && provider.value !== 'rules' && /\.pdf$/i.test(upload.name)) {
      const first = await pdfPageToPng(upload.base64, 1);
      upload.images = [first.base64];
      for (let page = 2; page <= Math.min(first.pages, 4); page += 1) upload.images.push((await pdfPageToPng(upload.base64, page)).base64);
    }
    const data = await api('/api/sim/extract', upload);
    const json = JSON.stringify(data.analysis);
    const filled = Object.values(data.analysis.data.analyseresult.fields).filter((f) => f.value !== '');
    result.replaceChildren(
      h('p', {}, `Extracted by ${data.source.engine === 'llm' ? `LLM (${data.source.provider}, model ${data.source.model})` : 'rules (no AI)'}: ${data.documentType}, ${data.ms} ms, ${filled.length} fields filled.`),
      formatReport('What the provider returned', data.modelFormat), formatReport('Final DocXtractor-format result', data.resultFormat),
      table(['Field', 'Value'], filled.map((f) => [f.name, String(f.value)])),
      h('details', {}, h('summary', {}, 'Complete result JSON'), h('button', { onclick: () => download('simulated-result.json', pretty(json)) }, 'Download'), code(pretty(json), 'json')),
      h('details', {}, h('summary', {}, 'Source document'), documentViewer(upload)));
    remember(`Simulator ${data.provider} ${upload.name}`, Object.fromEntries(filled.map((f) => [f.name, String(f.value)])));
  }, 'Extracting...');
  const asImages = h('input', { type: 'checkbox' });
  const prompt = h('div');
  const activate = (type) => busy(note, async () => {
    if (type === 'simulator') await save();
    const real = async () => {
      const config = await api('/api/config');
      return config.mode === 'docker' ? { type: 'docker' } : config.vmName ? { type: 'vm', name: config.vmName } : { type: 'local' };
    };
    const answer = await api('/api/target', type === 'simulator' ? { type } : await real());
    note.replaceChildren(h('p', { class: 'ok' }, type === 'simulator' ? `All tabs now talk to the simulator (Exchange, ELO and Textreader). IX base URL: ${answer.eloUrl}` : 'All tabs now talk to the real system again.'));
    await refreshHealth();
  });
  view.append(
    card('Simulator of DocXtractor and the Textreader',
      h('p', { class: 'hint' }, 'It implements the Exchange directory protocol and the part of the Indexserver REST API this app uses, and answers in the DocXtractor result format. With an LLM provider the whole document is sent to that provider: use test documents unless you are allowed to send real ones.'),
      h('div', { class: 'row' }, field('Provider', provider), field('Model', model), field('Base URL', baseUrl), field('API key (kept in server memory)', apiKey), field('Document type', documentType),
        h('button', { onclick: () => busy(note, async () => { await save(); note.replaceChildren(h('p', { class: 'ok' }, 'Settings saved for this server session.')); }) }, 'Save'),
        h('button', { onclick: testLlm }, 'Test connection')),
      h('div', { class: 'row' }, h('button', { onclick: loadModels }, 'Load models'), models, modelNote),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => activate('simulator') }, 'Use the simulator as target'), h('button', { onclick: () => activate('real') }, 'Back to the real system')), note),
    card('Try an extraction', h('div', { class: 'row' }, file, h('button', { class: 'primary', onclick: test }, 'Extract')),
      h('label', { class: 'check' }, asImages, 'Send the PDF pages as pictures (OCR by the model; needs one that reads images)'), result),
    card('Prompt sent to the LLM', h('button', { onclick: () => busy(prompt, async () => { const data = await api(`/api/sim/prompt?type=${documentType.value}`); prompt.replaceChildren(h('pre', {}, data.prompt)); }) }, 'Show prompt'), prompt));
}

// ---------------------------------------------------------------- Watcher
async function watcher(view) {
  const events = h('div');
  const stacks = h('div');
  const detail = h('div');
  const toggle = h('button', { class: 'primary' }, 'Start watching');
  const known = new Map();
  let active = false;
  let first = true;
  const open = (s) => busy(detail, async () => {
    const query = `subsystem=${encodeURIComponent(s.subsystem)}&stackId=${encodeURIComponent(s.stackId)}`;
    const full = await api(`/api/stack?${query}`);
    const note = h('div');
    detail.replaceChildren(card(`${s.subsystem} / ${s.stackId}`,
      h('p', {}, h('code', {}, full.directory)),
      h('button', { onclick: () => busy(note, async () => { const c = await api('/api/capture', s); note.replaceChildren(h('p', { class: 'ok' }, `Sample saved: ${c.folder} (${c.saved.length} files)`)); }) }, 'Capture as local sample'), note,
      table(['File', 'Bytes', 'Time'], list(full.files).map((f) => [f.name, f.bytes, f.time])),
      full.importXml ? [h('h3', {}, 'import.xml as the sender wrote it'), code(full.importXml, 'xml')] : h('p', { class: 'hint' }, 'No import.xml: stacks created by an importer inside DocXtractor (IX Importer, mail, ELO Flows) have none.'),
      list(full.results).map(resultView)));
  });
  const poll = async () => {
    while (active && toggle.isConnected) {
      try {
        const snapshot = await api('/api/watch?limit=30');
        for (const s of list(snapshot.stacks)) {
          const key = `${s.subsystem}/${s.stackId}`;
          const signature = `${s.state}|${list(s.files).length}`;
          if (!first && known.get(key) !== signature) {
            events.prepend(h('p', {}, h('span', { class: 'log-time' }, `${new Date().toLocaleTimeString()} `), known.has(key) ? 'changed ' : 'new ', h('code', {}, key), ` state=${s.state || 'no trigger'} files=${list(s.files).length}`));
          }
          known.set(key, signature);
        }
        first = false;
        stacks.replaceChildren(table(['Subsystem', 'Stack', 'State', 'Files', 'Time', ''], list(snapshot.stacks).map((s) => [s.subsystem, s.stackId, s.state || 'no trigger', list(s.files).length, s.time, h('button', { onclick: () => open(s) }, 'Inspect')])));
      } catch (error) {
        stacks.replaceChildren(errorBox(error));
      }
      await sleep(4000);
    }
  };
  toggle.addEventListener('click', () => {
    active = !active;
    toggle.textContent = active ? 'Stop watching' : 'Start watching';
    if (active) poll();
  });
  view.append(card('Watch the Exchange directories', h('p', { class: 'hint' }, 'Send an invoice from the real ELO application while this runs: you will see the stack it creates, its import.xml and every state change. Polling every 4 s can miss states shorter than that.'), toggle, h('h3', {}, 'Events'), events), card('Latest stacks', stacks), detail);
}

// ---------------------------------------------------------------- Compare
async function compare(view) {
  if (!runs.length) {
    view.append(card('Compare results', h('p', { class: 'hint' }, 'No results yet. Run a test in another tab; results stay here until the page is reloaded.')));
    return;
  }
  const shown = runs.slice(0, 5);
  const names = [...new Set(shown.flatMap((r) => Object.keys(r.values)))].sort();
  const differs = names.map((n) => new Set(shown.map((r) => r.values[n] ?? '')).size > 1);
  view.append(card('Compare the last runs', h('p', { class: 'hint' }, 'Highlighted rows differ. Exchange results use DocXtractor field names (INV_*), ELO results use metadata names (ACCOUNTING_*).'),
    table(['Field', ...shown.map((r) => r.label)], names.map((n) => [n, ...shown.map((r) => r.values[n] ?? '')]), (i) => (shown.length > 1 && differs[i] ? 'differs' : ''))));
}

// ---------------------------------------------------------------- Database
async function database(view) {
  if (STATIC_BUILD) return staticDatabaseTab(view);
  const config = await api('/api/config');
  const server = h('input', { value: config.dbServer });
  const user = h('input', { value: config.dbUser });
  const password = h('input', { type: 'password', placeholder: config.dbPasswordSet ? (config.mode === 'docker' ? 'set by the installation' : 'stored in .env') : '' });
  const databases = h('div');
  const tables = h('div');
  const rows = h('div');
  const query = (extra) => api('/api/db', { server: server.value, user: user.value, password: password.value, ...extra });
  const showRows = (db, name) => busy(rows, async () => {
    const data = await query({ database: db, table: name, limit: 100 });
    rows.replaceChildren(h('h3', {}, `${db} / ${name}: ${list(data.rows).length} of ${data.total} rows`), table(list(data.columns), list(data.rows).map((r) => list(r))));
  });
  const showTables = (db) => busy(tables, async () => {
    const data = await query({ database: db });
    rows.replaceChildren();
    tables.replaceChildren(h('h3', {}, `Tables of ${db}`), table(['Table', 'Rows', ''], list(data.tables).map((t) => [`${t.schema}.${t.table}`, t.rows, h('button', { onclick: () => showRows(db, `${t.schema}.${t.table}`) }, 'Show')])));
  });
  const connect = () => busy(databases, async () => {
    const data = await query({});
    databases.replaceChildren(table(['Database', 'Access', ''], list(data.databases).map((d) => [d.name, h('span', { class: d.access ? 'ok' : 'bad' }, d.access ? 'yes' : 'no access for this login'), d.access ? h('button', { onclick: () => showTables(d.name) }, 'Tables') : ''])));
  });
  view.append(card('SQL Server (read-only)', h('p', { class: 'hint' }, 'Only SELECT statements built by the app are executed. Columns that look like passwords are masked. See the documentation for what each DocXtractor database holds.'),
    h('div', { class: 'row' }, field('Server', server), field('User', user), field('Password', password), h('button', { class: 'primary', onclick: connect }, 'Connect')), databases), card('', tables, rows));
  if (config.mode === 'docker' && config.dbPasswordSet) connect();
}

// ---------------------------------------------------------------- License
async function license(view) {
  const current = h('div');
  const candidate = h('div');
  const file = h('input', { type: 'file', accept: '.xml' });
  const describe = (l) => h('div', {},
    h('p', {}, l.fileName ? h('code', {}, l.fileName) : null, ' ', h('span', { class: 'badge' }, `${l.product} ${l.type}`), l.daysLeft !== undefined ? h('span', { class: `badge ${l.daysLeft > 30 ? 'ok' : 'bad'}` }, `${l.daysLeft} days left`) : null),
    table(['Property', 'Value'], [['Customer', `${l.customer} (${l.customerNumber})`], ['Key', l.key], ['Valid from', l.starts], ['Expires', l.expires], ['Signature present', l.signed ? 'yes' : 'no']]),
    h('h3', {}, 'Limits'), table(['Limit', 'Value'], list(l.limits).map((x) => [x.name, x.value])),
    h('details', {}, h('summary', {}, `Active features (${list(l.features).length})`), h('ul', {}, list(l.features).map((x) => h('li', {}, x)))));
  const load = () => busy(current, async () => {
    const data = await api('/api/license');
    current.replaceChildren(h('p', {}, h('code', {}, data.directory)), ...list(data.licenses).map(describe));
  });
  const inspect = () => busy(candidate, async () => {
    const [upload] = await readFiles(file);
    if (!upload) throw new Error('Select a license file');
    const data = await api('/api/license/inspect', upload);
    const problems = list(data.problems);
    const confirmation = h('input', { placeholder: 'Type INSTALL' });
    const note = h('div');
    candidate.replaceChildren(describe(data.candidate),
      ...problems.map((p) => h('p', { class: 'bad' }, p)),
      problems.length ? h('p', {}, 'This file cannot be installed.') : h('div', { class: 'row' }, confirmation,
        h('button', {
          onclick: async (event) => {
            const button = event.target;
            button.disabled = true;
            await busy(note, async () => {
              const r = await api('/api/license/install', { base64: upload.base64, fileName: upload.name, confirm: confirmation.value, hostId: data.hostId });
              note.replaceChildren(h('p', { class: 'ok' }, `Installed. Previous license saved in ${r.backup}. Restart CoordinatorKernel to load it.`));
              load();
            });
            button.disabled = false;
          },
        }, `Replace the license on ${data.hostId}`),
        h('button', {
          onclick: async (event) => {
            if (!window.confirm(`Restart CoordinatorKernel on ${data.hostId}? Processing stops for a few minutes.`)) return;
            const button = event.target;
            button.disabled = true;
            await busy(note, async () => {
              const r = await api('/api/restart', { confirm: 'RESTART', hostId: data.hostId });
              note.replaceChildren(h('p', {}, `CoordinatorKernel: ${r.status}`));
            }, 'Restarting, this takes a few minutes...');
            button.disabled = false;
          },
        }, 'Restart CoordinatorKernel')),
      note);
  });
  view.append(card('Installed license', h('p', { class: 'hint' }, 'The signature is verified by DocXtractor at start-up, not by this app.'), current),
    card('Check or replace', h('div', { class: 'row' }, file, h('button', { onclick: inspect }, 'Check file')), candidate));
  load();
}

// ---------------------------------------------------------------- Logs

async function logs(view) {
  const files = select([]);
  const filter = h('input', { placeholder: 'Text filter, e.g. error or a stack ID' });
  const lines = h('input', { type: 'number', value: 300, min: 50, max: 2000, style: 'width:90px' });
  const content = h('div');
  const events = h('div');
  const levels = h('div');
  const read = () => busy(content, async () => {
    const data = await api(`/api/logs?file=${encodeURIComponent(files.value)}&lines=${lines.value}&filter=${encodeURIComponent(filter.value)}`);
    content.replaceChildren(h('pre', { html: list(data.lines).map((l) => colorLog(l, filter.value)).join('\n') || 'No matching lines' }));
  });
  view.append(card('Component logs', h('div', { class: 'row' }, field('Log file', files), field('Filter', filter), field('Lines', lines), h('button', { class: 'primary', onclick: read }, 'Show')), content),
    card('Windows events from smartFIX', events), card('Log level per component (System\\Config\\Components.cfg)', h('p', { class: 'hint' }, 'NoLog writes nothing. DetailTS writes a .sfl file per component start; they grow quickly.'), levels));
  await busy(events, async () => {
    const data = await api('/api/logs');
    files.replaceChildren(...list(data.files).map((f) => h('option', { value: f.file }, `${f.file} (${Math.round(f.bytes / 1024)} KB, ${f.time})`)));
    events.replaceChildren(h('pre', { html: list(data.events).map((e) => colorLog(`${e.time} ${e.level} ${e.text}`)).join('\n') }));
    levels.replaceChildren(table(['Component', 'Log level'], list(data.logging).map((l) => [l.component, l.level])));
  });
}

// ---------------------------------------------------------------- Documentation
let diagramCount = 0;

async function drawDiagram(node) {
  diagramCount += 1;
  try {
    window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral' });
    const { svg } = await window.mermaid.render(`lab-diagram-${diagramCount}`, node.textContent);
    node.innerHTML = svg;
  } catch (error) {
    node.prepend(errorBox(error));
  }
}

async function docs(view) {
  const body = h('div', { class: 'markdown' });
  let doc = 'docxtractor';
  let language = 'es';
  const load = (lang) => busy(body, async () => {
    language = lang;
    const data = await api(`/api/doc?lang=${lang}&doc=${doc}`);
    body.innerHTML = renderMarkdown(data.markdown);
    // One diagram at a time with an explicit ID: batch rendering can reuse IDs and overlap them.
    for (const node of body.querySelectorAll('.mermaid')) await drawDiagram(node);
  });
  const choose = (name) => { doc = name; load(language); };
  view.append(card('', h('div', { class: 'row' }, [['en', 'English'], ['es', 'Español'], ['de', 'Deutsch']].map(([lang, name]) => h('button', { onclick: () => load(lang) }, name)),
    h('button', { onclick: () => choose('docxtractor') }, 'Guide'), h('button', { onclick: () => choose('workflows') }, 'Workflow diagrams')), body));
  load('es');
}

// ---------------------------------------------------------------- Shell
const TABS = [['Connection', overview], ['Exchange folder', exchange], ['ELO / DATEV', eloTab], ['Textreader', ocrTab], ['Test invoices', testInvoices],['Viewer', viewerTab], ['Simulator', simulatorTab], ['Workflows', workflows], ['Watcher', watcher],['Compare', compare], ['Learning', (view) => learningTab(view, { h, api, card, field, table, busy, code, download })], ['Guided tour', (view) => tourTab(view, { h, api, card, busy })], ['Database', database], ['License', license], ['Logs', logs], ['Documentation', docs]];
// Each tab is built once and kept, so running tests continue while another tab is open.
const panes = new Map();

function openTab(index) {
  const [name, render] = TABS[index];
  const view = document.getElementById('view');
  for (const pane of panes.values()) pane.hidden = true;
  let pane = panes.get(name);
  if (!pane || name === 'Compare') {
    pane?.remove();
    pane = h('div');
    panes.set(name, pane);
    view.append(pane);
    if (STATIC_BUILD && STATIC_UNAVAILABLE[name]) pane.append(...staticNotice(name, STATIC_UNAVAILABLE[name]));
    else render(pane).catch((error) => pane.append(errorBox(error)));
  }
  pane.hidden = false;
  [...document.querySelectorAll('#tabs button')].forEach((b, i) => b.classList.toggle('active', i === index));
}

const NATIVE_STATES = { running: ['ok', 'running'], stopped: ['bad', 'stopped'], 'not-detected': ['hint', 'not detected'], unavailable: ['hint', 'not available in Docker'] };
const SIMULATOR_STATES = { active: ['ok', 'running (current target)'], ready: ['ok', 'running (not the target)'], off: ['hint', 'off'] };
const engineState = (name, engine, states) => {
  const [kind, text] = states[engine.state];
  return h('span', { class: `engine ${kind}`, title: engine.where ? `Looked on ${engine.where}` : '' }, `● ${name}: ${text}`);
};

// The static build has no server to ask about its engines: it asks the endpoints it uses.
let staticVerdict = null;
let staticVerdictAt = 0;

async function staticHealth(box) {
  if (!staticVerdict || Date.now() - staticVerdictAt > 60_000) {
    staticVerdict = await probeEndpoints(readSettings());
    staticVerdictAt = Date.now();
  }
  box.replaceChildren(
    h('span', { class: statusKind(staticVerdict.ix) }, `● Indexserver: ${statusText(staticVerdict.ix)}`),
    h('span', { class: 'hint' }, ' · '),
    h('span', { class: statusKind(staticVerdict.textreader) }, `● Textreader: ${statusText(staticVerdict.textreader)}`));
}

const showVersion = (label, commit) => {
  const node = document.getElementById('version');
  if (!label) return;
  node.textContent = `v${label}`;
  if (commit) node.title = `commit ${commit}`;
};

async function refreshHealth() {
  const box = document.getElementById('health');
  if (STATIC_BUILD) {
    staticVersion().then((info) => showVersion(info.version, info.commit));
    await staticHealth(box).catch((error) => box.replaceChildren(h('span', { class: 'bad' }, `● ${error.message}`)));
    return;
  }
  try {
    const [config, engines] = await Promise.all([api('/api/config'), api('/api/engines')]);
    showVersion(config.version, config.versionCommit);
    box.replaceChildren(h('span', {}, `Target: ${config.target.name ?? 'local machine'}`),
      engineState('DocXtractor (native)', engines.native, NATIVE_STATES),
      engineState('Simulator', engines.simulator, SIMULATOR_STATES));
  } catch (error) {
    box.replaceChildren(h('span', { class: 'bad' }, `● ${error.message}`));
  }
}

const FEATURED = ['Connection', 'Simulator'];
document.getElementById('tabs').append(...TABS.map(([name], i) => h('button', { class: FEATURED.includes(name) ? 'featured' : '', onclick: () => openTab(i) }, name)));
// "#documentation" opens that tab directly.
const fromHash = TABS.findIndex(([name]) => name.toLowerCase() === decodeURIComponent(location.hash.slice(1)).toLowerCase());
openTab(Math.max(fromHash, 0));
refreshHealth();
setInterval(refreshHealth, 30_000);
