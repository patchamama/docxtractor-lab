import test from 'node:test';
import assert from 'node:assert/strict';
import { completeDiagram, userChoices } from '../lib/workflow-docs.mjs';

const flow = {
  nodes: [
    { id: 0, type: 1, name: 'Flow' },
    { id: 1, type: 2, name: 'Formal check [manual] "x"' },
    { id: 2, type: 4, name: 'Skip?', yesNoCondition: 'A=B' },
    { id: 3, type: 3, name: 'Forward for approval', onExit: '' },
    { id: 4, type: 9, name: 'Clearing', subTemplateId: 70 },
    { id: 5, type: 6, name: 'Done' },
    { id: 6, type: 0, name: '' },
    { id: 7, type: 3, name: 'Forward to clearing' },
  ],
  edges: [[0, 2, -3], [2, 5, -1], [2, 1, -2], [1, 3, -3], [1, 7, -3], [3, 4, -3], [7, 5, -3], [4, 5, -3]].map(([nodeFrom, nodeTo, type]) => ({ nodeFrom, nodeTo, type })),
};

test('the complete diagram keeps every connected node and edge, with decision answers', () => {
  const diagram = completeDiagram(flow, { subflows: new Map([[70, 'sol.invoice.Base']]), labels: { yes: 'yes', no: 'no' } });
  assert.equal(diagram.split('\n').filter((line) => /-->/.test(line)).length, flow.edges.length);
  for (const id of [0, 1, 2, 3, 4, 5, 7]) assert.match(diagram, new RegExp(`\\n  n${id}[([{]`));
  assert.doesNotMatch(diagram, /\n  n6\W/);
  assert.match(diagram, /n2 -->\|yes\| n5/);
  assert.match(diagram, /n2 -->\|no\| n1/);
  assert.match(diagram, /n2\{"Skip\?"\}/);
  assert.match(diagram, /sol\.invoice\.Base/);
  assert.doesNotMatch(diagram, /\[manual\]|"x"/);
});

test('the buttons of a user task are the steps that leave it', () => {
  assert.deepEqual(userChoices(flow), [{ task: 'Formal check [manual] "x"', choices: ['Forward for approval', 'Forward to clearing'] }]);
});
