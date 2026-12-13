// Read-only discovery of how an ELO repository hands documents to DocXtractor:
// storage forms with DX fields, workflow templates with DX nodes, and ribbon buttons.
import { SORD_ALL } from './elo.mjs';

const DX = /docxtractor|DX_[A-Z]{3,}|connector_dx|CreateLearningFile|PrepareOcrInfo|processOcr|textreader/i;
const FORM_FIELD = /^DX_|DOCXTRACTOR|DATACOLLECTION/i;

export function classifyNode(node) {
  const config = [node.properties, node.onEnter, node.onExit, node.yesNoCondition].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const all = `${node.name ?? ''} ${node.comment ?? ''} ${config}`;
  let role = '';
  if (/connector_dx\.Export/i.test(config)) role = 'send: Exchange directory';
  else if (/"key"\s*:\s*"DX_STATUS"\s*,\s*"value"\s*:\s*"Start"/i.test(config)) role = 'send: IX Importer (DX_STATUS = Start)';
  else if (/"fieldValue"\s*:\s*"DocXtractor"/i.test(config)) role = 'wait for the DocXtractor response';
  else if (/CreateLearningFile/i.test(config)) role = 'learning feedback';
  else if (/CheckDx|"solution"\s*:\s*"connector_dx"|NewDxExportMode|dxStatusEnabled/i.test(all)) role = 'check whether DocXtractor applies';
  else if (/PrepareOcrInfo|processOcr|textreader/i.test(config)) role = 'OCR';
  else if (DX.test(all)) role = 'DocXtractor status or condition';
  return { id: node.id, type: node.type, name: node.name ?? '', role, config: config.slice(0, 600) };
}

// A diagram of the workflow: only connected nodes, DocXtractor nodes highlighted.
export function workflowDiagram(nodes, edges) {
  const label = (s) => String(s).replace(/["[\]{}()<>|#;]/g, ' ').slice(0, 60).trim() || 'node';
  const used = new Set(edges.flatMap((e) => [e.from, e.to]));
  const lines = ['flowchart TD'];
  for (const n of nodes.filter((x) => used.has(x.id))) lines.push(`  n${n.id}["${label(n.name)}"]${n.role ? ':::dx' : ''}`);
  for (const e of edges) lines.push(`  n${e.from} --> n${e.to}`);
  lines.push('  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222');
  return lines.join('\n');
}

export function parseButton(sord) {
  let definition;
  try { definition = JSON.parse(sord.desc); } catch { return null; }
  const ribbon = definition.ribbon;
  if (!ribbon?.button) return null;
  const template = String(definition.action?.cfgTemplate ?? '');
  return {
    objId: sord.id,
    action: sord.name,
    tab: ribbon.ribbonTab?.text ?? ribbon.ribbonTab?.name ?? '',
    group: ribbon.buttongroup?.text ?? ribbon.buttongroup?.name ?? '',
    button: ribbon.button.text ?? ribbon.button.name ?? '',
    buttonId: ribbon.button.name ?? '',
    function: definition.action?.fct ?? '',
    createsForm: template.match(/"mask"\s*:\s*"([^"]+)"/)?.[1] ?? '',
    startsWorkflow: template.match(/"template"\s*:\s*\{\s*"name"\s*:\s*"([^"]+)"/)?.[1] ?? '',
  };
}

async function inBatches(items, size, task) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(task));
}

export async function discoverIntegration(elo) {
  const warnings = [];

  const forms = [];
  const edit = await elo.call('createSord', { parentId: elo.parentId, maskId: '', editInfoZ: { bset: '-1', sordZ: SORD_ALL } });
  let unreadableForms = 0;
  await inBatches(edit.maskNames ?? [], 6, async (m) => {
    try {
      const mask = await elo.call('checkoutDocMask', { maskId: String(m.id), docMaskZ: { bset: '-1' }, lockZ: { bset: '0' } });
      const fields = (mask.lines ?? []).filter((l) => FORM_FIELD.test(l.key)).map((l) => l.key);
      if (fields.length) forms.push({ id: m.id, name: m.name, fields, forDocuments: Boolean(mask.details?.documentMask), forFolders: Boolean(mask.details?.folderMask) });
    } catch { unreadableForms += 1; }
  });
  if (unreadableForms) warnings.push(`${unreadableForms} storage forms could not be read`);

  // WFTypeC bit 2 returns the workflow templates.
  const found = await elo.call('findFirstWorkflows', { findInfo: { type: { bset: '2' }, inclHidden: true }, max: 1000, wfDiagramZ: { bset: '0' } });
  if (found.moreResults) warnings.push('Only the first 1000 workflow templates were scanned');
  const workflows = [];
  const references = [];
  let unreadableWorkflows = 0;
  await inBatches(found.workflows ?? [], 8, async (w) => {
    try {
      const flow = await elo.call('checkoutWorkFlow', { flowId: String(w.id), typeZ: { bset: '2' }, workFlowDiagramZ: { bset: '-1' }, wfDiagramZ: { bset: '-1' }, lockZ: { bset: '0' } });
      const nodes = (flow.nodes ?? []).map(classifyNode);
      references.push({ name: flow.name ?? w.name, text: JSON.stringify(flow.nodes ?? []) });
      if (!nodes.some((n) => n.role)) return;
      const edges = (flow.matrix?.assocs ?? []).map((a) => ({ from: a.nodeFrom, to: a.nodeTo }));
      workflows.push({ id: w.id, name: flow.name ?? w.name, nodeCount: nodes.length, dxNodes: nodes.filter((n) => n.role), diagram: workflowDiagram(nodes, edges) });
    } catch { unreadableWorkflows += 1; }
  });
  if (unreadableWorkflows) warnings.push(`${unreadableWorkflows} workflow templates could not be read`);

  // Which templates mention a DocXtractor workflow, for example as a sub-workflow.
  for (const w of workflows) {
    const quoted = new RegExp(`${w.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.])`);
    w.calledBy = [...new Set(references.filter((r) => r.name !== w.name && quoted.test(r.text)).map((r) => r.name))].sort();
  }

  // A repository without the solutions that add ribbon buttons has no such form.
  const actions = await elo.call('findFirstSords', { findInfo: { findByIndex: { maskId: 'Action definition' } }, max: 500, sordZ: SORD_ALL })
    .catch(() => { warnings.push('This repository has no "Action definition" form, so there are no ribbon buttons to list'); return {}; });
  const solutions = /invoice|accounting|datev|receipt|connector_dx|docx|beleg|rechnung/i;
  const buttons = (actions.sords ?? []).map(parseButton).filter(Boolean).map((b) => ({
    ...b,
    related: forms.some((f) => f.name === b.createsForm) || workflows.some((w) => b.startsWorkflow && w.name.startsWith(b.startsWorkflow)) || solutions.test(`${b.action} ${b.createsForm} ${b.startsWorkflow}`),
  }));

  return {
    scanned: { forms: (edit.maskNames ?? []).length, workflowTemplates: (found.workflows ?? []).length, buttons: buttons.length },
    forms: forms.sort((a, b) => a.name.localeCompare(b.name)),
    workflows: workflows.sort((a, b) => a.name.localeCompare(b.name)),
    buttons: buttons.sort((a, b) => Number(b.related) - Number(a.related) || a.action.localeCompare(b.action)),
    warnings,
  };
}
