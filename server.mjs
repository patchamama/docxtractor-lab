import { readFileSync } from 'node:fs';
// DocXtractor Lab: local web server (127.0.0.1 only) over the PowerShell bridge and the ELO REST API.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { readConfig, publicConfig, ollamaUrl } from './lib/config.mjs';
import { listModels } from './lib/models.mjs';
import { createImporter, ensureInvoiceForm } from './lib/elo-importer.mjs';
import { createDockerBridge } from './lib/docker-bridge.mjs';
import { createBridge } from './lib/vm.mjs';
import { planStacks, describeState } from './lib/stack.mjs';
import { readResults } from './lib/results.mjs';
import { sampleInvoices, randomInvoice, VENDORS } from './lib/invoice.mjs';
import { discoverIntegration } from './lib/discovery.mjs';
import { packageAs } from './lib/einvoice.mjs';
import { invoicePdf, expectedElo } from './lib/invoice.mjs';
import { tourFile } from './lib/tour.mjs';
import { loadHints, suggestFor, validBrowsePath, validVmName, buildLinks, checkLinks, usableAddress, uncFor } from './lib/connection.mjs';
import { learningInvoice, learnFields, buildLearnXml, LEARN_VENDORS, LEARN_RECIPIENT } from './lib/learning.mjs';
import { extract, testConnection, buildPrompt, PROVIDERS, SCHEMAS } from './lib/extract.mjs';
import { createSimulatorBridge, createIxSimulator } from './lib/simulator.mjs';
import { llmSettingsFromEnv } from './lib/config.mjs';
import { createElo, sendViaIxImporter, readObject, findByMask, ocrLanguages, textreaderExtract } from './lib/elo.mjs';
import { ocrPositions } from './lib/ocr-positions.mjs';
import { exportPages } from './lib/ocr-export.mjs';
import { DIRECT_FORMATS, DIRECT_INPUT, DIRECT_LANGUAGES, engineFormats, finishFiles } from './lib/abbyy-direct.mjs';
import { convertWithLocalCopy, findLocalEngine } from './lib/abbyy-local.mjs';
import { invoiceImageLines } from './lib/invoice-image.mjs';
import { readVersionInfo } from './lib/version.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const STATIC = {
  '/': ['public/index.html', 'text/html'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/markdown.js': ['public/markdown.js', 'text/javascript'],
  '/expect.js': ['public/expect.js', 'text/javascript'],
  '/viewer.js': ['public/viewer.js', 'text/javascript'],
  '/learning.js': ['public/learning.js', 'text/javascript'],
  '/tour.js': ['public/tour.js', 'text/javascript'],
  '/connection.js': ['public/connection.js', 'text/javascript'],
  '/wait.js': ['public/wait.js', 'text/javascript'],
  '/logview.js': ['public/logview.js', 'text/javascript'],
  '/filemodal.js': ['public/filemodal.js', 'text/javascript'],
  '/ocrview.js': ['public/ocrview.js', 'text/javascript'],
  '/finereader.html': ['public/finereader.html', 'text/html'],
  '/finereader.js': ['public/finereader.js', 'text/javascript'],
  '/choices.js': ['public/choices.js', 'text/javascript'],
  '/previewmodal.js': ['public/previewmodal.js', 'text/javascript'],
  '/textreader-curl.js': ['public/textreader-curl.js', 'text/javascript'],
  '/pdfimage.js': ['public/pdfimage.js', 'text/javascript'],
  '/connection-pick.js': ['public/connection-pick.js', 'text/javascript'],
  '/static-mode.js': ['public/static-mode.js', 'text/javascript'],
  '/learning-diff.js': ['public/learning-diff.js', 'text/javascript'],
  '/style.css': ['public/style.css', 'text/css'],
  // The character stream parser, shared with the browser in the static build.
  '/ocr-parse.mjs': ['public/ocr-parse.mjs', 'text/javascript'],
  // The repository scan, shared with the browser in the static build (read-only Indexserver work, no Node APIs).
  '/lib/elo.mjs': ['lib/elo.mjs', 'text/javascript'],
  '/lib/discovery.mjs': ['lib/discovery.mjs', 'text/javascript'],
  '/lib/workflow-docs.mjs': ['lib/workflow-docs.mjs', 'text/javascript'],
  '/lib/stack.mjs': ['lib/stack.mjs', 'text/javascript'],
  '/vendor/pdf.mjs': ['node_modules/pdfjs-dist/build/pdf.min.mjs', 'text/javascript'],
  '/vendor/pdf.worker.mjs': ['node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'text/javascript'],
  '/vendor/mermaid.js': ['node_modules/mermaid/dist/mermaid.min.js', 'text/javascript'],
};
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
// Derived from git, so the header never shows a stale version.
const VERSION_INFO = readVersionInfo(ROOT);
const DOC_LANGUAGES = ['en', 'es', 'de'];
const MAX_BODY = 40 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request) {
  if (!String(request.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'Send application/json');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Request is too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

// Blocks DNS rebinding and cross-site requests: this server can change a VM and a license.
export function assertLocalRequest(headers, port) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(headers.host)) throw new HttpError(403, 'Unexpected Host header');
  if (headers.origin && !hosts.map((h) => `http://${h}`).includes(headers.origin)) throw new HttpError(403, 'Cross-origin request refused');
  // "same-site" would include pages served from other localhost ports.
  if (headers['sec-fetch-site'] && !['same-origin', 'none'].includes(headers['sec-fetch-site'])) throw new HttpError(403, 'Cross-site request refused');
}

export function createApp({ config = readConfig(), bridge = createBridge(config), elo: initialElo = createElo(config), hintsFile = join(ROOT, 'runtime', 'connection-hints.json'), eloFactory = createElo, fetchImpl = fetch, vendorDir = join(ROOT, 'vendor-abbyy'), localConvert = convertWithLocalCopy, learnBackupDir = join(ROOT, 'runtime', 'learn-backups'), tourDir = join(ROOT, 'runtime', 'tours'), startTour, sql } = {}) {
  let tourRunning = false;
  // The tour runs in its own process: it drives a browser for minutes and must not block this server.
  const launchTour = (onExit) => {
    const child = spawn(process.execPath, [join(ROOT, 'scripts', 'guided-tour.mjs')], {
      cwd: ROOT, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, ELO_IX_URL: config.eloUrl, ELO_USER: config.eloUser, ELO_PASSWORD: config.eloPassword, ELO_TEST_PARENT_ID: config.eloParentId ?? '1' },
    });
    child.on('exit', onExit);
    child.on('error', onExit);
  };
  let realElo = initialElo;
  let elo = realElo;
  // Credentials typed for a machine stay in this process only, keyed by machine.
  const credentials = new Map();
  // Addresses each machine reported when it was probed, keyed by machine name.
  const probeHosts = new Map();
  const probeComputers = new Map();
  const list = (value) => (Array.isArray(value) ? value : []);
  const machineKey = (type, name) => (type === 'local' ? 'local' : `vm:${name}`);
  const hints = () => loadHints(hintsFile);
  // Access data saved for the selected machine; used where nothing is configured in .env.
  const hintOfTarget = () => (target.name ? suggestFor(target.name, hints()) : null);
  // Typed credentials win, then the local suggestion if asked for, then what was used before.
  function credentialFor(body) {
    if (body.user && body.password) return { user: String(body.user), password: String(body.password) };
    if (body.useSuggested) {
      const hint = suggestFor(body.name, hints());
      if (!hint) throw new HttpError(400, 'There is no suggestion for this machine');
      return { user: hint.user, password: hint.password };
    }
    return credentials.get(machineKey(body.type, body.name));
  }
  function machineOf(body) {
    if (docker && body.type === 'docker') return { type: 'docker', name: 'Docker' };
    if (!['local', 'vm'].includes(body.type)) throw new HttpError(400, 'Choose this machine or a Hyper-V VM');
    if (body.type === 'vm' && !validVmName(body.name)) throw new HttpError(400, 'Invalid VM name');
    return body.type === 'vm' ? { type: 'vm', name: String(body.name) } : { type: 'local' };
  }
  // Simulator state: in-memory settings, started on first use.
  const envLlm = llmSettingsFromEnv();
  let llm = { ...envLlm };
  let documentType = 'invoice';
  let simulator = null;
  async function startSimulator() {
    if (!simulator) {
      const settings = () => llm;
      const ix = createIxSimulator({ settings, onError: (message) => simulator?.bridge.report(message) });
      await new Promise((done) => ix.listen(0, '127.0.0.1', done));
      ix.unref();
      const url = `http://127.0.0.1:${ix.address().port}/ix-sim`;
      const dxSim = createSimulatorBridge(join(ROOT, 'runtime', 'simulator'), { settings, documentType: () => documentType });
      simulator = { bridge: dxSim, url, elo: createElo({ eloUrl: url, eloUser: 'simulator', eloPassword: 'simulator', eloParentId: '1' }) };
    }
    return simulator;
  }
  const publicLlm = () => ({ provider: llm.provider, model: llm.model, baseUrl: llm.baseUrl, keySet: Boolean(llm.apiKey), documentType });
  const localOllama = ollamaUrl(config.mode);
  // A stored key only ever goes to the provider and base URL it was configured with.
  function mergeLlm(body) {
    const provider = body.provider || llm.provider;
    if (!PROVIDERS[provider]) throw new HttpError(400, 'Unknown provider');
    const baseUrl = String(body.baseUrl ?? '') || (provider === 'ollama' ? ollamaUrl(config.mode) : '');
    if (baseUrl && baseUrl !== localOllama && !/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(baseUrl)) throw new HttpError(400, 'The base URL must use https, or http on this machine');
    const keep = [llm, envLlm].find((s) => s.provider === provider && s.baseUrl === baseUrl && s.apiKey);
    return { provider, model: String(body.model ?? ''), baseUrl, apiKey: body.apiKey || keep?.apiKey || '' };
  }
  // The machine the FineReader page converts on (a machine with ELO); null until one is chosen there.
  let abbyyMachine = null;
  // A Docker installation has no Windows machine and no PowerShell: only a local copy of the engine could convert.
  const noAbbyyMachine = config.mode === 'docker' ? 'The direct conversion needs a Windows machine with ELO installed: this lab runs in Docker, which has none' : null;
  const docker = config.mode === 'docker'
    ? createDockerBridge({ config, settings: () => llm, documentType: () => documentType, fetchImpl, sql })
    : null;
  let target = docker ? { type: 'docker', name: 'Docker' } : config.vmName ? { type: 'vm', name: config.vmName } : { type: 'local' };
  let dxRoot = config.dxRoot;
  const dx = (action, args = {}) => (target.type === 'simulator' ? simulator.bridge.run(action, args) : target.type === 'docker' ? docker.run(action, args) : bridge.run(action, { ...args, dxRoot }, target, undefined, credentials.get(machineKey(target.type, target.name))));
  const hostId = () => `${target.type}:${target.name ?? 'local'}:${dxRoot}`;
  // Destructive actions must name the host the user looked at; another tab may have switched it.
  const assertSameHost = (body) => {
    if (body.hostId !== hostId()) throw new HttpError(409, `The selected host changed to ${hostId()}. Check again before continuing.`);
  };

  // A password typed in the browser is used for this request only. The stored one is
  // only combined with the configured server and user.
  const dbLogin = (body) => {
    const sql = config.dbUser ? null : hintOfTarget()?.sql;
    const server = body.server || sql?.server || config.dbServer;
    const user = body.user || sql?.user || config.dbUser;
    const stored = server === config.dbServer && user === config.dbUser ? config.dbPassword
      : sql && server === sql.server && user === sql.user ? sql.password : '';
    return { server, user, password: body.password || stored };
  };
  const learn = (body, args) => dx('learn', { ...dbLogin(body), database: body.database ?? '', ...args });
  const BACKUP_NAME = /^learn-\d{17}-[\w.-]{1,60}\.json$/;
  const oneKey = (body) => {
    if (!body.key || String(body.key).trim().toLowerCase() === '$default' || !body.docClass) throw new HttpError(400, 'Choose one specific learn key; $Default is shared by all vendors');
    return { docClass: String(body.docClass), key: String(body.key) };
  };

  // The public links point at the host; they are checked from inside through the Indexserver address.
  const checkDockerLinks = (links) => Promise.all(links.map(async (link) => {
    try {
      const inside = new URL(new URL(link.url).pathname, config.eloUrl);
      const response = await fetchImpl(inside.href, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
      return { ...link, reachable: true, status: response.status };
    } catch {
      return { ...link, reachable: false };
    }
  }));

  if (docker) {
    docker.seed();
    // Stacks written by other senders (for example an ELO flow) are picked up like the importer's polling does.
    setInterval(() => docker.processPending().catch(() => {}), 5000).unref();
    // An ELO without DocXtractor: the documents this lab sends are answered by the lab itself.
    const importer = createImporter({ elo: () => realElo, settings: () => llm });
    setInterval(() => { if (config.eloUrl && config.eloPassword) importer.poll().catch(() => {}); }, 5000).unref();
  }

  const routes = {
    'GET /api/tours': async () => {
      const ids = (await readdir(tourDir).catch(() => [])).filter((n) => /^\d{14}$/.test(n)).sort().reverse().slice(0, 20);
      const tours = [];
      for (const id of ids) {
        try {
          const tour = JSON.parse(await readFile(join(tourDir, id, 'steps.json'), 'utf8'));
          tours.push({ id, status: tour.status, startedAt: tour.startedAt, steps: tour.steps.length, error: tour.error });
        } catch { /* a tour that is still being written */ }
      }
      return { tours, running: tourRunning };
    },
    'POST /api/tour/start': async () => {
      if (docker) throw new HttpError(400, 'The guided tour drives a desktop browser, which the container does not have: run the lab on your computer for it');
      if (!config.eloUrl || !config.eloUser || !config.eloPassword) throw new HttpError(400, 'ELO_IX_URL, ELO_USER and ELO_PASSWORD must be set in .env');
      if (tourRunning) throw new HttpError(409, 'A tour is already running');
      tourRunning = true;
      try {
        (startTour ?? launchTour)(() => { tourRunning = false; });
      } catch (error) {
        tourRunning = false;
        throw new HttpError(500, `The tour could not be started: ${error.message}`);
      }
      return { started: true };
    },
    'GET /api/learn/options': async () => ({ vendors: Object.entries(LEARN_VENDORS).map(([id, v]) => ({ id, label: v.label, vendorNo: v.vendorNo })), recipient: LEARN_RECIPIENT, subsystem: 'Invoice4Datev', database: 'DocXtractor_DB', hostId: hostId() }),
    'GET /api/learn/backups': async () => {
      const names = (await readdir(learnBackupDir).catch(() => [])).filter((n) => BACKUP_NAME.test(n)).sort().reverse();
      return { backups: await Promise.all(names.map(async (name) => {
        const { hostId: host, server, database, docClass, key } = JSON.parse(await readFile(join(learnBackupDir, name), 'utf8'));
        return { name, hostId: host, server, database, docClass, key };
      })) };
    },
    'POST /api/learn/invoice': async (body) => {
      let invoice;
      try { invoice = learningInvoice(body); } catch (error) { throw new HttpError(400, error.message); }
      return { invoice, name: `${invoice.number}.pdf`, base64: invoicePdf(invoice).toString('base64'), expected: expectedElo(invoice), fields: learnFields(invoice, { vendorNo: LEARN_VENDORS[body.vendor ?? 'academy'].vendorNo }).map(([name, value]) => ({ name, value })) };
    },
    // The host is read before the query, so the rows are labelled with where they came from.
    'POST /api/learn/list': async (body) => {
      const listedOn = hostId();
      return { ...(await learn(body, { mode: 'list' })), hostId: listedOn };
    },
    'POST /api/learn/state': async (body) => learn(body, { mode: 'state', guid: String(body.guid ?? ''), subsystem: 'Invoice4Datev' }),
    // The values may be edited in the browser; positions stay those of the printed invoice.
    'POST /api/learn/teach': async (body) => {
      assertSameHost(body);
      let xml;
      try {
        const edited = new Map((body.fields ?? []).map((f) => [String(f.name), String(f.value)]));
        const invoice = learningInvoice(body);
        const fields = learnFields(invoice, { vendorNo: LEARN_VENDORS[body.vendor ?? 'academy'].vendorNo })
          .map(([name, value, position]) => [name, edited.get(name) ?? value, position]);
        // Latin-1 as in ELO's template; other characters become numeric references.
        xml = buildLearnXml(String(body.guid ?? ''), fields).replace(/[^\x00-\xff]/gu, (c) => `&#${c.codePointAt(0)};`);
      } catch (error) {
        throw new HttpError(400, error.message);
      }
      const written = await dx('learn', { mode: 'teach', subsystem: 'Invoice4Datev', guid: body.guid, base64: Buffer.from(xml, 'latin1').toString('base64') });
      return { ...written, xml };
    },
    // Destructive: the rows are saved to disk first, and only then deleted.
    'POST /api/learn/forget': async (body) => {
      if (body.confirm !== 'FORGET') throw new HttpError(400, 'Confirm that the learned entry must be deleted');
      assertSameHost(body);
      const entry = oneKey(body);
      const { rows } = await learn(body, { mode: 'export', ...entry });
      const saved = [rows ?? []].flat();
      if (!saved.length) throw new HttpError(404, 'Nothing is learned under this key');
      const stamp = new Date().toISOString().replace(/\D/g, '');
      const backup = `learn-${stamp}-${entry.key.replace(/[^\w.-]/g, '_').slice(0, 60)}.json`;
      await mkdir(learnBackupDir, { recursive: true });
      await writeFile(join(learnBackupDir, backup), JSON.stringify({ hostId: body.hostId, server: dbLogin(body).server, database: body.database, ...entry, rows: saved }, null, 2), { flag: 'wx' });
      assertSameHost(body); // the target may have been switched while the backup was taken
      return { ...(await learn(body, { mode: 'forget', ...entry, rows: saved })), backup };
    },
    'POST /api/learn/restore': async (body) => {
      if (body.confirm !== 'RESTORE') throw new HttpError(400, 'Confirm the restore');
      assertSameHost(body);
      if (!BACKUP_NAME.test(String(body.backup))) throw new HttpError(400, 'Unknown backup file');
      const saved = JSON.parse(await readFile(join(learnBackupDir, body.backup), 'utf8'));
      if (saved.hostId !== hostId()) throw new HttpError(409, `This backup belongs to ${saved.hostId}`);
      if (saved.server !== dbLogin(body).server) throw new HttpError(409, `This backup belongs to the SQL Server "${saved.server}"`);
      assertSameHost(body);
      return learn({ ...body, database: saved.database }, { mode: 'restore', docClass: saved.docClass, key: saved.key, rows: saved.rows });
    },
    'GET /api/config': async () => {
      const sql = config.dbUser ? null : hintOfTarget()?.sql;
      const shown = publicConfig(config);
      return { ...shown, ...(sql ? { dbServer: sql.server, dbUser: sql.user, dbPasswordSet: Boolean(sql.password) } : {}), target, dxRoot, version: VERSION_INFO.version, versionBase: VERSION_INFO.base, versionCommit: VERSION_INFO.commit };
    },
    'GET /api/targets': async () => {
      const found = docker ? await docker.run('discover') : await bridge.run('discover', {}, { type: 'local' })
        .catch((error) => ({ targets: [{ type: 'local', name: 'this computer', state: 'Running' }], hyperVError: error.message }));
      const list = hints();
      return {
        ...found,
        targets: found.targets.map((t) => ({ ...t, suggestedUser: suggestFor(t.name, list)?.user, credentialsKept: credentials.has(machineKey(t.type, t.name)), selected: t.type === target.type && (t.type === 'local' || t.name === target.name) })),
      };
    },
    // Looks inside one machine with its credential. The credential is kept only if that worked.
    'POST /api/target/probe': async (body) => {
      const machine = machineOf(body);
      if (body.dxRoot && !validBrowsePath(String(body.dxRoot))) throw new HttpError(400, 'Choose a folder on a drive, for example C:\\');
      if (machine.type === 'docker') {
        const probe = await docker.run('probe');
        return { ...probe, links: await checkDockerLinks(probe.links) };
      }
      const credential = credentialFor({ ...body, ...machine });
      const probe = await bridge.run('probe', { dxRoot: body.dxRoot || config.dxRoot }, machine, 120_000, credential);
      if (credential) credentials.set(machineKey(machine.type, machine.name), credential);
      // The addresses this machine reported, for deciding later where a saved account may be sent.
      probeComputers.set(machine.name ?? 'local', String(probe.computer));
      probeHosts.set(machine.type === 'local' ? String(probe.computer) : machine.name, new Set(machine.type === 'local' ? ['localhost'] : list(probe.elo?.addresses).filter(usableAddress)));
      const hint = suggestFor(machine.name, hints());
      const { links, installed } = buildLinks({ type: machine.type, addresses: probe.elo?.addresses, elo: probe.elo, docx: probe.docx });
      return { ...probe, links: await checkLinks(links, fetchImpl), installedWeb: installed, suggestedEloUser: hint?.elo?.user ?? hint?.eloUser, suggestedEloUrl: hint?.elo?.url };
    },
    'POST /api/browse': async (body) => {
      const machine = machineOf(body);
      const path = String(body.path ?? '');
      if (!validBrowsePath(path)) throw new HttpError(400, 'Choose a folder on a drive, for example C:\\');
      return bridge.run('browse', { path }, machine, 60_000, credentialFor({ ...body, ...machine }));
    },
    // Graceful start or shutdown of a Hyper-V VM; a shutdown interrupts whatever runs inside it.
    'POST /api/vm/power': async (body) => {
      if (body.confirm !== 'POWER') throw new HttpError(400, 'Confirm the power operation');
      if (!['start', 'stop'].includes(body.op)) throw new HttpError(400, 'Unknown operation');
      if (!validVmName(body.name)) throw new HttpError(400, 'Invalid VM name');
      return bridge.run('vm-power', { name: String(body.name), op: body.op }, { type: 'local' }, 300_000);
    },
    // The endpoint is tried before it replaces the current one, and its password stays on the server.
    'POST /api/elo/connect': async (body) => {
      const hint = body.useSuggested ? suggestFor(body.machine, hints()) : null;
      let url;
      try { url = new URL(String(body.url || hint?.elo?.url)); } catch { throw new HttpError(400, 'Enter the Indexserver URL, for example http://host:9090/ix-Repository'); }
      if (!['http:', 'https:'].includes(url.protocol)) throw new HttpError(400, 'The URL must start with http or https');
      // A saved account goes only where it belongs: the address in the hint itself, or an Indexserver on an
      // address that this machine reported and this server checked. Typed credentials may go anywhere the user chooses.
      if (hint && !body.user) {
        const own = hint.elo?.url ? new URL(hint.elo.url).origin === url.origin : false;
        const reported = probeHosts.get(String(body.machine))?.has(url.hostname) && /^\/ix-[\w.-]+\/?$/.test(url.pathname);
        if (!own && !reported) throw new HttpError(400, 'The suggested account is only used for addresses that this machine reported');
      }
      const user = String(body.user || hint?.elo?.user || hint?.eloUser || '');
      // The password set by the Docker installation goes only to the address and user it was set for.
      const preset = docker && !body.password && user === config.eloUser && url.href.replace(/\/+$/, '') === config.eloUrl ? config.eloPassword : '';
      const password = String(body.password || preset || hint?.elo?.password || hint?.eloPassword || '');
      if (!user || !password) throw new HttpError(400, 'Enter the ELO user and password');
      const candidate = eloFactory({ eloUrl: url.href.replace(/\/+$/, ''), eloUser: user, eloPassword: password, eloParentId: config.eloParentId });
      try {
        await candidate.call('findFirstSords', { findInfo: { findChildren: { parentId: String(config.eloParentId || '1') } }, max: 1, sordZ: { bset: '0' } });
      } catch (error) {
        // The answer of an unknown server is not shown: only the status code helps to understand the failure.
        const status = /\(HTTP (\d+)\)/.exec(error.message)?.[1];
        throw new HttpError(502, `The Indexserver did not accept this URL or account${status ? ` (HTTP ${status})` : ''}`);
      }
      Object.assign(config, { eloUrl: url.href.replace(/\/+$/, ''), eloUser: user, eloPassword: password });
      realElo = candidate;
      if (target.type !== 'simulator') elo = realElo;
      return { ok: true, eloUrl: config.eloUrl, eloUser: config.eloUser };
    },
    'POST /api/target': async (body) => {
      if (!['vm', 'local', 'simulator', ...(docker ? ['docker'] : [])].includes(body.type)) throw new HttpError(400, 'Unknown target type');
      if (body.type === 'simulator') {
        elo = (await startSimulator()).elo;
        target = { type: 'simulator', name: 'Simulator' };
        return { target, dxRoot, eloUrl: simulator.url };
      }
      const machine = machineOf(body);
      if (machine.type === 'docker') {
        elo = realElo;
        target = machine;
        dxRoot = config.dxRoot;
        return { target, dxRoot };
      }
      const folder = String(body.dxRoot || dxRoot);
      // Only a folder with the DocXtractor program file can be selected.
      if (!validBrowsePath(folder) || folder === '') throw new HttpError(400, 'Choose the DocXtractor folder');
      const credential = credentialFor({ ...body, ...machine });
      const check = await bridge.run('browse', { path: folder }, machine, 60_000, credential);
      if (!check.marker) throw new HttpError(400, `${folder} is not a DocXtractor installation: System\\bin\\CoordinatorKernel.exe is missing`);
      // The account worked, so it is kept for the next actions on this machine.
      if (credential) credentials.set(machineKey(machine.type, machine.name), credential);
      elo = realElo;
      target = machine;
      dxRoot = check.path || folder;
      return { target, dxRoot };
    },
    'GET /api/status': async () => dx('status'),
    // The status panel: the real DocXtractor and the simulator, whatever the current target is.
    'GET /api/engines': async () => {
      const simulated = target.type === 'docker' || target.type === 'simulator';
      const sim = { state: simulated ? 'active' : simulator ? 'ready' : 'off' };
      if (docker) return { native: { state: 'unavailable' }, simulator: sim };
      const machine = target.type === 'vm' ? target : { type: 'local' };
      const found = await bridge.run('status', { dxRoot }, machine, undefined, credentials.get(machineKey(machine.type, machine.name))).catch(() => null);
      const service = found?.services?.find((s) => s.name === 'smartFIX CoordinatorKernel');
      return { native: { state: !service ? 'not-detected' : service.status === 'Running' ? 'running' : 'stopped', where: machine.name ?? 'this computer' }, simulator: sim };
    },
    'GET /api/samples': async (_, query) => ({ samples: sampleInvoices().map((s) => packageAs(s, ['pdf', 'xml', 'zugferd'].includes(query.get('format')) ? query.get('format') : 'pdf')), vendors: Object.entries(VENDORS).map(([key, v]) => ({ key, name: v.name, known: Boolean(v.known) })) }),
    'POST /api/generate': async (body) => {
      try { return packageAs(randomInvoice(body), body.format || 'pdf'); } catch (error) { throw new HttpError(400, error.message); }
    },
    'POST /api/preview': async (body) => ({
      stacks: planStacks(body.files, body).map((s) => ({
        stackId: s.stackId,
        importXml: s.importXml,
        files: s.files.map(({ base64, ...file }) => file),
      })),
    }),
    'POST /api/send': async (body) => {
      const status = await dx('status');
      const coordinator = status.services.find((s) => s.name === 'smartFIX CoordinatorKernel');
      if (coordinator?.status !== 'Running') {
        throw new HttpError(409, `CoordinatorKernel is not running (${coordinator?.status ?? 'not installed'})`);
      }
      const sent = [];
      for (const stack of planStacks(body.files, body)) {
        sent.push({ subsystem: stack.subsystem, ...(await dx('submit', stack)) });
      }
      return { sent };
    },
    'GET /api/stack': async (_, query) => {
      const stack = await dx('stack', { subsystem: query.get('subsystem'), stackId: query.get('stackId') });
      return { ...stack, state: describeState(stack.triggers, stack.results), results: readResults(stack.results) };
    },
    'GET /api/watch': async (_, query) => dx('watch', { limit: Number(query.get('limit')) || 25 }),
    'GET /api/file': async (_, query) => dx('file', { subsystem: query.get('subsystem'), stackId: query.get('stackId'), name: query.get('name') }),
    // Keeps a copy of what another sender (for example ELO) put into an Exchange directory.
    'POST /api/capture': async (body) => {
      const stack = await dx('stack', { subsystem: body.subsystem, stackId: body.stackId });
      const stamp = new Date().toISOString().replace(/\D/g, '');
      const folder = join(ROOT, 'runtime', 'captures', `${stack.subsystem}__${stack.stackId}__${stamp}`.replace(/[^\w.-]/g, '_'));
      await mkdir(folder, { recursive: true });
      const saved = [];
      for (const file of stack.files.filter((f) => /\.(pdf|tiff?|xml|json|jpg|png)$/i.test(f.name) && f.bytes < 15e6)) {
        const content = await dx('file', { subsystem: stack.subsystem, stackId: stack.stackId, name: file.name });
        const flat = file.name.replace(/[\\/]/g, '_');
        const name = saved.includes(flat) || flat === 'capture.json' ? `${saved.length}_${flat}` : flat;
        await writeFile(join(folder, name), Buffer.from(content.base64, 'base64'));
        saved.push(name);
      }
      const manifest = { capturedAt: new Date().toISOString(), triggers: stack.triggers, files: stack.files };
      await writeFile(join(folder, 'capture.json'), JSON.stringify(manifest, null, 2));
      return { folder, saved };
    },
    'GET /api/captures': async () => {
      const base = join(ROOT, 'runtime', 'captures');
      const names = await readdir(base).catch(() => []);
      return { captures: await Promise.all(names.map(async (name) => ({ name, files: await readdir(join(base, name)) }))) };
    },
    // Opens a folder of the DocXtractor installation in the Explorer of this computer. The path is built here from
    // the selected installation; the browser only says which Exchange folder or stack it means.
    'POST /api/open-folder': async (body) => {
      if (target.type === 'simulator') throw new HttpError(400, 'The simulator has no folders');
      if (!['exchange', 'stack'].includes(body.kind)) throw new HttpError(400, 'Choose the Exchange folder or a stack');
      // Only real strings: String(undefined) would pass as the word "undefined".
      if (typeof body.subsystem !== 'string' || !/^\w{1,40}$/.test(body.subsystem)) throw new HttpError(400, 'Invalid subsystem');
      if (body.kind === 'stack' && (typeof body.stackId !== 'string' || !/^[\w.-]{1,80}$/.test(body.stackId) || body.stackId.includes('..'))) throw new HttpError(400, 'Invalid stack ID');
      const bs = String.fromCharCode(92);
      const folder = `${dxRoot.replace(/[\\/]+$/, '')}${bs}${body.subsystem}${bs}Exchange${body.kind === 'stack' ? bs + body.stackId : ''}`;
      if (target.type === 'local') return bridge.run('open-folder', { path: folder }, { type: 'local' }, 30_000);
      // A VM: its folders are reached through its administrative share, with the account kept for it.
      const address = [...(probeHosts.get(target.name) ?? [])][0];
      const credential = credentials.get(machineKey(target.type, target.name));
      if (!address || !credential) throw new HttpError(409, 'Look inside the machine first (Connection tab, step 1): its address and account are needed to open its folders');
      const unc = uncFor(address, folder);
      if (!unc) throw new HttpError(400, 'This folder cannot be reached through a share');
      const share = unc.split(bs).slice(0, 4).join(bs);
      // An account that already names its domain or machine is used as it is.
      const account = /[\@]/.test(credential.user) ? credential.user : `${probeComputers.get(target.name) ?? target.name}${bs}${credential.user}`;
      return bridge.run('open-folder', { unc, share, user: account }, { type: 'local' }, 60_000, credential);
    },
    // Log lines about one stack, in the logs of its subsystem and of the coordinator.
    'GET /api/logs/related': async (_, query) => {
      const subsystem = String(query.get('subsystem') ?? '');
      const stackId = String(query.get('stackId') ?? '');
      if (!/^\w{1,40}$/.test(subsystem) || !/^[\w.-]{1,80}$/.test(stackId) || stackId.includes('..')) throw new HttpError(400, 'Give a subsystem and a stack ID');
      return dx('logs', { subsystem, stackId });
    },
    'GET /api/logs': async (_, query) => dx('logs', query.get('file')
      ? { file: query.get('file'), lines: Number(query.get('lines')) || 300, filter: query.get('filter') ?? '' }
      : {}),
    'GET /api/license': async () => ({ ...(await dx('license', { mode: 'current' })), hostId: hostId() }),
    'POST /api/license/inspect': async (body) => {
      const checkedOn = hostId();
      return { ...(await dx('license', { mode: 'inspect', base64: body.base64 })), hostId: checkedOn };
    },
    'POST /api/license/install': async (body) => {
      if (body.confirm !== 'INSTALL') throw new HttpError(400, 'Type INSTALL to confirm the license replacement');
      assertSameHost(body);
      return dx('license', { mode: 'install', base64: body.base64, fileName: body.fileName });
    },
    'POST /api/restart': async (body) => {
      if (body.confirm !== 'RESTART') throw new HttpError(400, 'Confirm the restart');
      assertSameHost(body);
      return dx('restart');
    },
    // The Textreader, or the Indexserver that feeds it: a stuck full text sender is fixed by restarting either.
    'POST /api/elo/restart': async (body) => {
      if (body.confirm !== 'RESTART') throw new HttpError(400, 'Confirm the restart');
      if (!['textreader', 'indexserver'].includes(body.role)) throw new HttpError(400, 'Choose the Textreader or the Indexserver');
      if (target.type === 'simulator') throw new HttpError(400, 'The simulator has no ELO services');
      assertSameHost(body);
      return dx('restart-elo', { role: body.role });
    },
    'POST /api/db': async (body) => dx('db', {
      ...dbLogin(body), database: body.database ?? '', table: body.table ?? '', limit: Number(body.limit) || 50,
    }),
    'POST /api/elo/send': async (body) => {
      const trace = [];
      // The invoice form comes with DocXtractor; a Docker installation creates it on first use.
      if (docker && target.type === 'docker' && config.eloUrl && config.eloPassword) await ensureInvoiceForm(elo).catch((error) => { throw new HttpError(502, `The invoice form "Beleg" could not be created: ${error.message}`); });
      return { ...(await sendViaIxImporter(elo, body, trace)), trace };
    },
    'GET /api/elo/object': async (_, query) => readObject(elo, query.get('id')),
    'GET /api/elo/queue': async (_, query) => ({ objects: await findByMask(elo, query.get('mask') || 'Beleg', 30) }),
    'POST /api/ocr': async (body) => {
      const trace = [];
      return { ...(await textreaderExtract(elo, body, trace)), trace };
    },
    // OCR straight on the image data: text with the position of every character, to draw over the image.
    'POST /api/ocr/positions': async (body) => {
      const trace = [];
      return { ...(await ocrPositions(elo, body, trace)), trace };
    },
    // The five reference invoices as text lines; the browser paints them as images to test the OCR with.
    'GET /api/ocr/samples': async () => ({ samples: sampleInvoices().map((inv) => ({ id: inv.id, title: inv.title, number: inv.number, lines: invoiceImageLines(inv) })) }),
    // Word, HTML or Markdown rebuilt from the words and positions the OCR found.
    'POST /api/ocr/export': async (body) => exportPages(body),
    // Direct conversion with the ABBYY FineReader Engine. The engine and its licence are never in the repository: they are
    // used where ELO installed them (a machine chosen in the Connection tab or on the FineReader page), or from a local
    // copy kept in the git-ignored folder vendor-abbyy. A small Java program does the work.
    'GET /api/finereader/status': async () => ({ localCopy: findLocalEngine(vendorDir), machine: abbyyMachine, unavailable: noAbbyyMachine }),
    'POST /api/finereader/machine': async (body) => {
      if (noAbbyyMachine) throw new HttpError(400, noAbbyyMachine);
      const machine = machineOf(body);
      const credential = credentialFor({ ...body, ...machine });
      const found = await bridge.run('abbyy-convert', { check: true }, machine, 120_000, credential);
      if (credential) credentials.set(machineKey(machine.type, machine.name), credential);
      abbyyMachine = machine;
      return { machine, ...found };
    },
    'POST /api/ocr/direct': async (body) => {
      const name = String(body.name ?? '');
      if (!DIRECT_INPUT.test(name)) throw new HttpError(400, 'Choose a PDF, TIFF, PNG, JPEG or BMP file');
      if (!body.base64) throw new HttpError(400, 'The file is empty');
      if (!DIRECT_LANGUAGES.includes(body.language)) throw new HttpError(400, 'Unknown language');
      const requested = [...new Set(Array.isArray(body.formats) ? body.formats : [])];
      if (!requested.length || requested.some((f) => !DIRECT_FORMATS.includes(f))) throw new HttpError(400, `Choose one or more of ${DIRECT_FORMATS.join(', ')}`);
      const source = await readFile(join(ROOT, 'scripts', 'abbyy', 'Convert.java'), 'utf8');
      const job = { name, base64: body.base64, language: body.language, formats: engineFormats(requested), source };
      if (body.engine === 'copy') return finishFiles(await localConvert({ ...job, vendorDir }), requested);
      if (noAbbyyMachine) throw new HttpError(400, noAbbyyMachine);
      const machine = abbyyMachine ?? (target.type === 'simulator' ? null : target);
      if (!machine) throw new HttpError(400, 'The simulator has no ABBYY engine: choose the machine with ELO');
      const result = await bridge.run('abbyy-convert', job, machine, 600_000, credentials.get(machineKey(machine.type, machine.name)));
      return finishFiles(result, requested);
    },
    'GET /api/ocr/languages': async () => ocrLanguages(elo),
    'GET /api/elo/integration': async () => discoverIntegration(elo),
    'POST /api/sim/models': async (body) => ({ models: await listModels(mergeLlm(body), fetchImpl).catch((error) => { throw new HttpError(502, error.message); }) }),
    'GET /api/sim': async () => ({ ...publicLlm(), providers: { ...PROVIDERS, ollama: { ...PROVIDERS.ollama, baseUrl: ollamaUrl(config.mode), prefill: true } }, documentTypes: Object.keys(SCHEMAS), running: Boolean(simulator), eloUrl: simulator?.url ?? '', active: target.type === 'simulator' }),
    'POST /api/sim/config': async (body) => {
      llm = mergeLlm(body);
      if (body.documentType && SCHEMAS[body.documentType]) documentType = body.documentType;
      return publicLlm();
    },
    // Tries the values in the form without saving them.
    'POST /api/sim/test': async (body) => testConnection(mergeLlm(body)),
    'GET /api/sim/prompt': async (_, query) => ({ prompt: buildPrompt(SCHEMAS[query.get('type')] ? query.get('type') : 'invoice') }),
    'POST /api/sim/extract': async (body) => extract({ name: body.name, base64: body.base64, images: body.images }, llm, { documentType }),
    'GET /api/doc': async (_, query) => {
      const lang = DOC_LANGUAGES.includes(query.get('lang')) ? query.get('lang') : 'en';
      const name = query.get('doc') === 'workflows' ? 'workflows' : 'docxtractor';
      return { lang, markdown: await readFile(join(ROOT, 'docs', `${name}.${lang}.md`), 'utf8') };
    },
  };

  return createServer(async (request, response) => {
    // Only the tour reports are shown inside this app, so only they may be framed by it.
    const send = (status, type, content, framing = "'none'") => {
      response.writeHead(status, {
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' blob:; frame-ancestors ${framing}`,
      });
      response.end(content);
    };
    try {
      assertLocalRequest(request.headers, request.socket.localPort);
      const url = new URL(request.url, 'http://localhost');
      const tourPath = request.method === 'GET' ? /^\/tours\/(\d{14})\/([^/]+)$/.exec(url.pathname) : null;
      if (tourPath) {
        const name = tourFile(tourPath[2]);
        if (!name) throw new HttpError(404, 'Not found');
        const type = { png: 'image/png', html: 'text/html', json: 'application/json' }[name.split('.').pop()];
        try {
          return send(200, type, await readFile(join(tourDir, tourPath[1], name)), "'self'");
        } catch {
          throw new HttpError(404, 'Not found');
        }
      }
      if (request.method === 'GET' && STATIC[url.pathname]) {
        const [file, type] = STATIC[url.pathname];
        return send(200, type, await readFile(join(ROOT, file)));
      }
      const handler = routes[`${request.method} ${url.pathname}`];
      if (!handler) throw new HttpError(404, 'Not found');
      const body = request.method === 'POST' ? await readJson(request) : {};
      return send(200, 'application/json', JSON.stringify(await handler(body, url.searchParams)));
    } catch (error) {
      return send(error.status ?? 502, 'application/json', JSON.stringify({ error: error.message }));
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = readConfig();
  createApp({ config }).listen(config.port, '127.0.0.1', () => console.log(`DocXtractor Lab: http://127.0.0.1:${config.port}`));
}
