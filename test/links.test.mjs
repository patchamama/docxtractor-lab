import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLinks, checkLinks } from '../lib/connection.mjs';
import { pickAutomatic } from '../public/connection-pick.js';

const PROBE = {
  addresses: ['10.0.0.5'],
  elo: {
    endpoints: [
      { service: 'ELO-SRV01-1', http: 9090, https: 9093, webapps: ['ix-Contelo', 'web-Contelo', 'ROOT'] },
      { service: 'ELO-SRV01-3', http: 9070, https: 9073, webapps: ['AdminConsole', 'as-Contelo', 'flows', 'jobportal', 'registry'] },
    ],
  },
  docx: { clients: ['Coordinator', 'Verifier'], workbench: true, web: [{ process: 'shell2http_Invoice', port: 6060 }] },
};

test('the web addresses of a machine come from what was found on it', () => {
  const { links, installed } = buildLinks({ type: 'vm', ...PROBE });
  const byName = Object.fromEntries(links.map((l) => [l.name, l.url]));
  assert.equal(byName['ELO WebClient (ix-Contelo)'], 'http://10.0.0.5:9090/ix-Contelo/plugin/de.elo.ix.plugin.proxy/web/');
  assert.equal(byName['ELO AdminConsole'], 'http://10.0.0.5:9070/AdminConsole/');
  assert.equal(byName['ELO Automation Services (as-Contelo)'], 'http://10.0.0.5:9070/as-Contelo/');
  assert.equal(byName['ELO Flows'], 'http://10.0.0.5:9070/flows/');
  assert.equal(byName['DocXtractor ERP Datatransfer (Invoice)'], 'http://10.0.0.5:6060/');
  assert.equal(links.some((l) => /registry|web-Contelo|ROOT/.test(l.url)), false);
  assert.deepEqual(installed.map((i) => i.name), ['DocXtractor Web Coordinator', 'DocXtractor Web Verifier', 'DocXtractor SPL Workbench']);
});

test('on this computer the addresses use localhost', () => {
  const { links } = buildLinks({ type: 'local', ...PROBE, addresses: [] });
  assert.ok(links.length > 0);
  assert.ok(links.every((l) => l.url.startsWith('http://localhost:')));
});

test('only the https port is used when there is no http port, and such a link is marked', () => {
  const { links } = buildLinks({ type: 'vm', addresses: ['10.0.0.5'], elo: { endpoints: [{ service: 's', https: 9073, webapps: ['AdminConsole'] }] }, docx: {} });
  assert.equal(links[0].url, 'https://10.0.0.5:9073/AdminConsole/');
  assert.equal(links[0].secure, true);
});

test('values that could redirect a request are dropped', () => {
  const hostile = buildLinks({ type: 'vm', addresses: ['1.2.3.4/evil', 'evil.test', '10.0.0.5'], elo: { endpoints: [{ service: 's', http: '80/x', webapps: ['AdminConsole'] }, { service: 't', http: 9070, webapps: ['../AdminConsole', 'flows'] }] }, docx: { web: [{ process: 'x y', port: 'abc' }] } });
  assert.deepEqual(hostile.links.map((l) => l.url), ['http://10.0.0.5:9070/flows/']);
  assert.deepEqual(buildLinks({ type: 'vm', addresses: ['evil.test'], elo: PROBE.elo, docx: PROBE.docx }).links, []);
});

test('a link is available when anything answers, and https is not checked', async () => {
  const links = [{ name: 'a', url: 'http://h:1/' }, { name: 'b', url: 'http://h:2/' }, { name: 'c', url: 'https://h:3/', secure: true }];
  const fetchImpl = async (url) => { if (url.includes(':2')) throw new Error('refused'); return { status: url.includes(':1') ? 401 : 200 }; };
  const checked = await checkLinks(links, fetchImpl);
  assert.deepEqual(checked.map((l) => [l.name, l.reachable]), [['a', true], ['b', false], ['c', null]]);
  assert.equal(checked[0].status, 401);
});

test('a single machine with DocXtractor, or a single one with Textreader and ELO, is chosen automatically', () => {
  const scans = [
    { key: 'local', installs: 0, textreader: false, ixRepositories: 0 },
    { key: 'vm:A', installs: 1, textreader: true, ixRepositories: 1 },
    { key: 'vm:B', installs: 0, textreader: false, ixRepositories: 0 },
  ];
  assert.deepEqual(pickAutomatic(scans), { dx: 'vm:A', elo: 'vm:A' });
  assert.deepEqual(pickAutomatic([...scans, { key: 'vm:C', installs: 2, textreader: true, ixRepositories: 1 }]), { dx: null, elo: null });
  assert.deepEqual(pickAutomatic([{ key: 'x', installs: 1, textreader: false, ixRepositories: 1 }]), { dx: 'x', elo: null });
  assert.deepEqual(pickAutomatic([]), { dx: null, elo: null });
});

test('addresses that point at the host itself or at link-local services are not used', () => {
  for (const address of ['127.0.0.1', '169.254.169.254', '0.0.0.0', '224.0.0.1', '255.255.255.255']) {
    assert.deepEqual(buildLinks({ type: 'vm', addresses: [address], elo: PROBE.elo, docx: PROBE.docx }).links, [], address);
  }
  assert.ok(buildLinks({ type: 'vm', addresses: ['169.254.1.1', '192.168.1.20'], elo: PROBE.elo, docx: {} }).links[0].url.includes('192.168.1.20'));
});

test('a machine cannot produce an endless list of links', () => {
  const many = { type: 'vm', addresses: ['10.0.0.5'], elo: { endpoints: Array.from({ length: 50 }, (_, i) => ({ http: 9000 + i, webapps: ['AdminConsole'] })) }, docx: {} };
  assert.equal(buildLinks(many).links.length, 30);
});

test('only addresses of a private network are used, for links and for shares', () => {
  for (const address of ['8.8.8.8', '203.0.113.9', '172.32.0.1', '11.0.0.1']) {
    assert.deepEqual(buildLinks({ type: 'vm', addresses: [address], elo: PROBE.elo, docx: PROBE.docx }).links, [], address);
  }
  for (const address of ['10.1.2.3', '172.16.0.5', '172.31.255.1', '192.168.0.9']) {
    assert.ok(buildLinks({ type: 'vm', addresses: [address], elo: PROBE.elo, docx: {} }).links.length > 0, address);
  }
});
