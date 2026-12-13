// What DocXtractor does for the IX importer channel, for an ELO that has no DocXtractor: it creates the
// invoice form if missing and answers the containers this lab sends with DX_STATUS = Start.
import { findByMask, readObject, setIndexFields, SORD_ALL } from './elo.mjs';
import { extract } from './extract.mjs';
import { DX_FIELDS, accountingValues } from './simulator.mjs';

export const INVOICE_FORM = 'Beleg';

export async function ensureInvoiceForm(elo) {
  const edit = await elo.call('createSord', { parentId: elo.parentId, maskId: '', editInfoZ: { bset: '-1', sordZ: SORD_ALL } });
  // Type 3000 is a text line.
  const line = (key, id) => ({ id, key, name: key, type: 3000 });
  const existing = (edit.maskNames ?? []).find((m) => m.name === INVOICE_FORM);
  if (existing) {
    // Some ELO versions ship the form with only the DocXtractor status fields: the others are added.
    const form = await elo.call('checkoutDocMask', { maskId: String(existing.id), docMaskZ: { bset: '-1' }, lockZ: { bset: '0' } });
    const have = new Set((form.lines ?? []).map((l) => l.key));
    const missing = DX_FIELDS.filter((key) => !have.has(key));
    if (!missing.length) return { created: false };
    const first = Math.max(-1, ...(form.lines ?? []).map((l) => l.id ?? -1)) + 1;
    form.lines = [...(form.lines ?? []), ...missing.map((key, i) => line(key, first + i))];
    await elo.call('checkinDocMask', { docMask: form, docMaskZ: { bset: '-1' }, unlockZ: { bset: '0' } });
    return { created: false, added: missing };
  }
  const docMask = await elo.call('createDocMask', { copyMaskID: '' });
  Object.assign(docMask, { id: -1, name: INVOICE_FORM });
  docMask.details = { ...docMask.details, folderMask: true, documentMask: true, searchMask: true };
  docMask.lines = DX_FIELDS.map(line);
  await elo.call('checkinDocMask', { docMask, docMaskZ: { bset: '-1' }, unlockZ: { bset: '0' } });
  return { created: true };
}

export function createImporter({ elo, settings }) {
  let busy = false;

  async function answer(client, containerId) {
    await setIndexFields(client, containerId, { DX_STATUS: 'in DX Verarbeitung' });
    try {
      const container = await readObject(client, containerId);
      const children = await client.call('findFirstSords', { findInfo: { findChildren: { parentId: String(containerId) } }, max: 10, sordZ: SORD_ALL });
      const child = (children.sords ?? [])[0];
      if (!child) throw new Error('No document in the container');
      const info = await client.call('checkoutDoc', { objID: child.id, objId: child.id, docID: '', editInfoZ: { bset: '-1', sordZ: SORD_ALL }, lockZ: { bset: '0' } });
      const version = info.document?.docs?.[0];
      const content = version?.fileData?.data ? Buffer.from(version.fileData.data, 'base64') : await client.download(version.url);
      const result = await extract({ name: `document.${version.ext || 'pdf'}`, base64: content.toString('base64') }, settings(), { taskId: container.guid });
      const values = accountingValues(result.analysis);
      // Only the fields this form has are written.
      await setIndexFields(client, containerId, Object.fromEntries(Object.entries({ ...values, DX_DOC_CLASS: 'Accounting/Incoming', DX_STATUS: 'Done' }).filter(([, v]) => v !== '')));
    } catch {
      await setIndexFields(client, containerId, { DX_STATUS: 'Dokument kann nicht importiert werden' });
    }
  }

  return {
    // Only the containers of this lab are touched: their name starts with "LAB ".
    async poll() {
      if (busy) return 0;
      busy = true;
      try {
        const client = elo();
        const waiting = (await findByMask(client, INVOICE_FORM, 100)).filter((o) => o.status === 'Start' && o.name.startsWith('LAB '));
        for (const object of waiting) await answer(client, object.id);
        return waiting.length;
      } finally {
        busy = false;
      }
    },
  };
}
