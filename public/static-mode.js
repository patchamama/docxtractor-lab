// Static mode: the GitHub Pages build runs with no Node backend behind it.
// Anything a browser can do on its own keeps working through direct calls to the ELO Indexserver REST API; every
// other option refuses with a message that names what it would need, instead of failing later in a broken panel.
import { isEmptyBox, parseCharPositions, wordsFromChars } from './ocr-parse.mjs';

export const UNAVAILABLE_MESSAGE = 'Not available in this build: it requires a backend or disk access';
export const SETTINGS_KEY = 'docxtractor-lab.direct';
export const SETTINGS_HINT = 'Set the ELO Indexserver URL, the user and the password in the Direct connection card first';

const OUTPUT_CHAR_XML = 7;
const SORD_ALL = { bset: '72057594037927935' };
const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'pdf'];

// Why each endpoint of the local backend cannot run here. The reason names what the option needs.
const DISK = 'disk access';
const NEEDS = {
  '/api/config': 'the configuration is held by the local server',
  '/api/status': 'the engines are looked for on the local machine',
  '/api/engines': 'the engines are looked for on the local machine',
  '/api/targets': 'the machines are discovered by the local server',
  '/api/target': 'the target machine is held by the local server',
  '/api/target/probe': 'the machines are probed by the local server',
  '/api/browse': 'it browses the disk of the local machine',
  '/api/vm/power': 'it powers a machine on through a local script',
  '/api/elo/connect': 'the connection is held by the local server',
  '/api/elo/send': 'the ELO importer runs in the local backend',
  '/api/elo/queue': 'the queue search is done by the local Indexserver client',
  '/api/elo/integration': 'the DataView configuration is read by the local Indexserver client',
  '/api/elo/restart': 'it restarts a local process',
  '/api/send': 'the ELO importer runs in the local backend',
  '/api/watch': 'it watches a folder on the local machine',
  '/api/stack': 'the stack status is read through the local Indexserver client',
  '/api/file': 'the file is read from the server disk',
  '/api/capture': 'the captures are files on the server disk',
  '/api/captures': 'the captures are files on the server disk',
  '/api/samples': 'the test invoices and vendors are files on the server disk',
  '/api/generate': 'the generated files are written to the server disk',
  '/api/preview': 'the preview is rendered from files on the server disk',
  '/api/open-folder': 'it opens a folder on the server disk',
  '/api/logs': 'the logs are files on the server disk',
  '/api/logs/related': 'the logs are files on the server disk',
  '/api/license': 'the licence files are on the server disk',
  '/api/license/inspect': 'the licence files are on the server disk',
  '/api/license/install': 'it writes the licence to the server disk',
  '/api/restart': 'it restarts a local process',
  '/api/db': 'it connects to the SQL Server from the local backend',
  '/api/doc': 'the documentation is read from the server disk',
  '/api/learn/options': 'the learning files are on the server disk',
  '/api/learn/backups': 'the learning backups are on the server disk',
  '/api/learn/invoice': 'the learning invoices are on the server disk',
  '/api/learn/list': 'the learning files are on the server disk',
  '/api/learn/state': 'the learning files are on the server disk',
  '/api/learn/teach': 'it writes the learning files to the server disk',
  '/api/learn/forget': 'it deletes learning files on the server disk',
  '/api/learn/restore': 'it restores learning files on the server disk',
  '/api/ocr': 'the file is archived in ELO and the Textreader is waited for, and that needs the local importer',
  '/api/ocr/samples': 'the reference invoices are on the server disk',
  '/api/ocr/export': 'Word, HTML and Markdown are built by the local backend',
  '/api/ocr/direct': 'the ABBYY engine is started as a local process',
  '/api/finereader/status': 'the FineReader engine is looked for on the server disk',
  '/api/finereader/machine': 'the FineReader engine is started on a machine through the local bridge',
  '/api/sim': 'the simulated DocXtractor runs in the local backend',
  '/api/sim/config': 'the simulated DocXtractor runs in the local backend',
  '/api/sim/models': 'the model list is asked for by the local backend',
  '/api/sim/prompt': 'the simulated DocXtractor runs in the local backend',
  '/api/sim/extract': 'the simulated DocXtractor runs in the local backend',
  '/api/tours': 'the guided tours are files on the server disk',
  '/api/tour/start': 'it starts a browser on the local machine',
};

export function unavailableMessage(reason) {
  return `${UNAVAILABLE_MESSAGE} (${reason}).`;
}

// The GitHub Pages build has no server: that is the only thing that decides the mode, and it can be forced either way
// while testing the same files locally.
export function isStaticMode(loc = globalThis.location) {
  if (!loc) return false;
  const forced = new URLSearchParams(loc.search ?? '').get('backend');
  if (forced === '1') return false;
  if (forced === 'static') return true;
  return /\.github\.io$/i.test(String(loc.hostname ?? ''));
}

export function classify(path) {
  const base = String(path).split('?')[0];
  if (DIRECT[base]) return { kind: 'direct' };
  return { kind: 'unavailable', reason: NEEDS[base] ?? 'the local backend' };
}

// The static build writes version.json next to the page: there is no /api/config to ask.
export async function staticVersion(fetchImpl = (...args) => fetch(...args)) {
  try {
    const response = await fetchImpl('version.json');
    return response.ok ? String((await response.json()).version ?? '') : '';
  } catch {
    return '';
  }
}

export function readSettings() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(SETTINGS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export function saveSettings(values) {
  globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(values));
}

const toBase64 = (text) => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
};

// A minimal Indexserver REST client: the same POSTs the server makes, issued by the browser instead.
export function createIx(settings, fetchImpl = (...args) => fetch(...args)) {
  const base = String(settings.ixUrl ?? '').trim().replace(/\/+$/, '').replace(/\/(ix|rest)$/, '');
  if (!base || !settings.user || !settings.password) throw new Error(SETTINGS_HINT);
  const authorization = `Basic ${toBase64(`${settings.user}:${settings.password}`)}`;

  async function call(operation, body) {
    const url = `${base}/rest/IXServicePortIF/${operation}`;
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // reported below
    }
    if (!response.ok || !json || json.exception) {
      // Session tickets must never reach the page: they are redacted like the server does.
      const detail = String(json?.exception?.message ?? json?.exception ?? text).replace(/(ticket\s*[:=]\s*)[^\]\s&"',;<]+/gi, '$1***').slice(0, 300);
      throw new Error(`ELO ${operation} failed (HTTP ${response.status}): ${detail}`);
    }
    return json.result;
  }

  // The stream URL comes from the server: a path such as "//other-host/x" must not move the credentials.
  async function download(issuedUrl) {
    const issued = String(issuedUrl);
    const path = /^(https?:)?\//.test(issued) ? issued : `/rest/${issued}`;
    const target = new URL(path, `${base}/`);
    if (target.origin !== new URL(base).origin) throw new Error('Refusing to send credentials to another host');
    const response = await fetchImpl(target.href, { headers: { authorization } });
    if (!response.ok) throw new Error(`The character stream could not be read (HTTP ${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  }

  return { base, call, download };
}

async function ocrPositions(ix, { name, base64, language = 'German', timeoutSeconds = 120 }) {
  const suffix = String(name ?? '').split('.').pop().toLowerCase();
  if (!IMAGE_TYPES.includes(suffix)) throw new Error(`Unsupported file type: .${suffix}`);
  if (!base64) throw new Error('The file is empty');
  const result = await ix.call('processOcr', {
    ocrInfo: { recognizeFile: { imageData: { data: base64, contentType: `.${suffix}` }, pageNo: 0, outputFormat: OUTPUT_CHAR_XML, recognizeLangs: [language], originalFileName: String(name), timeoutSeconds } },
  });
  const recognized = result.recognizeFile;
  const url = recognized?.textData?.stream?.url;
  if (!url) throw new Error('The OCR returned no character stream');
  const { pages } = parseCharPositions(await ix.download(url));
  const chars = pages.flatMap((p) => p.chars).filter((ch) => !isEmptyBox(ch));
  const words = pages.flatMap((p) => wordsFromChars(p.chars).map((w) => ({ ...w, page: p.no })));
  return {
    width: recognized.width, height: recognized.height, skewAngle: recognized.skewAngle ?? 0,
    characters: chars.length, chars: chars.map((ch) => ({ c: ch.c, org: ch.org, l: ch.left, t: ch.top, r: ch.right, b: ch.bottom })),
    words, text: words.map((w) => w.text).join(' '),
  };
}

async function readObject(ix, id) {
  if (!id) throw new Error('Choose an object id');
  const result = await ix.call('checkoutSord', { objId: String(id), editInfoZ: { bset: '0', sordZ: SORD_ALL }, lockZ: { bset: '0' } });
  const sord = result.sord;
  const fields = Object.fromEntries((sord.objKeys ?? []).filter((k) => k.data?.length).map((k) => [k.name, k.data.join(' | ')]));
  return { id: sord.id, guid: sord.guid, name: sord.name, mask: sord.maskName, type: sord.type, parentId: sord.parentId, fields };
}

// What the browser does itself, keyed by the path the frontend already calls.
const DIRECT = {
  '/api/ocr/positions': (path, body, ix) => ocrPositions(ix, body ?? {}),
  '/api/ocr/languages': (path, body, ix) => ix.call('processOcr', { ocrInfo: { queryLanguages: {} } }),
  '/api/elo/object': (path, body, ix) => readObject(ix, new URLSearchParams(path.split('?')[1] ?? '').get('id')),
};

async function localCall(fetchImpl, path, body) {
  const response = await fetchImpl(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
}

// The single request helper of the pages: the same signature as before, with the backend or without it.
export function createApi({ static: isStatic = isStaticMode(), fetchImpl = (...args) => fetch(...args), settings = readSettings } = {}) {
  return async function api(path, body) {
    if (!isStatic) return localCall(fetchImpl, path, body);
    const base = String(path).split('?')[0];
    const direct = DIRECT[base];
    if (!direct) throw new Error(unavailableMessage(NEEDS[base] ?? 'the local backend'));
    const values = typeof settings === 'function' ? settings() : settings;
    return direct(path, body, createIx(values, fetchImpl));
  };
}

// The card that stands in for the connection wizard in the static build.
export function directConnectionCard(h, { onSaved } = {}) {
  const stored = readSettings();
  const ixUrl = h('input', { type: 'url', placeholder: 'http://elo:9090/repository/ix', value: stored.ixUrl ?? '' });
  const user = h('input', { value: stored.user ?? '', autocomplete: 'username' });
  const password = h('input', { type: 'password', value: stored.password ?? '', autocomplete: 'current-password' });
  const out = h('p', { class: 'hint' }, 'The password is kept in this browser only (localStorage) and sent to the Indexserver with every request, never to this page.');
  const save = () => {
    saveSettings({ ixUrl: ixUrl.value.trim(), user: user.value, password: password.value });
    out.replaceChildren('Saved. ', 'Only the options listed below work in this build.');
    onSaved?.();
  };
  const test = async () => {
    saveSettings({ ixUrl: ixUrl.value.trim(), user: user.value, password: password.value });
    out.replaceChildren('Testing the Indexserver...');
    try {
      const languages = await createIx(readSettings()).call('processOcr', { ocrInfo: { queryLanguages: {} } });
      const count = Array.isArray(languages?.languages) ? ` (${languages.languages.length} OCR languages)` : '';
      out.replaceChildren(`The Indexserver answered${count}. OCR with positions is ready.`);
    } catch (error) {
      out.replaceChildren(`The Indexserver did not answer: ${error.message}`);
    }
  };
  return h('section', { class: 'card' },
    h('h2', {}, 'Direct connection (static build)'),
    h('p', { class: 'hint' }, 'This page has no backend behind it. It talks straight to the ELO Indexserver, so the browser must be able to reach it and the Indexserver must allow this origin (CORS).'),
    h('div', { class: 'row' }, h('label', {}, 'Indexserver URL', ixUrl), h('label', {}, 'User', user), h('label', {}, 'Password', password),
      h('button', { class: 'primary', onclick: save }, 'Save'), h('button', { onclick: test }, 'Test')),
    out);
}

// What this build can and cannot do, in one place, for the pages that need to say it up front.
export function availabilitySummary() {
  return Object.entries(NEEDS).map(([path, reason]) => ({ path, reason }));
}

export { DISK };
