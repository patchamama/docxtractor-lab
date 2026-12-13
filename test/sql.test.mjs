import test from 'node:test';
import assert from 'node:assert/strict';
import { createSql, parseServer } from '../lib/sql.mjs';

// A connection that answers from a list of [pattern, rows] and records what was asked.
function fake(answers) {
  const asked = [];
  const run = async (text, params = {}) => {
    asked.push({ text, params });
    const found = answers.find(([pattern]) => pattern.test(text));
    return { rows: found ? found[1] : [], affected: found ? found[2] ?? found[1].length : 0 };
  };
  const connect = async () => ({ query: run, transaction: (work) => work(run), close: async () => {} });
  return { sql: createSql({ connect }), asked };
}
const login = { server: 'mssql', user: 'sa', password: 'x' };

test('a server may name its port with a comma or a colon', () => {
  assert.deepEqual(parseServer('mssql'), { server: 'mssql', port: 1433 });
  assert.deepEqual(parseServer('host,1500'), { server: 'host', port: 1500 });
  assert.deepEqual(parseServer('host:1501'), { server: 'host', port: 1501 });
});

test('secrets are masked in table rows, by column and by the name in the same row', async () => {
  const { sql } = fake([
    [/FROM sys\.databases/, [{ name: 'DocXtractor_DB', access: 1 }]],
    [/sys\.partitions/, [{ schema: 'dbo', table: 'SETTINGS', rows: 2 }]],
    [/sys\.columns/, [{ name: 'PARAMETER_NAME' }, { name: 'VALUE' }, { name: 'DB_PASSWORD' }]],
    [/SELECT TOP/, [{ PARAMETER_NAME: 'smtp password', VALUE: 'hunter2', DB_PASSWORD: 'a' }, { PARAMETER_NAME: 'url', VALUE: 'Server=a;Pwd=b', DB_PASSWORD: 'a' }]],
  ]);
  const data = await sql.browse({ ...login, database: 'DocXtractor_DB', table: 'dbo.SETTINGS', limit: 10 });
  assert.deepEqual(data.rows, [['smtp password', '***', '***'], ['url', 'Server=a;Pwd=***', '***']]);
});

test('a database that is not listed cannot be read', async () => {
  const { sql, asked } = fake([[/FROM sys\.databases/, [{ name: 'DocXtractor_DB', access: 1 }]]]);
  await assert.rejects(sql.browse({ ...login, database: 'master' }), /does not exist/);
  assert.equal(asked.length, 1);
});

test('the shared $Default key is never deleted', async () => {
  const { sql } = fake([[/FROM sys\.databases/, [{ one: 1 }]]]);
  await assert.rejects(sql.learn({ ...login, database: 'DocXtractor_DB', mode: 'forget', docClass: 'Invoice', key: '$default ' }), /specific learn key/);
});

test('forget refuses when the rows changed since the backup', async () => {
  const { sql, asked } = fake([
    [/FROM sys\.databases/, [{ one: 1 }]],
    [/sys\.columns/, [{ name: 'DOC_CLASS' }, { name: 'LEARN_KEY' }, { name: 'LAYOUT_NO' }, { name: 'TIME_STAMP' }]],
    [/FROM \[DocXtractor_DB\]\.dbo\.SF_LEARN_RULES/, [{ DOC_CLASS: 'Invoice', LEARN_KEY: 'k', LAYOUT_NO: 1, TIME_STAMP: '2026-01-01T00:00:00', DATA: Buffer.from('new') }]],
  ]);
  await assert.rejects(sql.learn({ ...login, database: 'DocXtractor_DB', mode: 'forget', docClass: 'Invoice', key: 'k', rows: [] }), /changed since the backup/);
  assert.ok(!asked.some((q) => q.text.startsWith('DELETE')));
});
