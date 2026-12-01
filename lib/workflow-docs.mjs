// Complete diagrams of ELO workflow templates, for the generated documentation.
// Node types as seen in the scanned templates: 1 start, 2 user task, 4 decision, 6 end,
// 9 sub-workflow; others run automatically. Edge types: -1 the condition is met, -2 it is not.
import { classifyNode } from './discovery.mjs';

const clean = (text) => String(text ?? '').replace(/["[\]{}<>|#;`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) || 'node';

const connected = (flow) => {
  const used = new Set(flow.edges.flatMap((e) => [e.nodeFrom, e.nodeTo]));
  return flow.nodes.filter((n) => used.has(n.id)).sort((a, b) => a.id - b.id);
};

export function completeDiagram(flow, { subflows = new Map(), labels }) {
  const lines = ['flowchart TD'];
  for (const node of connected(flow)) {
    const name = clean(node.name);
    const dx = classifyNode(node).role ? ':::dx' : '';
    if (node.type === 1 || node.type === 6) lines.push(`  n${node.id}(["${name}"])${dx}`);
    else if (node.type === 4) lines.push(`  n${node.id}{"${name}"}${dx}`);
    else if (node.type === 2) lines.push(`  n${node.id}["👤 ${name}"]${dx || ':::user'}`);
    else if (node.type === 9) lines.push(`  n${node.id}[["${name}${subflows.has(node.subTemplateId) ? `<br/>${clean(subflows.get(node.subTemplateId))}` : ''}"]]${dx}`);
    else lines.push(`  n${node.id}["${name}"]${dx}`);
  }
  const decisions = new Set(flow.nodes.filter((n) => n.type === 4).map((n) => n.id));
  for (const edge of flow.edges) {
    const answer = decisions.has(edge.nodeFrom) ? { '-1': labels.yes, '-2': labels.no }[edge.type] : undefined;
    lines.push(`  n${edge.nodeFrom} -->${answer ? `|${answer}|` : ''} n${edge.nodeTo}`);
  }
  lines.push('  classDef dx fill:#ffe9a8,stroke:#a96300,stroke-width:2px,color:#222');
  lines.push('  classDef user fill:#d6e8ff,stroke:#1565c0,stroke-width:2px,color:#222');
  return lines.join('\n');
}

export function userChoices(flow) {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  return connected(flow).filter((n) => n.type === 2).map((n) => ({
    task: n.name,
    choices: flow.edges.filter((e) => e.nodeFrom === n.id).map((e) => byId.get(e.nodeTo)?.name ?? ''),
  }));
}
