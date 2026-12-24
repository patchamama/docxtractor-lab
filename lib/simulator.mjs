// DocXtractor and Textreader simulator. It speaks the same two protocols:
//  1. the Exchange directory (trigger files, import.xml, result files), and
//  2. the subset of the ELO Indexserver REST API the lab uses (IX importer and full text).
import { createServer } from 'node:http';
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { extract, readInput } from './extract.mjs';

const ID = /^[A-Za-z0-9_]{1,60}$/;
const NAME = /^[A-Za-z0-9]{1,40}$/;
export const SIM_SUBSYSTEMS = ['Invoice', 'Invoice4Datev', 'Order'];

// ---------------------------------------------------------------- Exchange directory
export function createSimulatorBridge(root, { settings = () => ({ provider: 'rules' }), documentType = () => 'invoice', delayMs = 700, onStack } = {}) {
  const running = new Set();
  const errors = [];
  const exchangeOf = (subsystem) => {
    if (!NAME.test(subsystem)) throw new Error('Invalid subsystem');
    return join(root, subsystem, 'Exchange');
  };
  const prepare = () => Promise.all(SIM_SUBSYSTEMS.map((s) => mkdir(exchangeOf(s), { recursive: true })));
  const pause = () => new Promise((done) => setTimeout(done, delayMs));
  const entries = (dir) => readdir(dir, { withFileTypes: true }).catch(() => []);

  async function listFiles(dir, prefix = '') {
    const found = [];
    for (const entry of await entries(dir)) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) found.push(...await listFiles(path, `${prefix}${entry.name}\\`));
      else {
        const info = await stat(path);
        found.push({ name: `${prefix}${entry.name}`, bytes: info.size, time: info.mtime.toISOString().slice(0, 19) });
      }
    }
    return found;
  }

  // Resolves a LocationID inside the stack directory only: import.xml is untrusted input.
  function inside(dir, name) {
    const path = resolve(dir, name);
    if (!path.startsWith(resolve(dir) + sep)) throw new Error('LocationID points outside the stack directory');
    return path;
  }

  async function processStack(subsystem, stackId) {
    const exchange = exchangeOf(subsystem);
    const trigger = (state) => join(exchange, `${stackId}.${state}`);
    await rename(trigger('sf_import_start'), trigger('sf_import_reading'));
    let state = 'sf_import_reading';
    try {
      const dir = join(exchange, stackId);
      const importXml = await readFile(join(dir, 'import.xml'), 'utf8');
      const category = importXml.match(/Category="([^"]*)"/)?.[1] ?? subsystem;
      const names = [...importXml.matchAll(/<IMAGE\b[^>]*\bLocationID="([^"]+)"/g)].map((m) => m[1]);
      if (!names.length) throw new Error('import.xml lists no IMAGE');
      await pause();
      await rename(trigger(state), trigger('sf_import_finished'));
      state = 'sf_import_finished';
      const content = await readFile(inside(dir, names[0]));
      const result = await extract({ name: names[0], base64: content.toString('base64') }, settings(), { documentType: documentType(), taskId: stackId, subsystem, category });
      await writeFile(join(dir, `lab_analysis_${Date.now()}.json`), JSON.stringify(result.analysis));
      await onStack?.({ subsystem, stackId, category, state: 'sf_import_finished', message: 'Analysed', fields: result.analysis.data?.analyseresult?.fields });
    } catch (error) {
      report(`${subsystem}/${stackId}: ${error.message}`);
      await writeFile(join(exchange, stackId, 'simulator_error.txt'), error.message).catch(() => {});
      await rename(trigger(state), trigger('sf_import_reading_error')).catch(() => {});
      await onStack?.({ subsystem, stackId, state: 'sf_import_reading_error', message: error.message });
    }
  }

  // Picks up stacks written by any sender, like the importer's polling.
  async function processPending() {
    await prepare();
    const jobs = [];
    for (const subsystem of SIM_SUBSYSTEMS) {
      for (const entry of await entries(exchangeOf(subsystem))) {
        const stackId = entry.name.match(/^(.+)\.sf_import_start$/i)?.[1];
        if (!stackId || !ID.test(stackId) || running.has(`${subsystem}/${stackId}`)) continue;
        running.add(`${subsystem}/${stackId}`);
        jobs.push(processStack(subsystem, stackId).finally(() => running.delete(`${subsystem}/${stackId}`)));
      }
    }
    await Promise.all(jobs);
    return jobs.length;
  }

  async function stack({ subsystem, stackId }) {
    if (!ID.test(stackId)) throw new Error('Invalid stack');
    const exchange = exchangeOf(subsystem);
    const dir = join(exchange, stackId);
    const triggers = (await entries(exchange)).filter((e) => e.isFile() && e.name.startsWith(`${stackId}.sf_`))
      .map((e) => ({ name: e.name, state: e.name.slice(stackId.length + 1), time: '' }));
    const files = await listFiles(dir);
    const results = await Promise.all(files.filter((f) => /^lab_analysis_\d+\.json$/.test(f.name)).reverse()
      .map(async (f) => ({ name: f.name, path: join(dir, f.name), base64: (await readFile(join(dir, f.name))).toString('base64') })));
    return { stackId, subsystem, directory: dir, importXml: await readFile(join(dir, 'import.xml'), 'utf8').catch(() => ''), triggers, files, results };
  }

  const actions = {
    async status() {
      return {
        computer: 'SIMULATOR', time: new Date().toISOString().slice(0, 19), dxRoot: root,
        services: [{ name: 'smartFIX CoordinatorKernel', status: 'Running' }],
        components: [{ name: `SimulatorImporter (${settings().provider})`, pid: process.pid, since: '' }],
        subsystems: SIM_SUBSYSTEMS.map((name) => ({ name, blocks: ['StdXmlImport'], categories: [name], customScripts: [], exchange: exchangeOf(name) })),
      };
    },
    async submit(a) {
      if (!ID.test(a.stackId)) throw new Error('Invalid stack');
      await prepare();
      const exchange = exchangeOf(a.subsystem);
      const dir = join(exchange, a.stackId);
      await mkdir(dir);
      const now = () => new Date().toISOString().slice(0, 19);
      const steps = [{ step: 'stack-directory', path: dir, time: now() }];
      for (const file of a.files) {
        if (!/^\d{4}\.(pdf|tif|tiff|xml|jpg|png)$/.test(file.name)) throw new Error(`Invalid file name: ${file.name}`);
        const content = Buffer.from(file.base64, 'base64');
        await writeFile(join(dir, file.name), content);
        steps.push({ step: 'image-file', path: join(dir, file.name), bytes: content.length, originalName: file.originalName, time: now() });
      }
      await writeFile(join(dir, 'import.xml'), a.importXml);
      steps.push({ step: 'import-xml', path: join(dir, 'import.xml'), content: a.importXml, time: now() });
      const trigger = join(exchange, `${a.stackId}.sf_import_start`);
      await writeFile(trigger, '');
      steps.push({ step: 'trigger-file', path: trigger, bytes: 0, content: '', time: now() });
      setTimeout(() => processPending().catch(() => {}), delayMs);
      return { stackId: a.stackId, directory: dir, steps };
    },
    stack,
    async watch({ limit = 25 }) {
      await prepare();
      const stacks = [];
      for (const subsystem of SIM_SUBSYSTEMS) {
        for (const entry of await entries(exchangeOf(subsystem))) {
          if (!entry.isDirectory() || !ID.test(entry.name)) continue;
          const s = await stack({ subsystem, stackId: entry.name });
          const info = await stat(s.directory);
          stacks.push({ subsystem, stackId: entry.name, state: s.triggers[0]?.state ?? '', time: info.mtime.toISOString().slice(0, 19), files: s.files, importXml: s.importXml });
        }
      }
      return { time: new Date().toISOString(), stacks: stacks.sort((a, b) => b.time.localeCompare(a.time)).slice(0, limit) };
    },
    async file({ subsystem, stackId, name }) {
      if (!ID.test(stackId)) throw new Error('Invalid stack');
      const path = inside(join(exchangeOf(subsystem), stackId), name.replaceAll('\\', '/'));
      return { name, base64: (await readFile(path)).toString('base64') };
    },
    async logs() { return { root: 'simulator', files: [], events: errors.slice(0, 40), logging: [] }; },
  };

  const report = (text) => errors.unshift({ time: new Date().toISOString().slice(0, 19), level: 'Error', text });

  return {
    processPending,
    report,
    run(action, args = {}) {
      if (!actions[action]) return Promise.reject(new Error(`The simulator has no "${action}" action`));
      return actions[action](args);
    },
    stop() {},
  };
}

// ---------------------------------------------------------------- Indexserver subset
export const DX_FIELDS = ['DX_STATUS', 'DX_DOC_CLASS', 'ACCOUNTING_NUMBER', 'ACCOUNTING_DATE', 'ACCOUNTING_DUE_DATE', 'ACCOUNTING_DELIVERY_DATE', 'ACCOUNTING_NET_AMOUNT', 'ACCOUNTING_TOTAL_AMOUNT', 'ACCOUNTING_CURRENCY_CODE', 'VENDOR_NAME', 'VENDOR_IBAN', 'VENDOR_VAT_ID_NO'];

// The metadata DocXtractor writes back, from its analysis result.
export function accountingValues(analysis) {
  const value = (n) => analysis.data.analyseresult.fields[n].value;
  const amount = (n) => (value(n) === '' ? '' : Number(value(n)).toFixed(2));
  const net = [1, 2, 3].reduce((sum, i) => sum + Number(value(`INV_NET_AMOUNT${i}`) || 0), 0);
  return {
    ACCOUNTING_NUMBER: value('INV_NUMBER'), ACCOUNTING_DATE: value('INV_DATE'), ACCOUNTING_DELIVERY_DATE: value('INV_DELIVERY_DATE'),
    ACCOUNTING_NET_AMOUNT: net ? net.toFixed(2) : '', ACCOUNTING_TOTAL_AMOUNT: amount('INV_AMOUNT'), ACCOUNTING_CURRENCY_CODE: value('INV_CURRENCY'),
    VENDOR_NAME: value('VE_NAME'), VENDOR_IBAN: value('VE_IBAN'), VENDOR_VAT_ID_NO: value('VE_VAT_ID_NO'),
  };
}

// What the Textreader's preview job would return for a document that is not a PDF.
const PREVIEW_PDF = Buffer.from(['%PDF-1.4', '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj', '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj', '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj', 'trailer<</Root 1 0 R>>', '%%EOF', ''].join(String.fromCharCode(10)));

export function createIxSimulator({ settings = () => ({ provider: 'rules' }), delayMs = 700, basePath = '/ix-sim', previews = true, importer = true, onError = () => {} } = {}) {
  const objects = new Map([[1, { id: 1, name: 'Simulator', parentId: 0, maskName: 'Ordner', objKeys: [], map: {} }]]);
  let nextId = 1000;
  const keys = (maskName) => (maskName === 'Beleg' ? DX_FIELDS.map((name) => ({ name, data: [] })) : []);
  const view = (o) => ({ id: o.id, guid: `(SIM-${o.id})`, name: o.name, parentId: o.parentId, maskName: o.maskName, type: o.content ? 254 : 1, objKeys: o.objKeys });
  const get = (id) => {
    const found = objects.get(Number(id));
    if (!found) throw new Error(`Object ${id} not found`);
    return found;
  };
  const setKey = (o, name, value) => {
    const key = o.objKeys.find((k) => k.name === name);
    if (key) key.data = value === '' || value === undefined ? [] : [String(value)];
  };

  // The IX importer: a "Beleg" container with DX_STATUS = Start gets its child analysed.
  async function analyse(container) {
    setKey(container, 'DX_STATUS', 'in DX Verarbeitung');
    await new Promise((done) => setTimeout(done, delayMs));
    try {
      const child = [...objects.values()].find((o) => o.parentId === container.id && o.content);
      if (!child) throw new Error('No document in the container');
      if (!['INCOMING', 'OUTGOING'].includes(container.map.ACCOUNTING_DATEV_DOCTYPE)) throw new Error('invoiceType IN SET(INCOMING, OUTGOING)');
      const result = await extract({ name: `document.${child.ext}`, base64: child.content.toString('base64') }, settings());
      for (const [name, v] of Object.entries({ ...accountingValues(result.analysis), DX_DOC_CLASS: 'Accounting/Incoming', DX_STATUS: 'Done',
      })) setKey(container, name, v);
    } catch (error) {
      // ELO shows only the status, so the reason goes to the simulator's log.
      onError(`IX import ${container.id}: ${error.message}`);
      setKey(container, 'DX_STATUS', 'Dokument kann nicht importiert werden');
    }
  }

  const operations = {
    findFirstSords: ({ findInfo }) => {
      const parent = findInfo?.findChildren?.parentId;
      const mask = findInfo?.findByIndex?.maskId;
      const sords = [...objects.values()].filter((o) => (parent ? o.parentId === Number(parent) : o.maskName === mask)).map(view);
      return { sords, moreResults: false };
    },
    createSord: ({ parentId, maskId }) => ({ sord: { parentId: Number(parentId), maskName: maskId, name: '', objKeys: keys(maskId) } }),
    createDoc: ({ parentId, maskId }) => ({ sord: { parentId: Number(parentId), maskName: maskId, name: '', objKeys: [] } }),
    checkinSord: ({ sord }) => {
      const id = sord.id ?? (nextId += 1);
      const stored = { ...(objects.get(id) ?? { map: {} }), id, name: sord.name, parentId: sord.parentId, maskName: sord.maskName, objKeys: sord.objKeys ?? [] };
      objects.set(id, stored);
      if (importer && stored.objKeys.find((k) => k.name === 'DX_STATUS')?.data?.[0] === 'Start') setTimeout(() => analyse(stored), delayMs);
      return id;
    },
    checkoutSord: ({ objId }) => ({ sord: structuredClone(view(get(objId))) }),
    checkinMap: ({ id, data }) => {
      for (const { key, value } of data) get(id).map[key] = value;
      return 0;
    },
    checkinDocBegin: ({ document }, origin) => {
      const token = (nextId += 1);
      return { docs: [{ ...document.docs[0], url: `${origin}${basePath}/upload/${token}`, token }] };
    },
    checkinDocEnd: ({ sord, document }) => {
      const version = document.docs[0];
      const content = uploads.get(Number(version.uploadResult));
      if (!content) throw new Error('Nothing was uploaded');
      const id = (nextId += 1);
      objects.set(id, { id, name: sord.name, parentId: sord.parentId, maskName: sord.maskName, objKeys: sord.objKeys ?? [], map: {}, content, ext: version.ext });
      uploads.delete(Number(version.uploadResult));
      return { objId: String(id) };
    },
    // The Textreader: full text of the archived document.
    checkoutDoc: ({ objId }, origin) => {
      const o = get(objId);
      const text = ['txt', 'html'].includes(o.ext) ? o.content.toString('utf8') : readInput({ name: `x.${o.ext}`, base64: o.content.toString('base64') }).text;
      o.fulltext = Buffer.from(text, 'utf8');
      const doc = { ext: o.ext, url: `${origin}${basePath}/content/${o.id}`, fulltextContent: { url: `${origin}${basePath}/download/${o.id}`, size: String(o.fulltext.length) } };
      // Like ELO, a PDF or a plain text file gets no preview of its own; other documents get a PDF preview.
      if (previews && !['pdf', 'txt'].includes(o.ext)) doc.preview = { ext: 'pdf', contentType: 'application/pdf', size: String(PREVIEW_PDF.length), url: `${origin}${basePath}/preview/${o.id}` };
      return { document: { docs: [doc] } };
    },
  };
  const uploads = new Map();

  const server = createServer(async (request, response) => {
    const reply = (status, body, type = 'application/json') => {
      response.writeHead(status, { 'content-type': type });
      response.end(body);
    };
    try {
      const port = request.socket.localPort;
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(request.headers.host) || request.headers.origin) return reply(403, '{"error":"refused"}');
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 30e6) return reply(413, '{"error":"too large"}');
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      const path = new URL(request.url, 'http://localhost').pathname;
      const upload = path.match(new RegExp(`^${basePath}/upload/(\\d+)$`));
      if (upload) {
        uploads.set(Number(upload[1]), body);
        return reply(200, upload[1], 'text/plain');
      }
      const download = path.match(new RegExp(`^${basePath}/download/(\\d+)$`));
      if (download) return reply(200, get(download[1]).fulltext ?? Buffer.alloc(0), 'text/plain; charset=utf-8');
      const content = path.match(new RegExp(`^${basePath}/content/(\\d+)$`));
      if (content) return reply(200, get(content[1]).content, 'application/octet-stream');
      if (path.startsWith(`${basePath}/preview/`)) return reply(200, PREVIEW_PDF, 'application/pdf');
      const operation = path.match(new RegExp(`^${basePath}/rest/IXServicePortIF/(\\w+)$`))?.[1];
      if (!operation || !Object.hasOwn(operations, operation)) return reply(404, JSON.stringify({ exception: 'The simulator does not implement this operation' }));
      return reply(200, JSON.stringify({ result: operations[operation](JSON.parse(body.toString('utf8') || '{}'), `http://${request.headers.host}`) }));
    } catch (error) {
      return reply(200, JSON.stringify({ exception: error.message }));
    }
  });
  return server;
}
