// Learning tab: see what DocXtractor has learned, remove one entry, send an invoice,
// "verify" it with a learn file and compare the learn tables before and after.
import { diffLearn } from './learning-diff.js';
import { waiting } from './wait.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const list = (value) => [value ?? []].flat();

export async function learningTab(view, { h, api, card, field, table, busy, code, download }) {
  const [options, config] = await Promise.all([api('/api/learn/options'), api('/api/config')]);
  const server = h('input', { value: config.dbServer });
  const user = h('input', { value: config.dbUser });
  const password = h('input', { type: 'password', placeholder: config.dbPasswordSet ? (config.mode === 'docker' ? 'set by the installation' : 'stored in .env') : '' });
  const database = h('input', { value: options.database });
  const vendor = h('select', {}, options.vendors.map((v) => h('option', { value: v.id }, v.label)));
  const number = h('input', { value: `LRN-${Date.now() % 1_000_000}` });
  const login = () => ({ server: server.value, user: user.value, password: password.value, database: database.value });
  const learned = h('div');
  const backups = h('div');
  const sendBox = h('div');
  const teachBox = h('div');
  const compareBox = h('div');
  // A "source" is the host and database that rows were read from. Every later write is tied
  // to it: if the target changed meanwhile, the server refuses.
  let run = null;

  const read = async (used) => {
    const data = await api('/api/learn/list', used);
    return { login: used, hostId: data.hostId, entries: list(data.entries) };
  };
  const describe = (source) => `host ${source.hostId}, SQL Server ${source.login.server}, database ${source.login.database}`;
  const columns = ['Table', 'Document class', 'Learn key', 'Layout', 'Last change', 'Bytes'];
  const cells = (e) => [e.table, e.docClass, e.key, e.layout, e.time, e.bytes];

  const showLearned = () => busy(learned, async () => {
    const source = await read(login());
    learned.replaceChildren(h('p', { class: 'hint' }, `Read from ${describe(source)}.`), source.entries.length
      ? table([...columns, ''], source.entries.map((e) => [...cells(e),
        e.key === '$Default' ? 'shared by all vendors' : h('button', { onclick: () => forget(source, e) }, 'Forget this key')]))
      : h('p', { class: 'hint' }, 'Nothing is learned in this database yet.'));
    await showBackups(source);
  });

  const showBackups = async (source) => {
    const saved = list((await api('/api/learn/backups')).backups);
    backups.replaceChildren(saved.length ? h('details', {}, h('summary', {}, `Backups of forgotten keys (${saved.length})`),
      table(['File in runtime/learn-backups', 'Learn key', 'SQL Server', 'Database', 'Host', ''],
        saved.map((b) => [b.name, b.key, b.server, b.database, b.hostId, h('button', { onclick: () => restore(source, b) }, 'Restore')]))) : '');
  };

  async function forget(source, entry) {
    if (!window.confirm(`Delete everything learned for key "${entry.key}" (${entry.docClass})?\n${describe(source)}\nA backup is saved first.`)) return;
    await busy(learned, async () => {
      const result = await api('/api/learn/forget', { ...source.login, docClass: entry.docClass, key: entry.key, confirm: 'FORGET', hostId: source.hostId });
      await showLearned();
      learned.prepend(h('p', { class: 'ok' }, `Deleted ${result.deleted} rows. Backup: ${result.backup}`));
    });
  }

  async function restore(source, backup) {
    if (!window.confirm(`Restore key "${backup.key}" into database ${backup.database} on ${backup.server}?\nHost: ${source.hostId}`)) return;
    await busy(learned, async () => {
      await api('/api/learn/restore', { ...source.login, backup: backup.name, confirm: 'RESTORE', hostId: source.hostId });
      await showLearned();
    });
  }

  const send = () => busy(sendBox, async () => {
    run = null;
    const baseline = await read(login());
    teachBox.replaceChildren();
    compareBox.replaceChildren();
    const request = { vendor: vendor.value, number: number.value, seed: Number(number.value.replace(/\D/g, '')) || 1 };
    const sample = await api('/api/learn/invoice', request);
    const sent = await api('/api/elo/send', { name: sample.name, base64: sample.base64, docType: 'INCOMING' });
    const progress = waiting(h, `Sent as ELO object ${sent.containerId}. Waiting for DX_STATUS`);
    sendBox.replaceChildren(progress);
    let object;
    for (let i = 0; i < 60; i += 1) {
      object = await api(`/api/elo/object?id=${encodeURIComponent(sent.containerId)}`);
      if (/^done$|kann nicht/i.test(object.fields.DX_STATUS ?? '')) break;
      await sleep(5000);
    }
    const mine = { baseline, request, guid: object.guid };
    run = mine;
    const printed = new Map(list(sample.fields).map((f) => [f.name, f.value]));
    const names = [...printed.keys()];
    const wrong = names.map((n) => comparable(n, object.fields[n]) !== comparable(n, printed.get(n)));
    sendBox.replaceChildren(
      h('p', {}, `DX_STATUS: ${object.fields.DX_STATUS ?? 'no answer'} · container ${sent.containerId} · GUID `, h('code', {}, object.guid)),
      h('button', { onclick: () => download(sample.name, Uint8Array.from(atob(sample.base64), (c) => c.charCodeAt(0))) }, 'Download the invoice'),
      table(['ELO field', 'Correct value', 'Read by DocXtractor'], names.map((n) => [n, printed.get(n), object.fields[n] ?? '(empty)']), (i) => (wrong[i] ? 'differs' : '')));
    showTeach(mine, names, printed);
  });

  function showTeach(mine, names, printed) {
    const inputs = new Map(names.map((n) => [n, h('input', { value: printed.get(n) })]));
    const status = h('div');
    const teach = () => busy(status, async () => {
      const used = mine.baseline.login;
      const before = await read(used);
      const written = await api('/api/learn/teach', { ...mine.request, guid: mine.guid, hostId: mine.baseline.hostId, fields: names.map((name) => ({ name, value: inputs.get(name).value })) });
      const note = waiting(h, `Learn file written to ${written.file}. Waiting for the AutoVerifier`);
      status.replaceChildren(note, h('details', {}, h('summary', {}, 'Learn file'), code(written.xml, 'xml')));
      let state;
      for (let i = 0; i < 36; i += 1) {
        await sleep(5000);
        state = await api('/api/learn/state', { ...used, guid: mine.guid });
        if (!list(state.files).some((f) => f.endsWith('.xml'))) break;
      }
      const leftover = list(state.files);
      note.stop();
      note.textContent = leftover.length ? `The AutoVerifier left: ${leftover.join(', ')} (see the Logs tab)` : 'The AutoVerifier consumed the learn file.';
      note.className = leftover.length ? 'bad' : 'ok';
      await sleep(5000); // the LearnModule runs after the verification
      showCompare(before, await read(used));
      await showLearned();
    });
    teachBox.replaceChildren(
      h('p', { class: 'hint' }, 'These values are written into the learn file. Change them to teach something else.'),
      h('div', { class: 'row' }, names.map((n) => field(n, inputs.get(n)))),
      h('p', {}, h('button', { class: 'primary', onclick: teach }, 'Teach (write the learn file)')), status);
  }

  function showCompare(before, after) {
    if (before.hostId !== after.hostId) throw new Error(`The target changed from ${before.hostId} to ${after.hostId}; send the invoice again.`);
    const changes = diffLearn(before.entries, after.entries);
    const name = before.login.database;
    compareBox.replaceChildren(h('p', { class: 'hint' }, `Compared on ${describe(after)}.`),
      changes.length ? table(['Change', ...columns], changes.map((c) => [c.change, ...cells(c)]))
        : h('p', { class: 'warn' }, 'No difference in the learn tables.'),
      h('h3', {}, 'Check it yourself in SQL Server'),
      code(`SELECT DOC_CLASS, LEARN_KEY, LAYOUT_NO, TIME_STAMP FROM ${name}.dbo.SF_LEARN_SAMPLES ORDER BY TIME_STAMP DESC;\nSELECT DOC_CLASS, LEARN_KEY, LAYOUT_NO, TIME_STAMP FROM ${name}.dbo.SF_LEARN_RULES ORDER BY TIME_STAMP DESC;`, 'sql'),
      h('p', { class: 'hint' }, 'The learn key is <recipient number>_<vendor number>; $Default is shared. Send another invoice of the same vendor (step 3) to see whether the extraction changes: a new row proves that data was stored, not that the next result improves.'));
  }

  const compareNow = () => busy(compareBox, async () => {
    if (!run) throw new Error('Send an invoice first: step 3 takes the snapshot to compare with.');
    showCompare(run.baseline, await read(run.baseline.login));
  });

  view.append(
    card('How to test learning', h('ol', {},
      ['Show what is learned.', 'Optional: forget the key of the test vendor, so that you start without it.', 'Send an invoice through ELO (Invoice4Datev) and see what DocXtractor reads.', 'Teach the correct values with a learn file, as ELO does after the formal check.', 'Compare the learn tables before and after.'].map((text) => h('li', {}, text))),
      h('p', { class: 'warn' }, 'Use a test system only. Steps 2 and 4 change the DocXtractor database. Every invoice counts against the license page limit.')),
    card('1. What is learned · 2. Forget a key',
      h('div', { class: 'row' }, field('Server', server), field('User', user), field('Password', password), field('Database', database), h('button', { class: 'primary', onclick: showLearned }, 'Show learned data')),
      learned, backups),
    card('3. Send an invoice', h('div', { class: 'row' }, field('Test vendor', vendor), field('Invoice number (change it for every run)', number), h('button', { class: 'primary', onclick: send }, 'Send through ELO')), sendBox),
    card('4. Teach the correct values', teachBox),
    card('5. Before and after', h('button', { onclick: compareNow }, 'Compare with the state before step 3'), compareBox));
}

// ELO stores amounts and dates in its own format.
function comparable(name, value) {
  const text = String(value ?? '').trim();
  return /AMOUNT/.test(name) ? String(Number(text.replace(',', '.'))) : text.toUpperCase().replaceAll(' ', '');
}
