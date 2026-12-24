import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECT_FORMATS, exchangeSubsystems, mediaTypeOf } from '../public/choices.js';
import { DIRECT_FORMATS as ACCEPTED } from '../lib/abbyy-direct.mjs';

test('the Exchange tab offers the subsystems of the machine; those without StdXmlImport cannot be used', () => {
  const list = exchangeSubsystems([
    { name: 'Invoice', blocks: ['StdXmlImport', 'StdXmlExport'], categories: ['CreditNote', 'Invoice'] },
    { name: 'Mailroom', blocks: 'StdXmlImport', categories: 'Letter' },
    { name: 'Invoice4Datev', blocks: ['IxImport'], categories: [] },
  ]);
  assert.deepEqual(list.map((s) => [s.name, s.category, s.usable]), [['Invoice', 'Invoice', true], ['Mailroom', 'Letter', true], ['Invoice4Datev', 'Invoice4Datev', false]]);
  assert.match(list[2].label, /no StdXmlImport/);
});

test('without an answer from the machine the two tested subsystems stay available', () => {
  for (const nothing of [undefined, null, []]) assert.deepEqual(exchangeSubsystems(nothing).map((s) => [s.name, s.usable]), [['Invoice', true], ['Order', true]]);
});

test('every format the pages offer is accepted by the server and has a media type', () => {
  for (const [id] of DIRECT_FORMATS) assert.ok(ACCEPTED.includes(id), id);
  assert.equal(mediaTypeOf('md'), 'text/markdown');
  assert.equal(mediaTypeOf('unknown'), 'application/octet-stream');
});
