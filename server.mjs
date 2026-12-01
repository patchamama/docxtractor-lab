// DocXtractor Lab: local web server (127.0.0.1 only) over the PowerShell bridge and the ELO REST API.
import { createServer } from 'node:http';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { readConfig, publicConfig } from './lib/config.mjs';
import { createBridge } from './lib/vm.mjs';
import { planStacks, describeState } from './lib/stack.mjs';
import { readResults } from './lib/results.mjs';
import { sampleInvoices, randomInvoice, VENDORS } from './lib/invoice.mjs';
import { discoverIntegration } from './lib/discovery.mjs';
import { packageAs } from './lib/einvoice.mjs';
import { extract, buildPrompt, PROVIDERS, SCHEMAS } from './lib/extract.mjs';
import { createSimulatorBridge, createIxSimulator } from './lib/simulator.mjs';
import { llmSettingsFromEnv } from './lib/config.mjs';
import { createElo, sendViaIxImporter, readObject, findByMask, ocrLanguages, textreaderExtract } from './lib/elo.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const STATIC = {
  '/': ['public/index.html', 'text/html'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/markdown.js': ['public/markdown.js', 'text/javascript'],
  '/expect.js': ['public/expect.js', 'text/javascript'],
  '/viewer.js': ['public/viewer.js', 'text/javascript'],
  '/style.css': ['public/style.css', 'text/css'],
  '/vendor/mermaid.js': ['node_modules/mermaid/dist/mermaid.min.js', 'text/javascript'],
};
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

export function createApp({ config = readConfig(), bridge = createBridge(config), elo: realElo = createElo(config) } = {}) {
  let elo = realElo;
  // Simulator state: in-memory settings, started on first use.
  const envLlm = llmSettingsFromEnv();
  let llm = { ...envLlm };
  let documentType = 'invoice';
  let simulator = null;
  async function startSimulator() {
    if (!simulator) {
      const settings = () => llm;
      const ix = createIxSimulator({ settings });
      await new Promise((done) => ix.listen(0, '127.0.0.1', done));
      ix.unref();
      const url = `http://127.0.0.1:${ix.address().port}/ix-sim`;
      const dxSim = createSimulatorBridge(join(ROOT, 'runtime', 'simulator'), { settings, documentType: () => documentType });
      simulator = { bridge: dxSim, url, elo: createElo({ eloUrl: url, eloUser: 'simulator', eloPassword: 'simulator', eloParentId: '1' }) };
    }
    return simulator;
  }
  const publicLlm = () => ({ provider: llm.provider, model: llm.model, baseUrl: llm.baseUrl, keySet: Boolean(llm.apiKey), documentType });
  // A stored key only ever goes to the provider and base URL it was configured with.
  function mergeLlm(body) {
    const provider = body.provider || llm.provider;
    if (!PROVIDERS[provider]) throw new HttpError(400, 'Unknown provider');
    const baseUrl = String(body.baseUrl ?? '');
    if (baseUrl && !/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(baseUrl)) throw new HttpError(400, 'The base URL must use https, or http on this machine');
    const keep = [llm, envLlm].find((s) => s.provider === provider && s.baseUrl === baseUrl && s.apiKey);
    return { provider, model: String(body.model ?? ''), baseUrl, apiKey: body.apiKey || keep?.apiKey || '' };
  }
  let target = config.vmName ? { type: 'vm', name: config.vmName } : { type: 'local' };
  let dxRoot = config.dxRoot;
  const dx = (action, args = {}) => (target.type === 'simulator' ? simulator.bridge.run(action, args) : bridge.run(action, { ...args, dxRoot }, target));
  const hostId = () => `${target.type}:${target.name ?? 'local'}:${dxRoot}`;
  // Destructive actions must name the host the user looked at; another tab may have switched it.
  const assertSameHost = (body) => {
    if (body.hostId !== hostId()) throw new HttpError(409, `The selected host changed to ${hostId()}. Check again before continuing.`);
  };

  const routes = {
    'GET /api/config': async () => ({ ...publicConfig(config), target, dxRoot }),
    'GET /api/targets': async () => bridge.run('discover', { dxRoot }, { type: 'local' }),
    'POST /api/target': async (body) => {
      if (!['vm', 'local', 'simulator'].includes(body.type)) throw new HttpError(400, 'Unknown target type');
      if (body.type === 'simulator') {
        elo = (await startSimulator()).elo;
        target = { type: 'simulator', name: 'Simulator' };
        return { target, dxRoot, eloUrl: simulator.url };
      }
      elo = realElo;
      target = body.type === 'vm' ? { type: 'vm', name: String(body.name) } : { type: 'local' };
      if (body.dxRoot) dxRoot = String(body.dxRoot);
      return { target, dxRoot };
    },
    'GET /api/status': async () => dx('status'),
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
    // A password typed in the browser is used for this request only. The stored one is
    // only combined with the configured server and user.
    'POST /api/db': async (body) => {
      const server = body.server || config.dbServer;
      const user = body.user || config.dbUser;
      const stored = server === config.dbServer && user === config.dbUser ? config.dbPassword : '';
      return dx('db', {
        server, user, password: body.password || stored,
        database: body.database ?? '', table: body.table ?? '', limit: Number(body.limit) || 50,
      });
    },
    'POST /api/elo/send': async (body) => {
      const trace = [];
      return { ...(await sendViaIxImporter(elo, body, trace)), trace };
    },
    'GET /api/elo/object': async (_, query) => readObject(elo, query.get('id')),
    'GET /api/elo/queue': async (_, query) => ({ objects: await findByMask(elo, query.get('mask') || 'Beleg', 30) }),
    'POST /api/ocr': async (body) => {
      const trace = [];
      return { ...(await textreaderExtract(elo, body, trace)), trace };
    },
    'GET /api/ocr/languages': async () => ocrLanguages(elo),
    'GET /api/elo/integration': async () => discoverIntegration(elo),
    'GET /api/sim': async () => ({ ...publicLlm(), providers: PROVIDERS, documentTypes: Object.keys(SCHEMAS), running: Boolean(simulator), eloUrl: simulator?.url ?? '', active: target.type === 'simulator' }),
    'POST /api/sim/config': async (body) => {
      llm = mergeLlm(body);
      if (body.documentType && SCHEMAS[body.documentType]) documentType = body.documentType;
      return publicLlm();
    },
    'GET /api/sim/prompt': async (_, query) => ({ prompt: buildPrompt(SCHEMAS[query.get('type')] ? query.get('type') : 'invoice') }),
    'POST /api/sim/extract': async (body) => extract({ name: body.name, base64: body.base64 }, llm, { documentType }),
    'GET /api/doc': async (_, query) => {
      const lang = DOC_LANGUAGES.includes(query.get('lang')) ? query.get('lang') : 'en';
      return { lang, markdown: await readFile(join(ROOT, 'docs', `docxtractor.${lang}.md`), 'utf8') };
    },
  };

  return createServer(async (request, response) => {
    const send = (status, type, content) => {
      response.writeHead(status, {
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src blob:; frame-ancestors 'none'",
      });
      response.end(content);
    };
    try {
      assertLocalRequest(request.headers, request.socket.localPort);
      const url = new URL(request.url, 'http://localhost');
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
