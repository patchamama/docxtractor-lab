// Learning test bench: the invoice to send, the learn file that "verifies" it and the
// comparison of the learn tables before and after.
import { buildInvoice } from './invoice.mjs';

// Both vendors exist in the DocXtractor_DB demo master data for recipient 55004.
export const LEARN_VENDORS = {
  academy: {
    label: 'ELO Academy GmbH (one master record)', vendorNo: '7000501',
    seller: { name: 'ELO Academy GmbH', street: 'Tübinger Straße 43', zip: '70178', city: 'Stuttgart', vatId: 'DE123456770', taxNo: '99015/11223', bank: '60040071', account: '4007112341', bic: 'TESTDEFFXXX' },
    products: [['S-100', 'Seminar ELO Administration', 890], ['S-120', 'Seminar ELO Workflow', 640], ['S-210', 'Schulungsunterlagen', 25]],
  },
  buerobedarf: {
    label: 'Büromarkt Beispiel (duplicate master records)', vendorNo: '81600',
    seller: { name: 'Büromarkt Beispiel', street: 'Schillermusterstr. 125', zip: '72224', city: 'Nagold', vatId: 'DE603205687', taxNo: '86055/12345', bank: '51010800', account: '0003457846', bic: 'TESTDEFFXXX' },
    products: [['B-2001', 'Kopierpapier A4 Karton', 28.75], ['B-2002', 'Aktenordner 10er Pack', 19.9], ['A-1006', 'Netzwerkkabel 5 m', 8.4]],
  },
};

export const LEARN_RECIPIENT = { number: '55004', name: 'Testholz GmbH', street: 'Musterhobelweg 5', zip: '90451', city: 'Nürnberg', vatId: 'DE255443311' };

export function learningInvoice({ vendor = 'academy', number, seed = 1 } = {}, now = new Date()) {
  const entry = LEARN_VENDORS[vendor];
  if (!entry) throw new Error(`Unknown vendor: ${vendor}`);
  const n = Math.abs(Number.parseInt(seed, 10) || 1);
  const text = String(number || `LRN-${String(n % 1_000_000).padStart(6, '0')}`);
  if (!/^[\w./-]{1,30}$/.test(text)) throw new Error('The invoice number may contain letters, digits, . / _ and -');
  const lines = entry.products.slice(0, 2 + (n % 2)).map(([article, description, price], i) => [article, description, 1 + ((n + i) % 5), price, 19]);
  const invoice = buildInvoice({ id: `learn-${text}`, title: 'Learning test invoice', purpose: 'Used by the Learning tab.', vendor: entry.seller, number: text, lines, daysAgo: n % 5 }, now);
  return { ...invoice, recipient: LEARN_RECIPIENT };
}

// PDF points to 300 dpi pixels, following the layout printed by invoicePdf().
const box = (x, baseline, width, size = 10) => ({ X: Math.round((x * 300) / 72), Y: Math.round(((842 - baseline - size - 2) * 300) / 72), WIDTH: Math.round((width * 300) / 72), HEIGHT: Math.round(((size + 6) * 300) / 72) });

// Field names follow ELO's "LearnFile" template. Each entry is [name, value, position?].
export function learnFields(invoice, { vendorNo, recipientNo = LEARN_RECIPIENT.number, vendorName } = {}) {
  const ymd = (iso) => iso.replaceAll('-', '');
  const totalsTop = 576 - 15 * invoice.items.length - 9;
  const v = invoice.vendor;
  return [
    ['ACCOUNTING_NUMBER', invoice.number, box(430, 712, 120)],
    ['ACCOUNTING_DATE', ymd(invoice.date), box(430, 697, 120)],
    ['ACCOUNTING_DELIVERY_DATE', ymd(invoice.deliveryDate), box(430, 682, 120)],
    ['ACCOUNTING_NET_AMOUNT', invoice.totals.net.toFixed(2), box(430, totalsTop, 120)],
    ['ACCOUNTING_TOTAL_AMOUNT', invoice.totals.gross.toFixed(2), box(430, totalsTop - 16 * (invoice.totals.taxes.length + 1), 120)],
    ['ACCOUNTING_CURRENCY_CODE', invoice.currency],
    ['COMPANY_CODE', recipientNo],
    ['COMPANY_NAME', invoice.recipient.name, box(48, 708, 160, 11)],
    ['VENDOR_NO', vendorNo],
    ['VENDOR_NAME', vendorName ?? v.name, box(48, 792, 220, 17)],
    ['VENDOR_ADDRESS_STREET', v.street, box(48, 776, 220, 9)],
    ['VENDOR_ADDRESS_ZIPCODE', v.zip, box(48, 776, 220, 9)],
    ['VENDOR_ADDRESS_CITY', v.city, box(48, 776, 220, 9)],
    ['VENDOR_ADDRESS_COUNTRY', 'DE'],
    ['VENDOR_VAT_ID_NO', v.vatId, box(48, 764, 340, 9)],
    ['VENDOR_IBAN', v.iban, box(48, 92, 420, 9)],
  ];
}

export const GUID = /^\([0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\)$/i;
const escapeXml = (value) => String(value).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

export function buildLearnXml(guid, fields) {
  if (!GUID.test(guid)) throw new Error('A learn file needs the ELO GUID of the document, for example (XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX)');
  const rows = fields.map(([name, value, position]) => {
    const where = position ? ` Y="${position.Y}" X="${position.X}" HEIGHT="${position.HEIGHT}" WIDTH="${position.WIDTH}"` : '';
    return `    <FIELD NAME="${escapeXml(name)}" VALUE="${escapeXml(value)}"${where}/>`;
  });
  return `<?xml version="1.0" encoding="ISO-8859-1" ?>\r\n<DOC GUID="${guid}" >\r\n${rows.join('\r\n')}\r\n</DOC>`;
}

export { diffLearn } from '../public/learning-diff.js';
