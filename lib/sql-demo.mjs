// Demo databases of the Docker installation. Database and table names are those DocXtractor uses; the
// columns are a reconstruction for practising with the lab, not the schema of the product.
import { LEARN_VENDORS, LEARN_RECIPIENT } from './learning.mjs';

export const SUBSYSTEM_DB = { Invoice: 'DocXtractor_Matching_DB', Invoice4Datev: 'DocXtractor_DB', InvoiceClassic: 'DocXtractor_Matching_Classic_DB', Order: 'DocXtractor_Order_DB', Mailroom: 'DocXtractor_Mailroom_DB' };
const CONTROL = 'DocXtractor_Control_DB';
const RESULT = 'DocXtractor_Result_DB';

const table = (db, name, columns) => `IF OBJECT_ID('[${db}].dbo.${name}') IS NULL CREATE TABLE [${db}].dbo.${name} (${columns})`;
const LEARN_KEYS = 'DOC_CLASS nvarchar(100) NOT NULL, LEARN_KEY nvarchar(200) NOT NULL, LAYOUT_NO int NOT NULL, TIME_STAMP datetime2 NOT NULL';

export async function seedDemo(sql, login) {
  await sql.using(login, async ({ query }) => {
    for (const db of [...Object.values(SUBSYSTEM_DB), CONTROL, RESULT]) await query(`IF DB_ID('${db}') IS NULL CREATE DATABASE [${db}]`);
    for (const db of Object.values(SUBSYSTEM_DB)) {
      await query(table(db, 'SF_LEARN_SAMPLES', `${LEARN_KEYS}, LAYOUT_DATA varbinary(max), SAMPLE_DATA varbinary(max)`));
      await query(table(db, 'SF_LEARN_RULES', `${LEARN_KEYS}, DATA varbinary(max)`));
      await query(table(db, 'SFI_VENDOR', 'VENDOR_NO nvarchar(20) PRIMARY KEY, RECIPIENT_NO nvarchar(20), NAME nvarchar(200), STREET nvarchar(200), ZIP nvarchar(10), CITY nvarchar(100), VAT_ID nvarchar(30), IBAN nvarchar(40)'));
      for (const { vendorNo, seller } of Object.values(LEARN_VENDORS)) {
        await query(`IF NOT EXISTS (SELECT 1 FROM [${db}].dbo.SFI_VENDOR WHERE VENDOR_NO = @no) INSERT INTO [${db}].dbo.SFI_VENDOR VALUES (@no, @recipient, @name, @street, @zip, @city, @vat, @iban)`,
          { no: vendorNo, recipient: LEARN_RECIPIENT.number, name: seller.name, street: seller.street, zip: seller.zip, city: seller.city, vat: seller.vatId, iban: seller.account });
      }
    }
    await query(table(CONTROL, 'SF_STACKS', 'STACK_ID nvarchar(60) PRIMARY KEY, SUBSYSTEM nvarchar(40), STATE nvarchar(40), TIME_STAMP datetime2'));
    await query(table(CONTROL, 'SF_STACK_ATTR', 'STACK_ID nvarchar(60), ATTR_NAME nvarchar(60), ATTR_VALUE nvarchar(400)'));
    await query(table(RESULT, 'sf_log', 'stack_id nvarchar(60), logtime datetime2, logname nvarchar(60), message nvarchar(1000)'));
    await query(table(RESULT, 'sf_exported_docs', 'stack_id nvarchar(60), exporttime datetime2, subsystem nvarchar(40), fields nvarchar(max)'));
  });
}

// What the importer and the exporter leave behind for one processed stack.
export async function recordStack(sql, login, { subsystem, stackId, state, category, message, fields }) {
  await sql.using(login, async ({ query }) => {
    const p = { id: stackId, subsystem, state };
    await query(`DELETE FROM [${CONTROL}].dbo.SF_STACKS WHERE STACK_ID = @id; INSERT INTO [${CONTROL}].dbo.SF_STACKS VALUES (@id, @subsystem, @state, SYSDATETIME())`, p);
    await query(`INSERT INTO [${CONTROL}].dbo.SF_STACK_ATTR VALUES (@id, 'CATEGORY', @category)`, { id: stackId, category: category ?? subsystem });
    await query(`INSERT INTO [${RESULT}].dbo.sf_log VALUES (@id, SYSDATETIME(), 'StackState', @message)`, { id: stackId, message: String(message).slice(0, 1000) });
    if (fields) await query(`INSERT INTO [${RESULT}].dbo.sf_exported_docs VALUES (@id, SYSDATETIME(), @subsystem, @fields)`, { id: stackId, subsystem, fields: JSON.stringify(fields) });
  });
}

// The verification and learning step: what a learn file teaches becomes rows of the two learn tables.
export async function storeLearned(sql, login, { database, fields }) {
  const value = (name) => fields.find((f) => f.name === name)?.value ?? '';
  const key = `${value('COMPANY_CODE')}_${value('VENDOR_NO')}`;
  const data = Buffer.from(JSON.stringify(fields), 'utf8');
  await sql.using(login, async ({ query }) => {
    for (const [name, columns, values] of [['SF_LEARN_SAMPLES', 'LAYOUT_DATA, SAMPLE_DATA', '@blob0, @blob0'], ['SF_LEARN_RULES', 'DATA', '@blob0']]) {
      await query(`INSERT INTO [${database}].dbo.${name} (DOC_CLASS, LEARN_KEY, LAYOUT_NO, TIME_STAMP, ${columns}) SELECT 'Invoice', @key, ISNULL(MAX(LAYOUT_NO), 0) + 1, SYSDATETIME(), ${values} FROM [${database}].dbo.${name} WHERE LEARN_KEY = @key`, { key, blob0: data });
    }
  });
  return key;
}
