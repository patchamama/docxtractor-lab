// Shared by the Learning tab and lib/learning.mjs.
const identity = (row) => [row.table, row.docClass, row.key, row.layout].join('|');

export function diffLearn(before, after) {
  const old = new Map(before.map((row) => [identity(row), row]));
  const result = [];
  for (const row of after) {
    const previous = old.get(identity(row));
    old.delete(identity(row));
    if (!previous) result.push({ change: 'added', ...row });
    else if (previous.time !== row.time || previous.bytes !== row.bytes) result.push({ change: 'changed', ...row, previousBytes: previous.bytes });
  }
  return [...result, ...[...old.values()].map((row) => ({ change: 'removed', ...row }))];
}
