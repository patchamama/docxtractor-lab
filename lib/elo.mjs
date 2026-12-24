// Minimal ELO Indexserver REST client for the IX-importer channel and the Textreader.
export const SORD_ALL = { bset: '72057594037927935' };

// Keeps traces readable and free of file contents and session tickets.
export function shorten(value) {
  return JSON.parse(JSON.stringify(value ?? {}, (key, v) => {
    if (typeof v !== 'string') return v;
    if (/ticket|password/i.test(key)) return '***';
    if (/url$/i.test(key)) return v.replace(/(ticket=)[^&]+/gi, '$1***');
    return v.length > 200 ? `<${v.length} characters>` : v;
  }));
}

// Server-issued URLs keep path and query only. Assigning them as properties means a path
// such as "//other-host/x" cannot move the credentials to another host.
export function onConfiguredHost(issuedUrl, base) {
  const issued = new URL(issuedUrl);
  const target = new URL(base);
  target.pathname = issued.pathname;
  target.search = issued.search;
  if (target.origin !== new URL(base).origin) throw new Error('Refusing to send credentials to another host');
  return target;
}

export function toCurl(url, body) {
  const data = JSON.stringify(shorten(body)).replaceAll("'", "'\\''");
  return `curl -u "$ELO_USER:$ELO_PASSWORD" -H "Content-Type: application/json" -X POST "${url}" -d '${data}'`;
}

export function createElo({ eloUrl, eloUser, eloPassword, eloParentId }, fetchImpl = fetch) {
  const base = String(eloUrl ?? '').replace(/\/+$/, '').replace(/\/(ix|rest)$/, '');
  const authorization = `Basic ${Buffer.from(`${eloUser}:${eloPassword}`).toString('base64')}`;

  async function call(operation, body, trace = []) {
    if (!eloUser || !eloPassword || !base) throw new Error('ELO_IX_URL, ELO_USER and ELO_PASSWORD are not set in .env');
    const url = `${base}/rest/IXServicePortIF/${operation}`;
    const started = Date.now();
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
      redirect: 'error',
    });
    const text = await response.text();
    const step = { operation, url, status: response.status, ms: Date.now() - started, request: shorten(body), curl: toCurl(url, body) };
    trace.push(step);
    let json = null;
    try { json = JSON.parse(text); } catch { /* reported below */ }
    if (!response.ok || !json || json.exception) {
      // Session tickets must never reach the browser through error messages.
      const detail = String(json?.exception?.message ?? json?.exception ?? text).replace(/(ticket\s*[:=]\s*)[^\]\s&"',;<]+/gi, '$1***').slice(0, 300);
      throw new Error(`ELO ${operation} failed (HTTP ${response.status}): ${detail}`);
    }
    step.response = shorten(json.result);
    return json.result;
  }

  async function download(issuedUrl) {
    const target = onConfiguredHost(issuedUrl, base);
    const response = await fetchImpl(target, { headers: { authorization }, signal: AbortSignal.timeout(60_000), redirect: 'error' });
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status})`);
    return Buffer.from(await response.arrayBuffer());
  }

  return { call, download, base, parentId: eloParentId || '1' };
}

// ELO Textreader: archive the file, wait for the full text the Textreader produces, download it.
// The Textreader also makes the preview ELO shows in its clients (a PDF). It is a separate job that can finish
// after the full text. A PDF and a plain text file get none (observed on the test VM): ELO shows them itself.
const SHOWN_AS_IS = ['pdf', 'txt'];
async function waitForPreview(elo, documentId, suffix, { previewTimeoutMs, intervalMs }, firstDoc) {
  if (SHOWN_AS_IS.includes(suffix)) return { preview: null, previewState: 'source' };
  const started = Date.now();
  let doc = firstDoc;
  for (;;) {
    const preview = doc?.preview;
    if (preview?.fileData?.data || preview?.url) {
      const bytes = preview.fileData?.data ? Buffer.from(preview.fileData.data, 'base64') : await elo.download(preview.url);
      return { preview: { base64: bytes.toString('base64'), ext: preview.ext ?? 'pdf', contentType: preview.contentType ?? 'application/pdf', size: bytes.length }, previewState: 'ready' };
    }
    if (Date.now() - started >= previewTimeoutMs) return { preview: null, previewState: 'not-ready' };
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    doc = (await elo.call('checkoutDoc', { objID: documentId, objId: documentId, docID: '', editInfoZ: { bset: '-1', sordZ: SORD_ALL }, lockZ: { bset: '0' } })).document?.docs?.[0];
  }
}

export async function textreaderExtract(elo, { name, base64, timeoutMs = 240_000, intervalMs = 4000, previewTimeoutMs = 90_000 }, trace = [], fetchImpl = fetch) {
  const suffix = String(name).split('.').pop().toLowerCase();
  if (!['pdf', 'tif', 'tiff', 'jpg', 'jpeg', 'png', 'docx', 'xlsx', 'txt', 'xml', 'html'].includes(suffix)) throw new Error(`Unsupported file type: .${suffix}`);
  const title = `OCR ${new Date().toISOString().slice(0, 19).replace(/:/g, '-')} ${String(name).replace(/\.[^.]+$/, '')}`.slice(0, 120);
  const labId = await ensureFolder(elo, elo.parentId, 'DocXtractor Lab', trace);
  const folderId = await ensureFolder(elo, labId, 'Textreader', trace);
  const documentId = String(await uploadDocument(elo, folderId, '0', title, Buffer.from(base64, 'base64'), suffix, trace, fetchImpl));
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const info = await elo.call('checkoutDoc', { objID: documentId, objId: documentId, docID: '', editInfoZ: { bset: '-1', sordZ: SORD_ALL }, lockZ: { bset: '0' } });
    const fulltext = info.document?.docs?.[0]?.fulltextContent;
    if (fulltext?.url && Number(fulltext.size) > 0) {
      const text = await elo.download(fulltext.url);
      const preview = await waitForPreview(elo, documentId, suffix, { previewTimeoutMs, intervalMs }, info.document.docs[0]);
      return { documentId, title, text: text.toString('utf8').replace(/^﻿/, ''), waitedMs: Date.now() - started, ...preview };
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`The Textreader produced no full text for object ${documentId} within ${Math.round(timeoutMs / 1000)} s. If this repeats for every file, the sender of the Indexserver may be stuck: use "Restart" in this tab.`);
}

export async function ocrLanguages(elo, trace = []) {
  return elo.call('processOcr', { ocrInfo: { queryLanguages: {} } }, trace);
}

// Reads the metadata DocXtractor writes back to an archived object and its children.
export async function readObject(elo, objId, trace = []) {
  const result = await elo.call('checkoutSord', { objId: String(objId), editInfoZ: { bset: '0', sordZ: SORD_ALL }, lockZ: { bset: '0' } }, trace);
  const sord = result.sord;
  const fields = Object.fromEntries((sord.objKeys ?? []).filter((k) => k.data?.length).map((k) => [k.name, k.data.join(' | ')]));
  return { id: sord.id, guid: sord.guid, name: sord.name, mask: sord.maskName, type: sord.type, parentId: sord.parentId, fields };
}

const UNLOCK_NONE = { bset: '0' };

async function createFolder(elo, parentId, maskId, name, trace) {
  const edit = await elo.call('createSord', { parentId: String(parentId), maskId, editInfoZ: { bset: '0', sordZ: SORD_ALL } }, trace);
  edit.sord.name = name;
  // Some ELO versions give a new entry of a form a document type (254 and above), which cannot hold children.
  if (edit.sord.type >= 254) edit.sord.type = 1;
  return elo.call('checkinSord', { sord: edit.sord, sordZ: SORD_ALL, unlockZ: UNLOCK_NONE }, trace);
}

export async function ensureFolder(elo, parentId, name, trace = []) {
  const found = await elo.call('findFirstSords', { findInfo: { findChildren: { parentId: String(parentId) } }, max: 500, sordZ: SORD_ALL }, trace);
  const existing = (found.sords ?? []).find((s) => s.name === name && !(s.type >= 254));
  return existing ? existing.id : createFolder(elo, parentId, '1', name, trace);
}

async function uploadDocument(elo, parentId, maskId, name, buffer, ext, trace, fetchImpl = fetch) {
  const edit = await elo.call('createDoc', { parentId: String(parentId), maskId, docTemplate: '', editInfoZ: { bset: '0', sordZ: SORD_ALL } }, trace);
  edit.sord.name = name;
  const begun = await elo.call('checkinDocBegin', { document: { objId: '', docs: [{ ext, pathId: edit.sord.path }] } }, trace);
  const version = begun.docs[0];
  const target = onConfiguredHost(version.url, elo.base);
  // The document manager stores the request body as the document, so send raw bytes (no multipart).
  const upload = await fetchImpl(target, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: buffer,
    signal: AbortSignal.timeout(180_000),
    redirect: 'error',
  });
  const uploadResult = await upload.text();
  trace.push({ operation: 'upload (ELO document manager)', url: `${target.origin}${target.pathname}`, status: upload.status });
  if (!upload.ok) throw new Error(`Upload failed (HTTP ${upload.status})`);
  version.uploadResult = uploadResult;
  const done = await elo.call('checkinDocEnd', { sord: edit.sord, sordZ: SORD_ALL, document: begun, unlockZ: UNLOCK_NONE }, trace);
  return done.objId;
}

export async function setIndexFields(elo, objId, values, trace = []) {
  const edit = await elo.call('checkoutSord', { objId: String(objId), editInfoZ: { bset: '0', sordZ: SORD_ALL }, lockZ: UNLOCK_NONE }, trace);
  for (const [name, value] of Object.entries(values)) {
    const key = edit.sord.objKeys.find((k) => k.name === name);
    if (!key) throw new Error(`The metadata form has no field ${name}`);
    key.data = [value];
  }
  await elo.call('checkinSord', { sord: edit.sord, sordZ: SORD_ALL, unlockZ: UNLOCK_NONE }, trace);
}

// IX Importer channel: a container with the invoice form, the file inside it, then DX_STATUS = Start.
export async function sendViaIxImporter(elo, { name, base64, containerMask = 'Beleg', documentMask = '0', startValue = 'Start', docType = 'INCOMING' }, trace = []) {
  const suffix = String(name).split('.').pop().toLowerCase();
  if (!['pdf', 'tif', 'tiff'].includes(suffix)) throw new Error('The IX importer accepts PDF and TIFF');
  const title = `LAB ${new Date().toISOString().slice(0, 19).replace(/:/g, '-')} ${String(name).replace(/\.[^.]+$/, '')}`.slice(0, 120);
  const labId = await ensureFolder(elo, elo.parentId, 'DocXtractor Lab', trace);
  const containerId = await createFolder(elo, labId, containerMask, title, trace);
  const documentId = await uploadDocument(elo, containerId, documentMask, title, Buffer.from(base64, 'base64'), suffix, trace);
  // ELO for DATEV: DATEV.spl asserts this map value (INCOMING or OUTGOING) during import.
  if (docType) {
    await elo.call('checkinMap', { domainName: 'objekte', id: String(containerId), mapId: Number(containerId), data: [{ key: 'ACCOUNTING_DATEV_DOCTYPE', value: docType }], unlockZ: UNLOCK_NONE }, trace);
  }
  // Set last, so the importer never sees an empty container.
  await setIndexFields(elo, containerId, { DX_STATUS: startValue }, trace);
  return { containerId, documentId, title };
}

export async function findByMask(elo, maskName, max = 20, trace = []) {
  const result = await elo.call('findFirstSords', { findInfo: { findByIndex: { maskId: maskName } }, max, sordZ: SORD_ALL }, trace);
  return (result.sords ?? []).map((s) => ({
    id: s.id, name: s.name, mask: s.maskName, parentId: s.parentId,
    status: (s.objKeys ?? []).find((k) => k.name === 'DX_STATUS')?.data?.[0] ?? '',
    docClass: (s.objKeys ?? []).find((k) => k.name === 'DX_DOC_CLASS')?.data?.[0] ?? '',
  }));
}
