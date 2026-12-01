// Guided tour tab: runs the tour and shows its report, which is refreshed while it runs.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const list = (value) => [value ?? []].flat();

import { waiting } from './wait.js';

export async function tourTab(view, { h, api, card, busy }) {
  const status = h('div');
  const report = h('div');
  const history = h('div');
  let shown = '';

  const draw = (id) => {
    shown = id;
    report.replaceChildren(h('iframe', { class: 'pdf', src: `/tours/${id}/report.html?t=${Date.now()}`, title: 'Tour report' }));
  };

  async function refresh() {
    const data = await api('/api/tours');
    const since = Date.parse(list(data.tours)[0]?.startedAt) || Date.now();
    status.replaceChildren(data.running ? waiting(h, 'A tour is running. The report below updates by itself', { since }) : h('p', { class: 'hint' }, 'No tour is running.'));
    history.replaceChildren(list(data.tours).length ? h('div', { class: 'row' }, list(data.tours).map((t) => h('button', { onclick: () => draw(t.id) },
      `${t.id.slice(8, 10)}:${t.id.slice(10, 12)} · ${t.status} · ${t.steps} steps`))) : h('p', { class: 'hint' }, 'No tours yet.'));
    const latest = list(data.tours)[0];
    if (latest && (data.running || !shown)) draw(latest.id);
    return data.running;
  }

  async function run() {
    await busy(status, async () => {
      await api('/api/tour/start', {});
      shown = '';
      await sleep(3000);
      while (await refresh()) await sleep(6000);
      await refresh();
    }, 'Starting the tour...');
  }

  view.append(
    card('Guided tour: an invoice through the ELO workflow', h('p', { class: 'hint' },
      'Files a test invoice in ELO, starts the business workflow of ELO for DATEV and follows it. For every change it records the state read from the API and a screenshot of the ELO WebClient: the task, the workflow diagram with the active node, the invoice feed and, at the end, the metadata that DocXtractor wrote.'),
    h('p', { class: 'warn' }, 'Use a test system only. The tour creates an object and a workflow instance in ELO, and uses up to one page of the DocXtractor license limit. It needs Microsoft Edge or Google Chrome on this computer.'),
    h('p', {}, h('button', { class: 'primary', onclick: run }, 'Run the tour'), ' It takes about three minutes.'), status),
    card('Reports', history, report));
  await refresh().then((running) => { if (running) run(); }).catch((error) => status.replaceChildren(h('p', { class: 'bad' }, `Error: ${error.message}`)));
}
