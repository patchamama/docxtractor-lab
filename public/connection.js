// Connection wizard: 1 machine and credentials, 2 DocXtractor folder, 3 ELO and Textreader, 4 web applications.
import { pickAutomatic } from './connection-pick.js';
import { waiting } from './wait.js';

const list = (value) => [value ?? []].flat();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const keyOf = (m) => (m.type === 'local' ? 'local' : `vm:${m.name}`);

export function connectionCards({ h, api, card, field, table, busy, onSelected }) {
  const machines = h('div');
  const login = h('div');
  const inside = h('div');
  const folders = h('div');
  const eloBox = h('div');
  const linksBox = h('div');
  const summary = h('div');
  let machine = null; // { type, name, state, suggestedUser }
  let probe = null;
  let eloMachine = null; // the machine that holds ELO, when it is not the one with DocXtractor
  let eloProbe = null;
  let touched = false; // once the user clicks, nothing is chosen for them any more
  let autoDone = false;

  const same = (a, b) => a && b && a.type === b.type && a.name === b.name;
  const describe = (m) => (m.type === 'docker' ? 'this Docker installation' : m.type === 'local' ? `this computer (${m.name})` : `the VM ${m.name}`);

  // ---------------------------------------------------------------- 1. Machine
  async function loadMachines() {
    await busy(machines, async () => {
      const data = await api('/api/targets');
      const rows = list(data.targets);
      if (!machine) machine = rows.find((t) => t.selected && t.state === 'Running') ?? null;
      machines.replaceChildren(
        table(['', 'Machine', 'Type', 'State', 'Power'], rows.map((t) => [
          h('input', { type: 'radio', name: 'machine', checked: same(machine, t), disabled: t.state !== 'Running', onchange: () => choose(t) }),
          t.selected ? h('b', {}, `${t.name} (in use)`) : t.name,
          { local: 'this computer', docker: 'Docker containers', vm: 'Hyper-V VM' }[t.type],
          h('span', { class: t.state === 'Running' ? 'ok' : 'warn' }, t.state),
          t.type === 'vm' ? power(t) : '',
        ])),
        ...(data.hyperVError ? [h('p', { class: 'warn' }, `Hyper-V: ${data.hyperVError}`)] : []),
        h('p', { class: 'hint' }, `Read at ${new Date().toLocaleTimeString()}: ${rows.length} machine${rows.length === 1 ? '' : 's'}, ${rows.filter((t) => t.state === 'Running').length} running.`));
      if (machine && !probe) showLogin(rows.find((t) => same(t, machine)) ?? machine);
      if (!autoDone) { autoDone = true; autoScan(rows); }
    }, 'Listing this computer and the Hyper-V VMs...');
  }

  // Forgets what was read before, so that a VM started or changed meanwhile is looked into again.
  function refresh() {
    touched = false;
    autoDone = false;
    machine = probe = eloMachine = eloProbe = null;
    for (const box of [login, inside, folders, eloBox]) box.replaceChildren();
    showLinks();
    summarize().catch(() => {});
    loadMachines();
  }

  function power(t) {
    const run = async (op) => {
      touched = true;
      const word = op === 'stop' ? 'shut down' : 'start';
      const warning = op === 'stop' ? '\nWhatever runs inside is interrupted (a graceful shutdown, never a forced one).' : '\nIt needs free memory on this computer.';
      if (!window.confirm(`${word[0].toUpperCase()}${word.slice(1)} the VM "${t.name}"?${warning}`)) return;
      machines.replaceChildren(waiting(h, `${op === 'stop' ? 'Shutting down' : 'Starting'} ${t.name}; this can take a few minutes`));
      try {
        await api('/api/vm/power', { name: t.name, op, confirm: 'POWER' });
        if (op === 'stop' && same(machine, t)) { machine = null; probe = null; login.replaceChildren(); inside.replaceChildren(); folders.replaceChildren(); }
        if (op === 'stop' && same(eloMachine, t)) { eloMachine = null; eloProbe = null; eloBox.replaceChildren(); }
        if (op === 'stop') showLinks();
        if (op === 'start') await sleep(20_000); // the guest needs time before PowerShell Direct answers
      } catch (error) {
        machines.append(h('p', { class: 'bad' }, `Error: ${error.message}`));
        return;
      }
      loadMachines();
    };
    return t.state === 'Running'
      ? h('button', { onclick: () => run('stop') }, 'Shut down')
      : h('button', { onclick: () => run('start') }, 'Start');
  }

  function choose(t) {
    touched = true;
    machine = t;
    probe = null;
    inside.replaceChildren();
    folders.replaceChildren();
    showLinks();
    showLogin(t);
  }

  function showLogin(t) {
    if (t.type !== 'vm') {
      login.replaceChildren(h('p', { class: 'hint' }, t.type === 'docker' ? 'The containers of this installation need no password here: it was set by the installer.' : 'This computer needs no password.'),
        h('button', { class: 'primary', onclick: () => look({}) }, 'Look for DocXtractor and ELO here'));
      return;
    }
    const user = h('input', { autocomplete: 'off' });
    const password = h('input', { type: 'password', autocomplete: 'new-password' });
    const suggested = t.suggestedUser ? h('input', { type: 'checkbox', checked: true }) : null;
    const sync = () => { user.disabled = password.disabled = Boolean(suggested?.checked); };
    suggested?.addEventListener('change', sync);
    sync();
    login.replaceChildren(
      h('p', { class: 'hint' }, `Windows account inside ${t.name} (PowerShell Direct). The password stays in this program until you close it.`),
      suggested ? h('label', { class: 'check' }, suggested, `Use the suggested account (${t.suggestedUser}); its password never leaves the server`) : null,
      h('div', { class: 'row' }, field('User', user), field('Password', password),
        h('button', { class: 'primary', onclick: () => look(suggested?.checked ? { useSuggested: true } : { user: user.value, password: password.value }) }, 'Connect and look inside')));
  }

  async function look(credentials) {
    touched = true;
    const asked = machine; // the answer belongs to this machine, even if the user picks another meanwhile
    await busy(inside, async () => {
      const result = await api('/api/target/probe', { type: asked.type, name: asked.name, ...credentials });
      if (machine !== asked) return;
      probe = result;
      inside.replaceChildren(h('p', { class: 'ok' }, `Connected to ${probe.computer}.`));
      showFolders();
      showElo(probe, asked);
      showLinks();
    }, `Looking inside ${machine.name}: drives, DocXtractor, ELO and web applications...`);
  }

  // ---------------------------------------------------------------- Automatic choice
  // Looks into every running machine whose credentials are known, then picks the only candidate.
  async function autoScan(rows) {
    const candidates = rows.filter((t) => t.state === 'Running' && (t.type !== 'vm' || t.suggestedUser || t.credentialsKept));
    const withoutAccount = rows.filter((t) => t.state === 'Running' && !candidates.includes(t));
    if (!candidates.length) return;
    const scans = [];
    const failed = [];
    for (const [i, t] of candidates.entries()) {
      if (touched) return;
      inside.replaceChildren(waiting(h, `Looking for DocXtractor and ELO on ${t.name} (${i + 1} of ${candidates.length})`));
      try {
        const data = await api('/api/target/probe', { type: t.type, name: t.name, ...(t.type === 'vm' && !t.credentialsKept ? { useSuggested: true } : {}) });
        scans.push({ key: keyOf(t), machine: t, probe: data, installs: list(data.installs).length, textreader: Boolean(data.elo?.textreader), ixRepositories: list(data.elo?.ixRepositories).length });
      } catch (error) {
        failed.push(`${t.name}: ${error.message}`);
      }
    }
    if (touched) return;
    const pick = pickAutomatic(scans);
    const notes = [];
    if (withoutAccount.length) notes.push(`Not looked into, no account known: ${withoutAccount.map((t) => t.name).join(', ')}. Choose one and enter its user to include it.`);
    notes.push(...failed.map((f) => `Could not look into ${f}`));
    const chosen = scans.find((s) => s.key === pick.dx);
    const eloScan = scans.find((s) => s.key === pick.elo);
    inside.replaceChildren(
      h('p', { class: 'hint' }, `Looked into ${scans.length} machine${scans.length === 1 ? '' : 's'}: ${scans.map((s) => `${s.machine.name} (${s.installs} DocXtractor${s.textreader ? ', Textreader' : ''}${s.ixRepositories ? ', ELO' : ''})`).join('; ')}.`),
      ...notes.map((n) => h('p', { class: 'warn' }, n)));
    if (touched) return; // the user took over while the machines were being looked at
    if (chosen) {
      machine = chosen.machine;
      probe = chosen.probe;
      login.replaceChildren(h('p', { class: 'ok' }, `${chosen.machine.name} is the only machine with DocXtractor, so it was chosen automatically.`));
      showFolders();
      showLinks();
      if (chosen.installs === 1) await select(list(chosen.probe.installs)[0].path, true);
    }
    if (eloScan && !touched) {
      eloMachine = eloScan.machine;
      eloProbe = eloScan.probe;
      if (!chosen) { machine = eloScan.machine; probe = eloScan.probe; }
      showLinks();
      await showElo(eloScan.probe, eloScan.machine, true);
    }
    // The Docker installation always has its ELO step filled in, even if the Textreader did not answer.
    if (!eloScan && !touched && chosen?.machine.type === 'docker') await showElo(chosen.probe, chosen.machine, true);
    loadMachines();
  }

  // ---------------------------------------------------------------- 2. Folder
  function showFolders(offerBrowser = true) {
    const found = list(probe.installs);
    folders.replaceChildren(
      found.length
        ? h('div', {}, h('p', { class: 'hint' }, `Found ${found.length} DocXtractor installation${found.length > 1 ? 's' : ''} (by its program file, whatever the folder is called):`),
          table(['', 'Folder', 'Subsystems', 'CoordinatorKernel'], found.map((i) => [
            h('button', { class: 'primary', onclick: () => select(i.path) }, 'Use'), i.path, list(i.subsystems).filter((s) => s !== 'System').join(', '), i.coordinator ?? '',
          ])))
        : h('p', { class: 'warn' }, 'No DocXtractor installation was found in any drive. Choose its folder:'),
      machine.type === 'docker'
        ? h('p', { class: 'hint' }, 'This folder lives in the volume of the lab container. It has the Exchange folder of every subsystem and is set by the installation.')
        : h('p', {}, h('button', { onclick: () => { touched = true; browse(''); } }, found.length ? 'Choose another folder...' : 'Choose the folder...')));
    // Nothing found: the folder window opens by itself, as the user asked.
    if (offerBrowser && !found.length && !touched) { touched = true; browse(''); }
  }

  async function select(dxRoot, automatic = false) {
    if (!automatic) touched = true;
    await busy(folders, async () => {
      await api('/api/target', { type: machine.type, name: machine.name, dxRoot });
      // The list and the button to choose another folder stay available.
      if (probe) showFolders(false);
      folders.prepend(h('p', { class: 'ok' }, `${automatic ? 'Chosen automatically: ' : ''}DocXtractor of ${describe(machine)} in ${dxRoot} is now used by every tab.`));
      summarize();
      onSelected?.();
    }, 'Checking the folder...');
  }

  // A window with the folders of the selected machine.
  function browse(start) {
    const dialog = h('dialog', {});
    const body = h('div');
    const close = () => { dialog.close(); dialog.remove(); };
    dialog.append(h('h2', {}, `Folders of ${machine.name}`), body,
      h('p', {}, h('button', { onclick: close }, 'Cancel')));
    document.body.append(dialog);
    dialog.showModal();
    const join = (parent, name) => `${parent ? parent.replace(/\\$/, '') : ''}${parent ? '\\' : ''}${name}`;
    const open = async (path) => {
      body.replaceChildren(h('p', { class: 'hint' }, 'Reading folders...'));
      try {
        const data = await api('/api/browse', { type: machine.type, name: machine.name, path });
        body.replaceChildren(
          h('p', {}, h('code', {}, data.path || 'Drives')),
          h('div', { class: 'row' },
            data.path ? h('button', { onclick: () => open(data.parent ?? '') }, 'Up') : null,
            data.marker ? h('button', { class: 'primary', onclick: async () => { close(); await select(data.path); } }, 'Use this folder: DocXtractor is installed here') : null),
          list(data.dirs).length ? h('div', { class: 'scroll' }, table(['Folder', ''], list(data.dirs).map((d) => [
            h('a', { href: '#', onclick: (event) => { event.preventDefault(); open(join(data.path, d.name)); } }, d.name),
            d.marker ? h('button', { class: 'primary', onclick: async () => { close(); await select(join(data.path, d.name)); } }, 'DocXtractor: use it') : '',
          ]))) : h('p', { class: 'hint' }, 'No subfolders.'));
      } catch (error) {
        body.replaceChildren(h('p', { class: 'bad' }, `Error: ${error.message}`), h('button', { onclick: () => open('') }, 'Back to the drives'));
      }
    };
    open(start);
  }

  // ---------------------------------------------------------------- 3. ELO and Textreader
  async function showElo(p, m, automatic = false) {
    const config = await api('/api/config');
    const elo = p.elo ?? {};
    const textreader = list(elo.services).find((s) => /^ELO-Textreader/.test(s.name));
    const addresses = list(elo.addresses);
    // Only plain IPv4 addresses and repository names become proposals; the server checks them again.
    const plainAddress = (a) => /^\d{1,3}(\.\d{1,3}){3}$/.test(a);
    const plainRepository = (r) => /^ix-[\w.-]+$/.test(r);
    const proposals = [p.suggestedEloUrl, ...list(elo.ixRepositories).filter(plainRepository).flatMap((repository) => addresses.filter(plainAddress).map((address) => `http://${address}:9090/${repository}`))].filter(Boolean);
    const url = h('input', { value: proposals[0] ?? config.eloUrl ?? '', list: 'elo-urls' });
    const user = h('input', { value: config.eloUser ?? '' });
    const preset = m.type === 'docker' && config.eloReady;
    const password = h('input', { type: 'password', autocomplete: 'new-password', placeholder: preset ? 'set by the installation' : '' });
    const suggested = p.suggestedEloUser ? h('input', { type: 'checkbox', checked: true }) : null;
    const sync = () => { user.disabled = password.disabled = Boolean(suggested?.checked); };
    suggested?.addEventListener('change', sync);
    sync();
    const result = h('div');
    const test = (auto = false) => busy(result, async () => {
      const body = suggested?.checked ? { url: url.value, useSuggested: true, machine: m.name } : { url: url.value, user: user.value, password: password.value };
      const done = await api('/api/elo/connect', body);
      result.replaceChildren(h('p', { class: 'ok' }, `${auto ? 'Chosen automatically: ' : ''}ELO answered. The ELO, Textreader, Test invoices and Guided tour tabs now use ${done.eloUrl} as ${done.eloUser}. The Guided tour creates its test objects there.`));
      summarize();
      onSelected?.();
    }, 'Trying the Indexserver...');
    eloBox.replaceChildren(
      h('p', {}, `ELO of ${describe(m)}. Textreader: `, textreader
        ? h('span', { class: textreader.status === 'Running' ? 'ok' : 'warn' }, `service ${textreader.name} is ${textreader.status}`)
        : h('span', { class: 'warn' }, 'no Textreader service on this machine (it may run on another one)')),
      h('p', { class: 'hint' }, 'The Textreader and the ELO workflows are used through the ELO Indexserver, so this step points the program at it. Machines that hold DocXtractor and ELO together are the usual case.'),
      h('datalist', { id: 'elo-urls' }, proposals.map((x) => h('option', { value: x }))),
      suggested ? h('label', { class: 'check' }, suggested, `Use the suggested ELO account (${p.suggestedEloUser})`) : null,
      h('div', { class: 'row' }, field('Indexserver URL', url), field('ELO user', user), field('Password', password), h('button', { class: 'primary', onclick: () => test() }, 'Test and use')),
      result,
      config.eloReady ? h('p', { class: 'hint' }, `Currently configured: ${config.eloUrl} as ${config.eloUser}.`) : h('p', { class: 'hint' }, 'No ELO is configured yet.'));
    if (automatic && !touched && (suggested || preset) && url.value) await test(true);
  }

  // ---------------------------------------------------------------- 4. Web applications
  function linkTable(p, m) {
    const rows = list(p.links).map((l) => [
      l.name,
      l.reachable === true ? h('span', { class: 'ok' }, `answers (HTTP ${l.status})`) : l.reachable === false ? h('span', { class: 'bad' }, 'does not answer') : h('span', { class: 'hint' }, 'https: not checked'),
      // A new tab; the new page gets no access to this one.
      h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open in a new tab'),
      h('code', {}, l.url),
    ]).concat(list(p.installedWeb).map((i) => [i.name, h('span', { class: 'warn' }, 'not running'), '', i.note]));
    return h('div', {}, h('h3', {}, `Web applications of ${describe(m)}`),
      rows.length ? table(['Application', 'State', '', 'Address'], rows) : h('p', { class: 'hint' }, 'No web application was found on this machine.'));
  }

  function showLinks() {
    const parts = [];
    if (probe && machine) parts.push(linkTable(probe, machine));
    if (eloProbe && eloMachine && !same(eloMachine, machine)) parts.push(linkTable(eloProbe, eloMachine));
    linksBox.replaceChildren(...(parts.length ? parts : [h('p', { class: 'hint' }, 'Choose a machine and look inside it: its ELO WebClient, AdminConsole and DocXtractor web services appear here.')]));
  }

  async function summarize() {
    const config = await api('/api/config');
    summary.replaceChildren(h('p', {}, 'In use: ', h('b', {}, config.target.type === 'local' ? 'this computer' : config.target.name ?? config.target.type),
      ` · DocXtractor in ${config.dxRoot} · ELO `, config.eloReady ? h('b', {}, `${config.eloUrl} (${config.eloUser})`) : h('span', { class: 'warn' }, 'not configured')));
  }

  const parameters = h('div');
  api('/api/config').then((config) => {
    if (config.mode !== 'docker') return;
    const set = (value) => (value ? 'set by the installation' : 'not set');
    parameters.replaceChildren(card('Parameters of this Docker installation', table(['Parameter', 'Value'], [
      ['DocXtractor folder', config.dxRoot],
      ['ELO Indexserver URL', config.eloUrl || 'not set'], ['ELO user', config.eloUser || 'not set'], ['ELO password', set(config.eloReady)],
      ['SQL Server', config.dbServer], ['SQL login', config.dbUser || 'not set'], ['SQL password', set(config.dbPasswordSet)],
    ])));
  }).catch(() => {});

  const cards = [
    parameters,
    card('1. Machine', h('p', { class: 'hint' }, 'DocXtractor and the Textreader can run on this computer or inside a Hyper-V VM. Pick one that is running, or start another one. When only one machine has DocXtractor, or only one has the Textreader with ELO, it is chosen for you.'),
      h('p', {}, h('button', { onclick: refresh }, 'Refresh the list')), machines, login, inside),
    card('2. DocXtractor folder', folders),
    card('3. ELO and Textreader', eloBox),
    card('4. Web applications', linksBox),
    card('In use now', summary),
  ];
  showLinks();
  loadMachines();
  summarize().catch(() => {});
  return cards;
}
