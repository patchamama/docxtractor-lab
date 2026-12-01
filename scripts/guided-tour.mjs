// Guided tour: files an invoice in ELO, starts the real business workflow, and records every
// change with the API state and a screenshot of the ELO WebClient (Playwright).
// Usage: node --env-file=.env scripts/guided-tour.mjs [--vendor academy|buerobedarf] [--no-dx]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElo, sendViaIxImporter, readObject, setIndexFields, SORD_ALL } from '../lib/elo.mjs';
import { learningInvoice } from '../lib/learning.mjs';
import { invoicePdf } from '../lib/invoice.mjs';
import { reportHtml, openTasks } from '../lib/tour.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const TEMPLATE = 'sol.datev.accounting.Base';
// ELOas retries about once a minute, so its error needs this long to show in the feed.
const STALL_MS = 80_000;
const WATCH_MS = 170_000;
const DX_MS = 200_000;

const { ELO_IX_URL, ELO_USER, ELO_PASSWORD } = process.env;
let chromium;

// Playwright copies the values it types into its error messages ("fill(...)"), so only the
// first line of an error is ever stored, with the credentials scrubbed from it as well.
const safe = (error) => {
  let text = String(error?.message ?? error).split('\n')[0];
  for (const secret of [ELO_PASSWORD, ELO_USER]) if (secret) text = text.split(secret).join('***');
  return text.slice(0, 300);
};
// No run may last longer than this, whatever a page does.
setTimeout(() => { console.error('The tour exceeded its time limit.'); process.exit(2); }, 12 * 60_000).unref();

const elo = createElo({ eloUrl: ELO_IX_URL, eloUser: ELO_USER, eloPassword: ELO_PASSWORD, eloParentId: process.env.ELO_TEST_PARENT_ID || '1' });
const webClient = `${elo.base}/plugin/de.elo.ix.plugin.proxy/web/`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clock = () => new Date().toLocaleTimeString('en-GB');

const id = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const folder = path.join(root, 'runtime', 'tours', id);
fs.mkdirSync(folder, { recursive: true });
const tour = { id, status: 'running', startedAt: new Date().toISOString(), title: 'Guided tour: an invoice through the ELO workflow', steps: [] };
const save = () => {
  fs.writeFileSync(path.join(folder, 'steps.json'), JSON.stringify(tour, null, 2));
  fs.writeFileSync(path.join(folder, 'report.html'), reportHtml({ title: tour.title, startedAt: tour.startedAt, steps: tour.steps }));
};

let browser;
let page;
async function launch() {
  for (const channel of ['msedge', 'chrome']) {
    try {
      // The browser does not need the ELO credentials in its environment.
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^ELO_|PASSWORD|SECRET|TOKEN/i.test(k)));
      browser = await chromium.launch({ channel, headless: true, env });
      break;
    } catch { /* try the next installed browser */ }
  }
  if (!browser) throw new Error('Neither Microsoft Edge nor Google Chrome could be started.');
  page = await browser.newPage({ viewport: { width: 1700, height: 1250 }, locale: 'en-US' });
}

async function signIn(hash) {
  await page.goto(`${webClient}#${hash}`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type=password]').waitFor({ timeout: 45_000 });
  await page.locator('input[type=text]').first().fill(ELO_USER);
  await page.locator('input[type=password]').first().fill(ELO_PASSWORD);
  await page.locator('input[type=password]').first().press('Enter');
  await page.waitForFunction(() => /Favorites/.test(document.body.innerText), null, { timeout: 150_000 });
  await page.waitForTimeout(4000);
}

async function step(title, text, { facts = [], shoot } = {}) {
  const entry = { time: clock(), title, text, facts, image: '' };
  if (shoot) {
    try {
      await shoot();
      await page.waitForTimeout(2500);
      entry.image = `step-${String(tour.steps.length + 1).padStart(2, '0')}.png`;
      await page.screenshot({ path: path.join(folder, entry.image) });
      // A dialog left open would cover the next page.
      const close = page.getByText('Close', { exact: true });
      if (await close.count()) await close.last().click({ timeout: 3000 }).catch(() => {});
      await page.keyboard.press('Escape');
    } catch (error) {
      entry.text += ` (No screenshot: ${safe(error)})`;
    }
  }
  tour.steps.push(entry);
  save();
  console.log(`${entry.time} ${title}`);
  return entry;
}

const workflowOf = (flowId) => elo.call('checkoutWorkFlow', { flowId: String(flowId), typeZ: { bset: '0' }, workFlowDiagramZ: { bset: '-1' }, wfDiagramZ: { bset: '-1' }, lockZ: { bset: '0' } });

async function activeWorkflows(objId) {
  const found = await elo.call('findFirstWorkflows', { findInfo: { objId: String(objId), type: { bset: '0' }, inclHidden: true }, max: 20, wfDiagramZ: { bset: '0' } });
  return Promise.all((found.workflows ?? []).map((w) => workflowOf(w.id)));
}

async function showWorkflow(flowId, nodeId, flowName) {
  await page.goto(`${webClient}#/task/${flowId}/${nodeId}/`);
  await page.waitForTimeout(5000);
  // "Show workflow" stays disabled until the task is selected in the list.
  await page.getByText(flowName, { exact: false }).first().click();
  await page.waitForTimeout(1500);
  await page.locator('text=Task').first().click();
  await page.locator('text=/Show.?workflow/').first().click();
  await page.waitForTimeout(3000);
}

async function feedErrors(guid) {
  await page.goto(`${webClient}#/archive/${guid}/`);
  // The feed loads after the page; give it time to show an error, if there is one.
  // The feed may live in a frame, so every frame is read.
  const readAll = async () => (await Promise.all(page.frames().map((f) => f.evaluate(() => document.body?.innerText ?? '').catch(() => '')))).join('\n');
  let text = '';
  for (let i = 0; i < 20 && !/JavaException|TypeError/.test(text); i += 1) {
    await page.waitForTimeout(1000);
    text = await readAll();
  }
  return [...new Set([...text.matchAll(/(JavaException[^\n]*|TypeError[^\n]*)/g)].map((m) => m[1].replace(/\[TICKET:[^\]]*\]/g, '[TICKET:***]').slice(0, 160)))].slice(0, 3);
}

try {
  // Inside the try, so that a missing prerequisite is written to the report, not lost.
  if (!ELO_IX_URL || !ELO_USER || !ELO_PASSWORD) throw new Error('ELO_IX_URL, ELO_USER and ELO_PASSWORD must be set (.env).');
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    throw new Error('playwright-core is not installed: run start.bat / start.sh once, or "npm install".');
  }
  const vendor = option('vendor', 'academy');
  const invoice = learningInvoice({ vendor, number: `TOUR-${Date.now() % 1_000_000}`, seed: Date.now() % 1_000_000 });
  await launch();
  await signIn('/');

  // 1. File the invoice (without DX_STATUS = Start: the workflow decides when to send).
  const sent = await sendViaIxImporter(elo, { name: `${invoice.number}.pdf`, base64: invoicePdf(invoice).toString('base64'), startValue: '' });
  const object = await readObject(elo, sent.containerId);
  await step('The invoice is filed in ELO', `A test invoice of ${invoice.vendor.name} is stored in a "Beleg" container. ELO has not sent it to DocXtractor yet: DX_STATUS is empty.`, {
    facts: [['Container', String(sent.containerId)], ['GUID', object.guid], ['Invoice number', invoice.number], ['DX_STATUS', object.fields.DX_STATUS ?? '(empty)']],
    shoot: async () => { await page.goto(`${webClient}#/archive/${object.guid}/`); await page.waitForTimeout(6000); },
  });

  // 2. Start the business workflow of ELO for DATEV.
  const templates = await elo.call('findFirstWorkflows', { findInfo: { type: { bset: '2' }, inclHidden: true }, max: 1000, wfDiagramZ: { bset: '0' } });
  const template = (templates.workflows ?? []).find((w) => w.name === TEMPLATE);
  if (!template) throw new Error(`The workflow template ${TEMPLATE} does not exist in this repository.`);
  const flowId = await elo.call('startWorkFlow', { templFlowId: String(template.id), flowName: `LAB demo ${invoice.number}`, objId: String(sent.containerId) });
  await sleep(4000);
  await step('The business workflow starts', `The template ${TEMPLATE} runs on the container. ELO executes the automatic nodes (comments, colours, status, rights) by itself and then calls the sub-workflow "Automatic Analysis".`, {
    facts: [['Workflow instance', String(flowId)], ['Template', TEMPLATE]],
  });

  // 3. Follow the workflow: every change of the waiting task gets a screenshot.
  let last = '';
  let since = Date.now();
  let stalledReported = false;
  const watchStart = Date.now();
  while (Date.now() - watchStart < WATCH_MS) {
    const flows = await activeWorkflows(sent.containerId);
    const tasks = flows.flatMap(openTasks);
    const fields = (await readObject(elo, sent.containerId)).fields;
    const key = tasks.map((t) => `${t.flowId}:${t.nodeId}:${t.user}`).join(',') + `|${fields.ACCOUNTING_STATUS ?? ''}|${fields.DX_STATUS ?? ''}`;
    if (key !== last) {
      last = key;
      since = Date.now();
      stalledReported = false;
      const task = tasks[0];
      const mine = task?.user === ELO_USER;
      await step(task ? `Waiting at: ${task.name}` : 'No open task', task
        ? `The workflow is now waiting at the node "${task.name}" (assigned to ${task.user || 'nobody'}). In ELO the active node is the one with the clock icon; finished nodes have a green border.${mine ? '' : ` A task of ${task.user} is not in the task list of ${ELO_USER}, so the screenshot shows the invoice instead of the diagram.`}`
        : 'The workflow has no open person task.', {
        facts: [['Node', task ? `#${task.nodeId} ${task.name}` : ''], ['Assigned to', task?.user ?? ''], ['ACCOUNTING_STATUS', fields.ACCOUNTING_STATUS ?? ''], ['DX_STATUS', fields.DX_STATUS ?? '(empty)']],
        // The task list only holds the tasks of the signed-in user.
        shoot: !task ? undefined : mine ? () => showWorkflow(task.flowId, task.nodeId, `LAB demo ${invoice.number}`)
          : async () => { await page.goto(`${webClient}#/archive/${object.guid}/`); await page.waitForTimeout(6000); },
      });
      if (task && /Formal check\/manual capture/.test(task.name)) break;
    } else if (!stalledReported && Date.now() - since > STALL_MS && tasks[0]) {
      stalledReported = true;
      const errors = await feedErrors(object.guid);
      await step('The workflow does not advance', `Nothing changed for ${Math.round((Date.now() - since) / 1000)} seconds. The node is processed by the ELO Automation Services (ELOas), which should forward it. ${errors.length ? 'The feed of the invoice shows what ELO reported (see the screenshot).' : 'The feed shows no error.'}`, {
        facts: [['Waiting node', tasks[0].name], ...errors.map((e, i) => [`Feed message ${i + 1}`, e])],
        shoot: async () => { /* the feed is already on screen */ },
      });
      if (!args.includes('--no-dx')) break;
    }
    await sleep(4000);
  }

  // 4. The DocXtractor channel, started by the lab (what the workflow node "SET: DX_STATUS Start" would do).
  if (!args.includes('--no-dx')) {
    await setIndexFields(elo, sent.containerId, { DX_STATUS: 'Start' });
    await step('DX_STATUS = Start (set by this lab)', 'The workflow cannot reach its own "SET: DocXtractor status Start" node here, so the lab sets the same value. The IX Importer of DocXtractor now fetches the document from ELO.', {
      facts: [['DX_STATUS', 'Start']],
    });
    const dxStart = Date.now();
    let fields = {};
    while (Date.now() - dxStart < DX_MS) {
      fields = (await readObject(elo, sent.containerId)).fields;
      if (/^done$|kann nicht/i.test(fields.DX_STATUS ?? '')) break;
      await sleep(4000);
    }
    const names = ['DX_STATUS', 'DX_DOC_CLASS', 'ACCOUNTING_NUMBER', 'ACCOUNTING_DATE', 'ACCOUNTING_NET_AMOUNT', 'ACCOUNTING_TOTAL_AMOUNT', 'VENDOR_NAME', 'COMPANY_NAME'];
    await step(`DocXtractor answered: DX_STATUS = ${fields.DX_STATUS ?? 'no answer'}`, `After ${Math.round((Date.now() - dxStart) / 1000)} seconds DocXtractor wrote its result into the metadata of the invoice. The Form tab shows it.`, {
      facts: names.map((n) => [n, fields[n] ?? '(empty)']).concat([['Printed on the invoice', `${invoice.number}, total ${invoice.totals.gross.toFixed(2)}, vendor ${invoice.vendor.name}`]]),
      shoot: async () => {
        await page.goto(`${webClient}#/archive/${object.guid}/`);
        await page.waitForTimeout(6000);
        await page.getByText('Form', { exact: true }).first().click();
      },
    });
  }
  tour.status = 'done';
} catch (error) {
  tour.status = 'failed';
  tour.error = safe(error);
  tour.steps.push({ time: clock(), title: 'The tour stopped', text: safe(error), facts: [], image: '' });
  console.error(safe(error));
  process.exitCode = 1;
} finally {
  save();
  await browser?.close();
}
console.log(`Report: ${path.join('runtime', 'tours', id, 'report.html')}`);
