// Static mode: the GitHub Pages build runs with no Node backend behind it.
// Anything a browser can do on its own keeps working through direct calls to the ELO Indexserver REST API; every
// other option refuses with a message that names what it would need, instead of failing later in a broken panel.
import { isEmptyBox, parseCharPositions, wordsFromChars } from './ocr-parse.mjs';

// The repository scan is read-only Indexserver work with no Node APIs, so the browser runs the same module the server
// uses. Its path is resolved from this file: on the server it lives in ../lib, and the static build publishes it under
// lib/ next to the page (GitHub Pages serves the site from /docxtractor-lab/, where ".." would leave the site). It is
// loaded when the Workflows tab is used, so the rest of the page never waits for it.
const moduleCache = new Map();
const loadLib = (name) => {
  if (!moduleCache.has(name)) {
    moduleCache.set(name, import(new URL(typeof document === 'undefined' ? `../lib/${name}` : `lib/${name}`, import.meta.url).href));
  }
  return moduleCache.get(name);
};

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
  '/api/elo/restart': 'it restarts a local process',
  '/api/send': 'the ELO importer runs in the local backend',
  '/api/watch': 'it watches a folder on the local machine',
  '/api/stack': 'the stack status is read through the local Indexserver client',
  '/api/file': 'the file is read from the server disk',
  '/api/capture': 'the captures are files on the server disk',
  '/api/captures': 'the captures are files on the server disk',
  '/api/samples': 'the XML and ZUGFeRD variants are built by the local backend (the PDFs ship with this build)',
  '/api/generate': 'the generated files are written to the server disk',
  '/api/open-folder': 'it opens a folder on the server disk',
  '/api/logs': 'the logs are files on the server disk',
  '/api/logs/related': 'the logs are files on the server disk',
  '/api/license': 'the licence files are on the server disk',
  '/api/license/inspect': 'the licence files are on the server disk',
  '/api/license/install': 'it writes the licence to the server disk',
  '/api/restart': 'it restarts a local process',
  '/api/db': 'a browser cannot open a Transact-SQL connection: it needs the local backend',
  '/api/learn/options': 'the learning tables live in the SQL Server',
  '/api/learn/backups': 'the learning backups are files on the server disk, next to the SQL tables',
  '/api/learn/invoice': 'the learning invoice is built by the local backend',
  '/api/learn/list': 'the learning tables live in the SQL Server',
  '/api/learn/state': 'the learning tables live in the SQL Server',
  '/api/learn/teach': 'it writes the learning tables in the SQL Server',
  '/api/learn/forget': 'it deletes learning tables in the SQL Server',
  '/api/learn/restore': 'it restores learning tables in the SQL Server',
  '/api/ocr/samples': 'the painted reference invoices are built by the local backend (the PDFs ship with this build)',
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
    return response.ok ? await response.json() : {};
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The Indexserver answered, but the operation did not: a different problem from a host that cannot be reached.
export class IxError extends Error {
  constructor(operation, status, detail) {
    super(`ELO ${operation} failed (HTTP ${status}): ${detail}`);
    this.name = 'IxError';
    this.operation = operation;
    this.status = status;
    this.detail = detail;
  }
}

// Every endpoint this page calls. Only the Indexserver URL is typed by the user: the document manager and the streams
// are URLs the Indexserver hands out for each job, and the Textreader has no usable HTTP API of its own (see README FAQ),
// so it is reached through the Indexserver too.
export const ENDPOINTS = [
  {
    id: 'ix',
    label: 'ELO Indexserver (REST)',
    setting: 'ixUrl',
    used: 'Every operation: processOcr, checkoutDoc, checkoutSord, createDoc, checkinDocBegin, checkinDocEnd, createSord, checkinSord, checkinMap, findFirstSords',
  },
  {
    id: 'textreader',
    label: 'Textreader (through the Indexserver)',
    used: 'processOcr: OCR with positions, OCR languages, and the full text and preview the Indexserver waits for',
  },
  {
    id: 'upload',
    label: 'ELO document manager (upload)',
    used: 'The URL checkinDocBegin returns; the file bytes are posted there',
  },
  {
    id: 'stream',
    label: 'ELO streams (text, preview, positions)',
    used: 'The URLs checkoutDoc and processOcr return, on the Indexserver host',
  },
];

const DERIVED = { state: 'derived', detail: 'derived from the Indexserver URL' };

// Reads the state of every endpoint with one cheap, read-only call: the OCR language list proves both the Indexserver
// (it answered) and the Textreader (it produced the list).
export async function probeEndpoints(settings, fetchImpl = (...args) => fetch(...args)) {
  const at = new Date().toISOString();
  let ix;
  try {
    ix = createIx(settings, fetchImpl);
  } catch (error) {
    const verdict = { state: 'unconfigured', detail: error.message };
    return { at, ix: verdict, textreader: verdict, upload: DERIVED, stream: DERIVED };
  }
  const started = Date.now();
  try {
    const languages = await ix.call('processOcr', { ocrInfo: { queryLanguages: {} } });
    const ms = Date.now() - started;
    const count = Array.isArray(languages?.languages) ? languages.languages.length : null;
    return {
      at,
      ix: { state: 'ok', ms },
      textreader: { state: 'ok', ms, detail: count === null ? 'processOcr answered' : `${count} OCR languages` },
      upload: DERIVED,
      stream: DERIVED,
    };
  } catch (error) {
    const ms = Date.now() - started;
    if (error instanceof IxError) {
      // The host, the credentials and the REST path are fine; the OCR operation is what failed.
      return { at, ix: { state: 'ok', ms }, textreader: { state: 'failed', detail: error.detail || error.message }, upload: DERIVED, stream: DERIVED };
    }
    return { at, ix: { state: 'unreachable', detail: error.message }, textreader: { state: 'unknown', detail: 'the Indexserver did not answer' }, upload: DERIVED, stream: DERIVED };
  }
}

// One short line per endpoint state, shared by the header and the panel.
export function statusText(verdict) {
  if (!verdict) return 'not checked yet';
  switch (verdict.state) {
    case 'ok': return verdict.detail ? `answers (${verdict.detail})` : `answers${verdict.ms !== undefined ? ` in ${verdict.ms} ms` : ''}`;
    case 'failed': return `the Indexserver answers, this one failed: ${verdict.detail}`;
    case 'unreachable': return `no answer: ${verdict.detail}`;
    case 'unconfigured': return 'not configured';
    case 'derived': return 'derived from the Indexserver URL';
    default: return 'unknown';
  }
}

export function statusKind(verdict) {
  if (!verdict) return 'hint';
  if (verdict.state === 'ok') return 'ok';
  if (verdict.state === 'failed') return 'warn';
  if (verdict.state === 'unreachable') return 'bad';
  return 'hint';
}

// The issued URL comes from the server: a path such as "//other-host/x" must not move the credentials.
function onConfiguredHost(issuedUrl, base) {
  const issued = String(issuedUrl);
  const path = /^(https?:)?\//.test(issued) ? issued : `/rest/${issued}`;
  const target = new URL(path, `${base}/`);
  if (target.origin !== new URL(base).origin) throw new Error('Refusing to send credentials to another host');
  return target;
}

// A minimal Indexserver REST client: the same POSTs the server makes, issued by the browser instead.
export function createIx(settings, fetchImpl = (...args) => fetch(...args)) {
  const base = String(settings.ixUrl ?? '').trim().replace(/\/+$/, '').replace(/\/(ix|rest)$/, '');
  if (!base || !settings.user || !settings.password) throw new Error(SETTINGS_HINT);
  const authorization = `Basic ${toBase64(`${settings.user}:${settings.password}`)}`;
  const trace = [];

  async function call(operation, body) {
    const url = `${base}/rest/IXServicePortIF/${operation}`;
    const started = Date.now();
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    trace.push({ operation, url, status: response.status, ms: Date.now() - started });
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // reported below
    }
    if (!response.ok || !json || json.exception) {
      // Session tickets must never reach the page: they are redacted like the server does.
      const detail = String(json?.exception?.message ?? json?.exception ?? text).replace(/(ticket\s*[:=]\s*)[^\]\s&"',;<]+/gi, '$1***').slice(0, 300);
      throw new IxError(operation, response.status, detail);
    }
    return json.result;
  }

  async function download(issuedUrl) {
    const target = onConfiguredHost(issuedUrl, base);
    const response = await fetchImpl(target.href, { headers: { authorization } });
    trace.push({ operation: 'download (ELO stream)', url: target.href, status: response.status });
    if (!response.ok) throw new Error(`The stream could not be read (HTTP ${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  }

  // The document manager stores the request body as the document: raw bytes, no multipart.
  async function postStream(issuedUrl, base64) {
    const target = onConfiguredHost(issuedUrl, base);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const response = await fetchImpl(target.href, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: bytes,
    });
    const text = await response.text();
    trace.push({ operation: 'upload (ELO document manager)', url: `${target.origin}${target.pathname}`, status: response.status });
    return { ok: response.ok, status: response.status, text };
  }

  return { base, parentId: String(settings.parentId ?? '1'), call, download, postStream, trace };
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

const UNLOCK_NONE = { bset: '0' };
const SHOWN_AS_IS = ['pdf', 'txt'];
const TEXTREADER_TYPES = ['pdf', 'tif', 'tiff', 'jpg', 'jpeg', 'png', 'docx', 'xlsx', 'txt', 'xml', 'html'];

async function createFolder(ix, parentId, maskId, name) {
  const edit = await ix.call('createSord', { parentId: String(parentId), maskId, editInfoZ: { bset: '0', sordZ: SORD_ALL } });
  edit.sord.name = name;
  // Some ELO versions give a new entry of a form a document type (254 and above), which cannot hold children.
  if (edit.sord.type >= 254) edit.sord.type = 1;
  return ix.call('checkinSord', { sord: edit.sord, sordZ: SORD_ALL, unlockZ: UNLOCK_NONE });
}

async function ensureFolder(ix, parentId, name) {
  const found = await ix.call('findFirstSords', { findInfo: { findChildren: { parentId: String(parentId) } }, max: 500, sordZ: SORD_ALL });
  const existing = (found.sords ?? []).find((s) => s.name === name && !(s.type >= 254));
  return existing ? existing.id : createFolder(ix, parentId, '1', name);
}

async function uploadDocument(ix, parentId, maskId, name, base64, ext) {
  const edit = await ix.call('createDoc', { parentId: String(parentId), maskId, docTemplate: '', editInfoZ: { bset: '0', sordZ: SORD_ALL } });
  edit.sord.name = name;
  const begun = await ix.call('checkinDocBegin', { document: { objId: '', docs: [{ ext, pathId: edit.sord.path }] } });
  const version = begun.docs[0];
  const upload = await ix.postStream(version.url, base64);
  if (!upload.ok) throw new Error(`Upload failed (HTTP ${upload.status})`);
  version.uploadResult = upload.text;
  const done = await ix.call('checkinDocEnd', { sord: edit.sord, sordZ: SORD_ALL, document: begun, unlockZ: UNLOCK_NONE });
  return done.objId;
}

async function setIndexFields(ix, objId, values) {
  const edit = await ix.call('checkoutSord', { objId: String(objId), editInfoZ: { bset: '0', sordZ: SORD_ALL }, lockZ: UNLOCK_NONE });
  for (const [name, value] of Object.entries(values)) {
    const key = edit.sord.objKeys.find((k) => k.name === name);
    if (!key) throw new Error(`The metadata form has no field ${name}`);
    key.data = [value];
  }
  await ix.call('checkinSord', { sord: edit.sord, sordZ: SORD_ALL, unlockZ: UNLOCK_NONE });
}

// The Textreader also makes the preview ELO shows in its clients (a PDF). A PDF and a plain text file get none.
async function waitForPreview(ix, documentId, suffix, { previewTimeoutMs, intervalMs }, firstDoc) {
  if (SHOWN_AS_IS.includes(suffix)) return { preview: null, previewState: 'source' };
  const started = Date.now();
  let doc = firstDoc;
  for (;;) {
    const preview = doc?.preview;
    if (preview?.fileData?.data || preview?.url) {
      const bytes = preview.fileData?.data
        ? Uint8Array.from(atob(preview.fileData.data), (c) => c.charCodeAt(0))
        : await ix.download(preview.url);
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return { preview: { base64: btoa(binary), ext: preview.ext ?? 'pdf', contentType: preview.contentType ?? 'application/pdf', size: bytes.length }, previewState: 'ready' };
    }
    if (Date.now() - started >= previewTimeoutMs) return { preview: null, previewState: 'not-ready' };
    await sleep(intervalMs);
    doc = (await ix.call('checkoutDoc', { objID: documentId, objId: documentId, docID: '', editInfoZ: { bset: '-1', sordZ: SORD_ALL }, lockZ: { bset: '0' } })).document?.docs?.[0];
  }
}

// Archive the file in ELO, wait for the full text the Textreader produces and download it: the same steps the server
// takes, with the browser making the calls.
async function textreaderExtract(ix, { name, base64, timeoutMs = 240_000, intervalMs = 4000, previewTimeoutMs = 90_000 }) {
  const suffix = String(name ?? '').split('.').pop().toLowerCase();
  if (!TEXTREADER_TYPES.includes(suffix)) throw new Error(`Unsupported file type: .${suffix}`);
  if (!base64) throw new Error('The file is empty');
  const title = `OCR ${new Date().toISOString().slice(0, 19).replace(/:/g, '-')} ${String(name).replace(/\.[^.]+$/, '')}`.slice(0, 120);
  const labId = await ensureFolder(ix, ix.parentId, 'DocXtractor Lab');
  const folderId = await ensureFolder(ix, labId, 'Textreader');
  const documentId = String(await uploadDocument(ix, folderId, '0', title, base64, suffix));
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const info = await ix.call('checkoutDoc', { objID: documentId, objId: documentId, docID: '', editInfoZ: { bset: '-1', sordZ: SORD_ALL }, lockZ: { bset: '0' } });
    const fulltext = info.document?.docs?.[0]?.fulltextContent;
    if (fulltext?.url && Number(fulltext.size) > 0) {
      const text = new TextDecoder('utf-8').decode(await ix.download(fulltext.url)).replace(/^\uFEFF/, '');
      const preview = await waitForPreview(ix, documentId, suffix, { previewTimeoutMs, intervalMs }, info.document.docs[0]);
      return { documentId, title, text, waitedMs: Date.now() - started, ...preview };
    }
    await sleep(intervalMs);
  }
  throw new Error(`The Textreader produced no full text for object ${documentId} within ${Math.round(timeoutMs / 1000)} s. If this repeats for every file, the Indexserver sender may be stuck: use "Restart" in the local run.`);
}

// IX Importer channel: a container with the invoice form, the file inside it, then DX_STATUS = Start.
async function sendViaIxImporter(ix, { name, base64, containerMask = 'Beleg', documentMask = '0', startValue = 'Start', docType = 'INCOMING' }) {
  const suffix = String(name ?? '').split('.').pop().toLowerCase();
  if (!['pdf', 'tif', 'tiff'].includes(suffix)) throw new Error('The IX importer accepts PDF and TIFF');
  if (!base64) throw new Error('The file is empty');
  const title = `LAB ${new Date().toISOString().slice(0, 19).replace(/:/g, '-')} ${String(name).replace(/\.[^.]+$/, '')}`.slice(0, 120);
  const labId = await ensureFolder(ix, ix.parentId, 'DocXtractor Lab');
  const containerId = await createFolder(ix, labId, containerMask, title);
  const documentId = await uploadDocument(ix, containerId, documentMask, title, base64, suffix);
  // ELO for DATEV: DATEV.spl asserts this map value (INCOMING or OUTGOING) during import.
  if (docType) {
    await ix.call('checkinMap', { domainName: 'objekte', id: String(containerId), mapId: Number(containerId), data: [{ key: 'ACCOUNTING_DATEV_DOCTYPE', value: docType }], unlockZ: UNLOCK_NONE });
  }
  // Set last, so the importer never sees an empty container.
  await setIndexFields(ix, containerId, { DX_STATUS: startValue });
  return { containerId, documentId, title };
}

async function findByMask(ix, maskName, max = 30) {
  const result = await ix.call('findFirstSords', { findInfo: { findByIndex: { maskId: maskName } }, max, sordZ: SORD_ALL });
  return (result.sords ?? []).map((s) => ({
    id: s.id, name: s.name, mask: s.maskName, parentId: s.parentId,
    status: (s.objKeys ?? []).find((k) => k.name === 'DX_STATUS')?.data?.[0] ?? '',
    docClass: (s.objKeys ?? []).find((k) => k.name === 'DX_DOC_CLASS')?.data?.[0] ?? '',
  }));
}

// The guide and the workflow diagrams are markdown files in the repository, shipped with the static build.
async function readDoc(path, fetchImpl = (...args) => fetch(...args)) {
  const query = new URLSearchParams(path.split('?')[1] ?? '');
  const lang = ['en', 'es', 'de'].includes(query.get('lang')) ? query.get('lang') : 'en';
  const name = query.get('doc') === 'workflows' ? 'workflows' : 'docxtractor';
  const response = await fetchImpl(`docs/${name}.${lang}.md`);
  if (!response.ok) throw new Error(`The ${name} document (${lang}) is not in this build (HTTP ${response.status})`);
  return { lang, markdown: await response.text() };
}

// What the browser does itself, keyed by the path the frontend already calls.
// The Indexserver client is built only when a handler needs it: reading the shipped documents needs no credentials.
const DIRECT = {
  '/api/doc': (path, body, getIx, fetchImpl) => readDoc(path, fetchImpl),
  '/api/elo/integration': async (path, body, getIx) => (await loadLib('discovery.mjs')).discoverIntegration(getIx()),
  // Building a Standard XML Import stack (its id, file names and import.xml) is pure computation in lib/stack.mjs.
  '/api/preview': async (path, body) => {
    const { planStacks } = await loadLib('stack.mjs');
    return { stacks: planStacks(body?.files, body ?? {}).map((s) => ({ stackId: s.stackId, importXml: s.importXml, files: s.files.map(({ base64, ...file }) => file) })) };
  },
  '/api/ocr/positions': (path, body, getIx) => ocrPositions(getIx(), body ?? {}),
  '/api/ocr/languages': (path, body, getIx) => getIx().call('processOcr', { ocrInfo: { queryLanguages: {} } }),
  '/api/ocr': async (path, body, getIx) => { const ix = getIx(); return { ...(await textreaderExtract(ix, body ?? {})), trace: ix.trace }; },
  '/api/elo/object': (path, body, getIx) => readObject(getIx(), new URLSearchParams(path.split('?')[1] ?? '').get('id')),
  '/api/elo/queue': async (path, body, getIx) => ({ objects: await findByMask(getIx(), new URLSearchParams(path.split('?')[1] ?? '').get('mask') || 'Beleg', 30) }),
  '/api/elo/send': async (path, body, getIx) => { const ix = getIx(); return { ...(await sendViaIxImporter(ix, body ?? {})), trace: ix.trace }; },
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
    return direct(path, body, () => createIx(values, fetchImpl), fetchImpl);
  };
}

// The card that stands in for the connection wizard in the static build: the URL, the credentials and the state of
// every endpoint this page calls.
export function directConnectionCard(h, { onSaved } = {}) {
  const stored = readSettings();
  const ixUrl = h('input', { type: 'url', placeholder: 'http://elo:9090/repository/ix', value: stored.ixUrl ?? '' });
  const user = h('input', { value: stored.user ?? '', autocomplete: 'username' });
  const password = h('input', { type: 'password', value: stored.password ?? '', autocomplete: 'current-password' });
  const dbClient = h('input', { type: 'url', placeholder: 'https://cloudbeaver.example:8978', value: stored.databaseClientUrl ?? '' });
  const out = h('p', { class: 'hint' }, 'The password is kept in this browser only (localStorage) and sent to the Indexserver with every request, never to this page.');
  const verdicts = new Map();
  const rows = h('tbody');
  const paint = () => rows.replaceChildren(...ENDPOINTS.map((endpoint) => {
    const verdict = verdicts.get(endpoint.id);
    const url = endpoint.setting ? (ixUrl.value.trim() || 'not set') : 'returned by the Indexserver';
    return h('tr', {},
      h('td', {}, endpoint.label),
      h('td', {}, h('code', {}, url)),
      h('td', { class: 'hint' }, endpoint.used),
      h('td', { class: statusKind(verdict) }, `● ${statusText(verdict)}`));
  }));
  const current = () => ({ ixUrl: ixUrl.value.trim(), user: user.value, password: password.value, parentId: stored.parentId, databaseClientUrl: dbClient.value.trim() });
  const save = () => {
    saveSettings(current());
    out.replaceChildren('Saved. This build calls only the endpoints listed below.');
    paint();
    onSaved?.();
  };
  const check = async () => {
    saveSettings(current());
    out.replaceChildren('Checking every endpoint...');
    const verdict = await probeEndpoints(readSettings());
    for (const endpoint of ENDPOINTS) verdicts.set(endpoint.id, verdict[endpoint.id]);
    paint();
    const both = verdict.ix.state === 'ok' && verdict.textreader.state === 'ok';
    out.replaceChildren(both ? 'The Indexserver and the Textreader answer.' : 'Check finished: the table says what each endpoint answered, with the reason.');
    onSaved?.();
  };
  paint();
  return h('section', { class: 'card' },
    h('h2', {}, 'Direct connection (static build)'),
    h('p', { class: 'hint' }, 'This page has no backend behind it. It talks straight to the ELO Indexserver, so the browser must reach it and the Indexserver must allow this origin (CORS).'),
    h('div', { class: 'row' }, h('label', {}, 'Indexserver URL', ixUrl), h('label', {}, 'User', user), h('label', {}, 'Password', password),
      h('button', { class: 'primary', onclick: save }, 'Save'), h('button', { onclick: check }, 'Check endpoints')),
    out,
    h('div', { class: 'row' }, h('label', {}, 'Database client URL (optional)', dbClient),
      h('span', { class: 'hint' }, 'A browser cannot open a SQL connection, so the Database tab opens your web client (CloudBeaver, Adminer, ...) from here.')),

    h('h3', {}, 'Endpoints this page calls'),
    h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Endpoint'), h('th', {}, 'URL'), h('th', {}, 'Used for'), h('th', {}, 'Status'))),
      rows)),
    h('p', { class: 'hint' }, 'The Textreader has no usable HTTP API of its own (tested: every path answers 404), so the Indexserver drives it. That is why the Indexserver URL is the only one typed here and the other three are derived from it.'));
}

// What this build can and cannot do, in one place, for the pages that need to say it up front.
export function availabilitySummary() {
  return Object.entries(NEEDS).map(([path, reason]) => ({ path, reason }));
}

export { DISK };
