// SQL Server access without PowerShell: the same operations as ps/actions/db.ps1 and learn.ps1,
// plus the demo databases of the Docker installation.
const GUID = /^\([0-9A-Fa-f]{8}-([0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}\)$/;
const SECRET = /pass|pwd|secret|token|kennwort|api[-_]?key|connection_?string|credential|(^|_)dsn$/i;
// Column lists of the two learn tables; the blobs differ.
const LEARN_TABLES = { SF_LEARN_SAMPLES: ['LAYOUT_DATA', 'SAMPLE_DATA'], SF_LEARN_RULES: ['DATA'] };
const KEY_COLUMNS = ['DOC_CLASS', 'LEARN_KEY', 'LAYOUT_NO', 'TIME_STAMP'];

export const quote = (name) => `[${String(name).replaceAll(']', ']]')}]`;

export function parseServer(value) {
  const [server, port] = String(value).split(/[,:]/);
  return { server, port: Number(port) || 1433 };
}

// The only module that knows the mssql package; loaded on first use.
async function mssqlConnect({ server, user, password }) {
  const { default: mssql } = await import('mssql');
  const pool = new mssql.ConnectionPool({ ...parseServer(server), user, password, database: 'master', connectionTimeout: 15_000, requestTimeout: 60_000, options: { encrypt: true, trustServerCertificate: true }, pool: { max: 4 } });
  await pool.connect();
  const runOn = (owner) => async (text, params = {}) => {
    const request = new mssql.Request(owner);
    for (const [name, value] of Object.entries(params)) {
      if (name.startsWith('blob') || Buffer.isBuffer(value)) request.input(name, mssql.VarBinary(mssql.MAX), value);
      else request.input(name, value);
    }
    const result = await request.query(text);
    return { rows: result.recordset ?? [], affected: result.rowsAffected.reduce((a, b) => a + b, 0) };
  };
  return {
    query: runOn(pool),
    async transaction(work) {
      const transaction = new mssql.Transaction(pool);
      await transaction.begin(mssql.ISOLATION_LEVEL.SERIALIZABLE);
      try {
        const result = await work(runOn(transaction));
        await transaction.commit();
        return result;
      } catch (error) {
        await transaction.rollback().catch(() => {});
        throw error;
      }
    },
    close: () => pool.close(),
  };
}

function maskCell(column, value, namedSecret) {
  if (SECRET.test(column) || (namedSecret && /value|wert|content|data/i.test(column))) return '***';
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value)) return `<${value.length} bytes>`;
  const text = (value instanceof Date ? value.toISOString().slice(0, 19) : String(value))
    .replace(/((password|passwd|pwd|kennwort|secret|token|api[-_]?key)\w*["']?\s*[=:>]\s*["']?)[^;"'<&\s]+/gi, '$1***')
    .replace(/(:\/\/[^/\s:@]+:)[^/\s@]+@/g, '$1***@');
  return text.length > 300 ? `${text.slice(0, 300)} ...` : text;
}

export function createSql({ connect = mssqlConnect } = {}) {
  async function using(login, work) {
    if (!login.server || !login.user || !login.password) throw new Error('Enter the SQL Server, login and password');
    const connection = await connect(login);
    try { return await work(connection); } finally { await connection.close(); }
  }

  const browse = ({ database, table, limit, ...login }) => using(login, async ({ query }) => {
    const databases = (await query('SELECT name, HAS_DBACCESS(name) AS access FROM sys.databases WHERE database_id > 4 ORDER BY name')).rows
      .map((r) => ({ name: r.name, access: r.access === 1 }));
    if (!database) return { databases };
    const db = databases.find((d) => d.name === database && d.access);
    if (!db) throw new Error(`Database '${database}' does not exist or this login cannot access it`);
    const q = quote(db.name);
    const tables = (await query(`SELECT s.name AS [schema], t.name AS [table], SUM(p.rows) AS [rows] FROM ${q}.sys.tables t JOIN ${q}.sys.schemas s ON s.schema_id = t.schema_id JOIN ${q}.sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0,1) GROUP BY s.name, t.name ORDER BY s.name, t.name`)).rows
      .map((r) => ({ schema: r.schema, table: r.table, rows: Number(r.rows) }));
    if (!table) return { database: db.name, tables };
    const target = tables.find((t) => `${t.schema}.${t.table}` === table);
    if (!target) throw new Error(`Unknown table '${table}'`);
    const full = `${q}.${quote(target.schema)}.${quote(target.table)}`;
    const columns = (await query(`SELECT c.name FROM ${q}.sys.columns c WHERE c.object_id = OBJECT_ID(@t) ORDER BY c.column_id`, { t: full })).rows.map((r) => r.name);
    const by = columns.find((c) => /^(logtime|created|createdate|timestamp|time_stamp|modified|lastchange)/i.test(c));
    const top = Math.min(Math.max(Math.trunc(Number(limit)) || 50, 1), 500);
    const data = (await query(`SELECT TOP (${top}) * FROM ${full}${by ? ` ORDER BY ${quote(by)} DESC` : ''}`)).rows;
    const rows = data.map((row) => {
      // Settings tables name the secret in one cell and keep it in another.
      const namedSecret = columns.some((c) => /(name|key|entry|parameter|setting|property)$/i.test(c) && SECRET.test(String(row[c])));
      return columns.map((c) => maskCell(c, row[c], namedSecret));
    });
    return { database: db.name, table, total: target.rows, columns, rows };
  });

  // Dates travel as text so that no precision is lost between export, comparison and restore.
  const selectLearn = (name, db, where) => `SELECT DOC_CLASS, LEARN_KEY, LAYOUT_NO, CONVERT(varchar(33), TIME_STAMP, 126) AS TIME_STAMP, ${LEARN_TABLES[name].join(', ')} FROM ${db}.${name} ${where} ORDER BY LAYOUT_NO`;
  const fingerprint = (rows) => rows.map((r) => [r.table, r.layout, r.time, ...LEARN_TABLES[r.table].map((c) => r.blobs[c] ?? '')].join('|')).sort().join('\n');

  const learn = ({ mode, database, docClass, key, rows, guid, ...login }) => using(login, async ({ query, transaction }) => {
    if (mode === 'stacks') {
      if (!GUID.test(String(guid))) throw new Error('Invalid GUID');
      const found = await query('SELECT s.STACK_ID, s.STATE FROM DocXtractor_Control_DB.dbo.SF_STACK_ATTR t JOIN DocXtractor_Control_DB.dbo.SF_STACKS s ON s.STACK_ID = t.STACK_ID WHERE t.ATTR_VALUE = @g', { g: guid });
      return { stacks: found.rows.map((r) => ({ stackId: r.STACK_ID, state: r.STATE })) };
    }
    if (!/^DocXtractor\w*$/.test(String(database))) throw new Error('Choose a DocXtractor database');
    if (!(await query('SELECT 1 AS one FROM sys.databases WHERE name = @n AND HAS_DBACCESS(name) = 1', { n: database })).rows.length) {
      throw new Error(`Database '${database}' does not exist or this login cannot access it`);
    }
    const db = `[${database}].dbo`;

    if (mode === 'list') {
      const entries = [];
      for (const [table, blobs] of Object.entries(LEARN_TABLES)) {
        const size = blobs.map((b) => `ISNULL(DATALENGTH(${b}),0)`).join(' + ');
        const found = await query(`SELECT DOC_CLASS, LEARN_KEY, LAYOUT_NO, CONVERT(varchar(19), TIME_STAMP, 126) AS TIME_STAMP, ${size} AS BYTES FROM ${db}.${table} ORDER BY DOC_CLASS, LEARN_KEY, LAYOUT_NO`);
        entries.push(...found.rows.map((r) => ({ table, docClass: r.DOC_CLASS, key: r.LEARN_KEY, layout: r.LAYOUT_NO, time: r.TIME_STAMP, bytes: Number(r.BYTES) })));
      }
      return { database, entries };
    }

    if (!key || String(key).trim().toLowerCase() === '$default') throw new Error('Choose one specific learn key; $Default is shared by all vendors');
    // The columns ignore case and trailing spaces; only the exact spelling may match.
    const exact = (column, parameter) => `CONVERT(nvarchar(450), ${column}) COLLATE Latin1_General_BIN2 = ${parameter} AND DATALENGTH(${column}) = DATALENGTH(${parameter})`;
    const where = `WHERE ${exact('DOC_CLASS', '@class')} AND ${exact('LEARN_KEY', '@key')}`;
    const match = { class: String(docClass), key: String(key) };

    const keyRows = async (run) => {
      const all = [];
      for (const [table, blobs] of Object.entries(LEARN_TABLES)) {
        // A column the lab does not know would be missing from the backup.
        const columns = (await run(`SELECT c.name FROM [${database}].sys.columns c WHERE c.object_id = OBJECT_ID(@t)`, { t: `${db}.${table}` })).rows.map((r) => r.name);
        const unknown = columns.filter((c) => ![...KEY_COLUMNS, ...blobs].includes(c));
        if (unknown.length) throw new Error(`${table} has columns this lab cannot back up: ${unknown.join(', ')}`);
        for (const r of (await run(selectLearn(table, db, where), match)).rows) {
          all.push({ table, docClass: r.DOC_CLASS, key: r.LEARN_KEY, layout: r.LAYOUT_NO, time: r.TIME_STAMP, blobs: Object.fromEntries(blobs.map((b) => [b, Buffer.isBuffer(r[b]) ? r[b].toString('base64') : null])) });
        }
      }
      return all;
    };

    if (mode === 'export') return { rows: await keyRows(query) };
    if (mode === 'forget') {
      return transaction(async (run) => {
        // Learned again since the export: the backup would be stale, so nothing is removed.
        if (fingerprint(await keyRows(run)) !== fingerprint(rows ?? [])) throw new Error('The entry changed since the backup was taken; nothing was deleted');
        let deleted = 0;
        for (const table of Object.keys(LEARN_TABLES)) deleted += (await run(`DELETE FROM ${db}.${table} ${where}`, match)).affected;
        if (deleted !== (rows ?? []).length) throw new Error(`Expected to delete ${(rows ?? []).length} rows, not ${deleted}; nothing was deleted`);
        return { deleted };
      });
    }
    if (mode === 'restore') {
      return transaction(async (run) => {
        for (const table of Object.keys(LEARN_TABLES)) {
          if ((await run(`SELECT 1 AS one FROM ${db}.${table} ${where}`, match)).rows.length) throw new Error('This key has learned data again; forget it before restoring the backup');
        }
        let restored = 0;
        for (const row of rows ?? []) {
          if (!Object.hasOwn(LEARN_TABLES, row.table) || row.key !== key || row.docClass !== docClass) throw new Error('The backup does not match this key');
          const blobs = LEARN_TABLES[row.table];
          const values = { class: row.docClass, key: row.key, layout: row.layout, time: row.time };
          blobs.forEach((b, i) => { values[`blob${i}`] = row.blobs[b] === null ? null : Buffer.from(row.blobs[b], 'base64'); });
          restored += (await run(`INSERT INTO ${db}.${row.table} (DOC_CLASS, LEARN_KEY, LAYOUT_NO, TIME_STAMP, ${blobs.join(', ')}) VALUES (@class, @key, @layout, CAST(@time AS datetime2), ${blobs.map((_, i) => `@blob${i}`).join(', ')})`, values)).affected;
        }
        return { restored };
      });
    }
    throw new Error('Unknown mode');
  });

  return { browse, learn, using };
}
