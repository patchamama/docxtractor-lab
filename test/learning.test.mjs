import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { learningInvoice, learnFields, buildLearnXml, diffLearn, LEARN_VENDORS } from '../lib/learning.mjs';
import { createApp } from '../server.mjs';
import { readConfig } from '../lib/config.mjs';

const GUID = '(40C60259-F66F-5BE3-B8C3-D2001257D780)';

test('the learn file carries the container GUID, ELO field names, positions and escaped values', () => {
  const invoice = learningInvoice({ vendor: 'academy', number: 'EA-1', seed: 1 });
  const xml = buildLearnXml(GUID, learnFields(invoice, { vendorNo: '7000501', recipientNo: '55004', vendorName: 'A & "B"' }));
  assert.ok(xml.includes(`<DOC GUID="${GUID}" >`));
  assert.match(xml, /<FIELD NAME="VENDOR_NO" VALUE="7000501"\/>/);
  assert.match(xml, /<FIELD NAME="COMPANY_CODE" VALUE="55004"\/>/);
  assert.match(xml, /<FIELD NAME="ACCOUNTING_NUMBER" VALUE="EA-1" Y="\d+" X="\d+" HEIGHT="\d+" WIDTH="\d+"\/>/);
  assert.match(xml, /VALUE="A &amp; &quot;B&quot;"/);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="ISO-8859-1" ?>'));
});

test('a GUID that could leave the AutoVerifier folder is refused', () => {
  for (const guid of ['', '..\\..\\x', `${GUID}\\x`, 'abc']) assert.throws(() => buildLearnXml(guid, []), /GUID/);
});

test('every learning vendor produces a distinct invoice for the demo recipient', () => {
  for (const vendor of Object.keys(LEARN_VENDORS)) {
    const first = learningInvoice({ vendor, number: 'N-1', seed: 1 });
    const second = learningInvoice({ vendor, number: 'N-2', seed: 2 });
    assert.equal(first.recipient.name, 'Testholz GmbH');
    assert.notDeepEqual(first.items, second.items);
  }
});

test('diffLearn reports added, changed and removed entries', () => {
  const row = (key, bytes, time = 't1') => ({ table: 'SF_LEARN_RULES', docClass: 'C', key, layout: 1, time, bytes });
  const diff = diffLearn([row('a', 1), row('b', 2), row('c', 3)], [row('a', 1), row('b', 9, 't2'), row('d', 4)]);
  assert.deepEqual(diff.map((d) => [d.change, d.key]), [['changed', 'b'], ['added', 'd'], ['removed', 'c']]);
});

async function lab(bridge, run) {
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-backup-'));
  const server = createApp({ config: readConfig({}), bridge, elo: {}, learnBackupDir: backupDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const post = async (route, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  try {
    await run(post, backupDir);
  } finally {
    server.close();
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
}

function fakeBridge(calls, backupDir = () => '') {
  return {
    async run(_action, args) {
      calls.push({ mode: args.mode, backups: backupDir() ? fs.readdirSync(backupDir()).length : 0 });
      if (args.mode === 'export') return { rows: [{ table: 'SF_LEARN_RULES', docClass: 'C', key: args.key }] };
      return { done: true, deleted: 1 };
    },
  };
}

const HOST = 'local:local:C:\\DocXtractorII_6';

test('forgetting a key needs confirmation, the current host and a specific key', async () => {
  const calls = [];
  await lab(fakeBridge(calls), async (post) => {
    const base = { database: 'DocXtractor_DB', docClass: 'C', key: 'k', hostId: HOST, confirm: 'FORGET' };
    assert.equal((await post('/api/learn/forget', { ...base, confirm: '' })).status, 400);
    assert.equal((await post('/api/learn/forget', { ...base, hostId: 'vm:other:x' })).status, 409);
    assert.equal((await post('/api/learn/forget', { ...base, key: '$Default' })).status, 400);
    assert.equal((await post('/api/learn/forget', { ...base, key: '' })).status, 400);
  });
  assert.deepEqual(calls, []);
});

test('the backup is on disk before anything is deleted', async () => {
  const calls = [];
  let dir = '';
  await lab(fakeBridge(calls, () => dir), async (post, backupDir) => {
    dir = backupDir;
    const result = await post('/api/learn/forget', { database: 'DocXtractor_DB', docClass: 'C', key: 'k', hostId: HOST, confirm: 'FORGET' });
    assert.equal(result.status, 200);
    assert.equal(JSON.parse(fs.readFileSync(path.join(backupDir, result.data.backup), 'utf8')).rows.length, 1);
  });
  assert.deepEqual(calls, [{ mode: 'export', backups: 0 }, { mode: 'forget', backups: 1 }]);
});

test('restore only accepts a backup file of the lab', async () => {
  const calls = [];
  await lab(fakeBridge(calls), async (post) => {
    assert.equal((await post('/api/learn/restore', { backup: '../../.env', hostId: HOST, confirm: 'RESTORE' })).status, 400);
  });
  assert.deepEqual(calls, []);
});

test('spelling variants of $Default are refused', async () => {
  const calls = [];
  await lab(fakeBridge(calls), async (post) => {
    for (const key of ['$default', '$DEFAULT ', ' $Default']) {
      assert.equal((await post('/api/learn/forget', { database: 'DocXtractor_DB', docClass: 'C', key, hostId: HOST, confirm: 'FORGET' })).status, 400, key);
    }
  });
  assert.deepEqual(calls, []);
});

test('the list says which host it came from, so later writes can be tied to it', async () => {
  await lab({ async run() { return { entries: [] }; } }, async (post) => {
    assert.equal((await post('/api/learn/list', { database: 'DocXtractor_DB' })).data.hostId, HOST);
  });
});

test('nothing is deleted if the target changes while the backup is taken', async () => {
  const modes = [];
  let post;
  const bridge = {
    async run(action, args) {
      if (action === 'discover') return {};
      if (action === 'browse') return { marker: true, path: args.path };
      modes.push(args.mode);
      await post('/api/target', { type: 'vm', name: 'other', dxRoot: 'D:\\Other' });
      return { rows: [{ table: 'SF_LEARN_RULES' }] };
    },
  };
  await lab(bridge, async (send) => {
    post = send;
    assert.equal((await post('/api/learn/forget', { database: 'DocXtractor_DB', docClass: 'C', key: 'k', hostId: HOST, confirm: 'FORGET' })).status, 409);
  });
  assert.deepEqual(modes, ['export']);
});

test('forget compares the saved rows again, and restore only goes to the server of the backup', async () => {
  const sent = [];
  const bridge = { async run(_action, args) { sent.push(args); return args.mode === 'export' ? { rows: [{ table: 'SF_LEARN_RULES', key: 'k' }] } : { done: true }; } };
  await lab(bridge, async (post) => {
    const gone = await post('/api/learn/forget', { server: 'A', database: 'DocXtractor_DB', docClass: 'C', key: 'k', hostId: HOST, confirm: 'FORGET' });
    assert.deepEqual(sent[1].rows, [{ table: 'SF_LEARN_RULES', key: 'k' }]);
    assert.equal((await post('/api/learn/restore', { server: 'B', backup: gone.data.backup, hostId: HOST, confirm: 'RESTORE' })).status, 409);
    assert.equal((await post('/api/learn/restore', { server: 'A', backup: gone.data.backup, hostId: HOST, confirm: 'RESTORE' })).status, 200);
  });
  assert.deepEqual(sent.map((a) => a.mode), ['export', 'forget', 'restore']);
});
