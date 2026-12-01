// Connection helpers: local credential hints and validation of what the browser may ask for.
import fs from 'node:fs';

// Hints live in a git-ignored local file, never in the source. Entry: { match, user, password, eloUser?, eloPassword? }.
export function loadHints(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    // The Windows account may be given at the top or under "windows".
    return (Array.isArray(parsed) ? parsed : [])
      .filter((h) => h && typeof h.match === 'string' && h.match)
      .map((h) => ({ ...h, user: h.user ?? h.windows?.user, password: h.password ?? h.windows?.password }))
      .filter((h) => typeof h.user === 'string' && typeof h.password === 'string');
  } catch {
    return [];
  }
}

export function suggestFor(name, hints) {
  const lower = String(name ?? '').toLowerCase();
  if (!lower) return null;
  // The most specific hint (the longest match) wins when several apply.
  return hints.filter((h) => lower.includes(h.match.toLowerCase())).sort((a, b) => b.match.length - a.match.length)[0] ?? null;
}

// Plain drive paths only: no UNC shares, no relative parts, no characters Windows rejects.
export function validBrowsePath(path) {
  if (path === '') return true;
  const text = String(path);
  if (text.length > 260 || !/^[A-Za-z]:\\/.test(text)) return false;
  if (/[<>"|?*\u0000-\u001f]/.test(text.slice(2))) return false;
  return !text.split('\\').includes('..');
}

export const validVmName = (name) => /^[\p{L}\p{N} _.()-]{1,100}$/u.test(String(name));

// An address a machine may report for itself: not the loopback, "this host", link-local or multicast ranges,
// so that a machine cannot make this computer call services that are not its own.
export function usableAddress(address) {
  const text = String(address);
  const parts = text.split('.').map(Number);
  if (!/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(text) || parts.some((n) => n > 255)) return false;
  // Machines of this lab sit in a private network: a public address is never called or given an account.
  return parts[0] === 10 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168);
}

const MAX_LINKS = 30;
const SAFE_NAME = /^[\w.-]{1,60}$/;
const isPort = (value) => Number.isInteger(Number(value)) && Number(value) > 0 && Number(value) < 65536 && /^\d+$/.test(String(value));

// Web addresses of the ELO and DocXtractor services found on a machine. Everything comes from the
// probe, so each part is checked: a name or port from a foreign file must never steer a request elsewhere.
export function buildLinks({ type, addresses = [], elo = {}, docx = {} }) {
  const host = type === 'local' ? 'localhost' : addresses.map(String).find(usableAddress);
  if (!host) return { links: [], installed: [] };
  const links = [];
  const add = (name, base, path, secure) => links.push({ name, url: `${base}${path}`, ...(secure ? { secure: true } : {}) });
  for (const endpoint of list(elo.endpoints)) {
    const useHttp = isPort(endpoint.http);
    if (!useHttp && !isPort(endpoint.https)) continue;
    const base = `${useHttp ? 'http' : 'https'}://${host}:${useHttp ? endpoint.http : endpoint.https}`;
    for (const app of list(endpoint.webapps).filter((a) => SAFE_NAME.test(a))) {
      if (/^ix-/.test(app)) add(`ELO WebClient (${app})`, base, `/${app}/plugin/de.elo.ix.plugin.proxy/web/`, !useHttp);
      else if (app === 'AdminConsole') add('ELO AdminConsole', base, '/AdminConsole/', !useHttp);
      else if (/^as-/.test(app)) add(`ELO Automation Services (${app})`, base, `/${app}/`, !useHttp);
      else if (app === 'flows') add('ELO Flows', base, '/flows/', !useHttp);
      else if (app === 'jobportal') add('ELO Job portal', base, '/jobportal/', !useHttp);
    }
  }
  for (const web of list(docx.web)) {
    if (!isPort(web.port)) continue;
    const subsystem = /^shell2http_(\w+)$/.exec(String(web.process))?.[1];
    if (subsystem) add(`DocXtractor ERP Datatransfer (${subsystem})`, `http://${host}:${web.port}`, '/');
  }
  // Web clients that are installed but have no web server answering: shown, without a link.
  // Web clients that IIS answers for: a link, and the task selection page for the Verifier.
  const answering = new Set();
  for (const client of list(docx.webClients)) {
    if (!SAFE_NAME.test(client.name) || !isPort(client.port)) continue;
    answering.add(client.name);
    const port = Number(client.port) === 80 ? '' : `:${client.port}`;
    const page = client.name === 'Verifier' ? '#/TaskSelection' : '';
    add(`DocXtractor Web ${client.name}`, `http://${host}${port}`, `/smartFIX/Clients/${client.name}/${page}`);
  }
  const installed = [
    ...list(docx.clients).filter((c) => SAFE_NAME.test(c) && !answering.has(c)).sort().map((c) => ({ name: `DocXtractor Web ${c}`, note: 'installed in System\\www; no web server of DocXtractor is listening' })),
    ...(docx.workbench ? [{ name: 'DocXtractor SPL Workbench', note: 'installed in System\\www; no web server of DocXtractor is listening' }] : []),
  ];
  return { links: links.slice(0, MAX_LINKS), installed };
}

// A link is available when anything answers on it (even a login page). https needs a trusted
// certificate that this program cannot assume, so it is left unchecked.
export async function checkLinks(links, fetchImpl = fetch, timeoutMs = 3000) {
  return Promise.all(links.map(async (link) => {
    if (link.secure) return { ...link, reachable: null };
    try {
      const response = await fetchImpl(link.url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      // Only the status matters: the body is never read.
      await response.body?.cancel?.().catch(() => {});
      return { ...link, reachable: true, status: response.status };
    } catch {
      return { ...link, reachable: false };
    }
  }));
}

function list(value) { return Array.isArray(value) ? value : []; }

// The administrative-share path of a folder on another machine: C:\a\b on 10.0.0.5 is \10.0.0.5\C$\a\b.
export function uncFor(address, drivePath) {
  const text = String(drivePath);
  const bs = String.fromCharCode(92);
  if (!usableAddress(address) || !validBrowsePath(text) || text.length < 3) return null;
  const rest = text.slice(3);
  return `${bs}${bs}${address}${bs}${text[0].toUpperCase()}$${rest ? bs + rest : ''}`;
}
