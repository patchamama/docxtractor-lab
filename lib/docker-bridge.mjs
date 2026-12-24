// The DocXtractor host of a Docker installation: the actions that ps/actions run on Windows, done in Node.
// The Exchange directory is handled by the simulator in a persistent folder; SQL Server is a real one.
import { mkdir, readFile, rename, writeFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { connect as tcpConnect } from 'node:net';
import { createSimulatorBridge, SIM_SUBSYSTEMS } from './simulator.mjs';
import { createSql } from './sql.mjs';
import { storeLearned, recordStack, seedDemo, SUBSYSTEM_DB } from './sql-demo.mjs';
import { GUID } from './learning.mjs';

export const webLinks = ({ eloUrl, eloPublicUrl }) => {
  if (!eloPublicUrl) return [];
  const repository = /\/([^/]+)\/ix\/?$/.exec(eloUrl)?.[1] ?? 'repository';
  const web = `${eloPublicUrl.replace(/\/+$/, '')}/${repository}/plugin/de.elo.ix.plugin.proxy`;
  return [{ name: 'ELO Web Client', url: `${web}/web/` }, { name: 'ELO Admin Console', url: `${web}/ac/` }];
};

// A service that does not speak HTTP, such as SQL Server: an open port is enough.
const openPort = ({ hostname, port }) => new Promise((done, failed) => {
  const socket = tcpConnect({ host: hostname, port: Number(port) });
  socket.setTimeout(3000, () => socket.destroy(new Error('timeout')));
  socket.on('connect', () => { socket.end(); done(); });
  socket.on('error', failed);
  socket.on('close', () => failed(new Error('closed')));
});

export function createDockerBridge({ config, settings, documentType, fetchImpl = fetch, sql = createSql(), delayMs = 700 }) {
  const root = config.dxRoot;
  const login = { server: config.dbServer, user: config.dbUser, password: config.dbPassword };
  const hasSql = Boolean(login.user && login.password);
  const events = [];
  const note = (error) => events.unshift({ time: new Date().toISOString().slice(0, 19), level: 'Error', text: error.message });
  const exchange = createSimulatorBridge(root, {
    settings, documentType, delayMs,
    onStack: hasSql ? (stack) => recordStack(sql, login, stack).catch(note) : undefined,
  });
  let seeded = null;
  // The demo databases are created on first use; a failed attempt is retried on the next one.
  const seed = () => {
    if (!hasSql || !config.dbSeed) return Promise.resolve();
    seeded ??= seedDemo(sql, login).catch((error) => { seeded = null; note(error); });
    return seeded;
  };

  // Any answer, also "sign in first", means the service is up.
  const reach = async ([name, url]) => {
    try {
      if (url.startsWith('tcp:')) await openPort(new URL(url));
      else await fetchImpl(url, { signal: AbortSignal.timeout(3000), redirect: 'manual' });
      return { name, status: 'Running' };
    } catch {
      return { name, status: 'Not reachable' };
    }
  };
  const services = async () => [
    { name: 'smartFIX CoordinatorKernel', status: 'Running' },
    ...(await Promise.all(config.services.map(reach))),
  ];

  const verifierFolder = (subsystem) => {
    if (!SIM_SUBSYSTEMS.includes(subsystem)) throw new Error(`Subsystem '${subsystem}' has no AutoVerifier folder`);
    return join(root, subsystem, 'AutoVerifier');
  };

  // The AutoVerifier of the real system consumes the learn file a little later.
  async function consume(file) {
    try {
      const xml = await readFile(file, 'latin1');
      const fields = [...xml.matchAll(/<FIELD NAME="([^"]*)" VALUE="([^"]*)"/g)].map(([, name, value]) => ({ name, value }));
      await storeLearned(sql, login, { database: SUBSYSTEM_DB.Invoice4Datev, fields });
      await unlink(file);
    } catch (error) {
      note(error);
    }
  }

  async function learn({ mode, subsystem, guid, base64, ...rest }) {
    if (mode === 'teach') {
      if (!GUID.test(String(guid))) throw new Error('Invalid GUID');
      const folder = verifierFolder(subsystem);
      await mkdir(folder, { recursive: true });
      const temp = join(folder, `${guid}.tmp`);
      const file = join(folder, `${guid}.xml`);
      await writeFile(temp, Buffer.from(base64, 'base64'));
      await rename(temp, file);
      await seed();
      setTimeout(() => consume(file), delayMs);
      return { file };
    }
    await seed();
    if (mode === 'state') {
      const files = (await readdir(verifierFolder(subsystem)).catch(() => [])).filter((n) => n.startsWith(guid));
      return { files, ...(await sql.learn({ ...rest, mode: 'stacks', guid })) };
    }
    return sql.learn({ ...rest, mode });
  }

  const licenseDirectory = join(root, 'System', 'Config', 'License');
  const unavailable = (what) => () => { throw new Error(`${what} needs a DocXtractor on Windows: choose it in the Connection tab`); };
  const actions = {
    status: async () => {
      const simulated = await exchange.run('status');
      return { ...simulated, computer: 'Docker', services: await services() };
    },
    logs: async (args) => ({ ...(await exchange.run('logs', args)), events: events.slice(0, 40) }),
    db: async (args) => { await seed(); return sql.browse(args); },
    learn,
    probe: async () => {
      await mkdir(join(root, 'Invoice', 'Exchange'), { recursive: true });
      await seed();
      const all = await services();
      return {
        computer: 'Docker',
        installs: [{ path: root, subsystems: SIM_SUBSYSTEMS, coordinator: 'Simulated in Node' }],
        elo: { services: all.filter((s) => s.name.startsWith('ELO-')), addresses: [], ixRepositories: [] },
        links: webLinks(config), installedWeb: [],
      };
    },
    license: async ({ mode }) => (mode === 'current'
      ? { directory: `${licenseDirectory} (no DocXtractor license is needed by the simulation)`, licenses: [] }
      : unavailable('Checking and installing licenses')()),
    restart: unavailable('Restarting the DocXtractor services'),
    'restart-elo': () => { throw new Error('The lab container cannot restart other containers: run ./elo.sh rerun tr2 (or server)'); },
    browse: unavailable('Browsing Windows drives'),
    'open-folder': () => { throw new Error(`There is no file explorer in the container. The folder is ${root} (volume of the lab)`); },
    'abbyy-convert': unavailable('The ABBYY engine'),
    discover: async () => ({ targets: [{ type: 'docker', name: 'Docker', state: 'Running' }], hyperVError: '' }),
  };

  return {
    seed,
    processPending: exchange.processPending,
    run(action, args = {}) {
      return (actions[action] ?? ((a) => exchange.run(action, a)))(args);
    },
    stop() {},
  };
}
