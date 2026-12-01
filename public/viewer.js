// Invoice viewer: PDF pages, electronic invoice XML (CII and UBL) and XML embedded in ZUGFeRD PDFs.
import { highlight } from './markdown.js';

const el = (tag, text, props = {}) => {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
  return node;
};

const bytesOf = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

function table(headers, rows) {
  const wrapper = el('div', null, { class: 'scroll' });
  const grid = el('table');
  const head = el('tr');
  head.append(...headers.map((h) => el('th', h)));
  grid.append(head, ...rows.map((row) => {
    const line = el('tr');
    line.append(...row.map((c) => el('td', c)));
    return line;
  }));
  wrapper.append(grid);
  return wrapper;
}

// Namespace prefixes vary between senders, so elements are matched by local name.
const find = (node, ...path) => path.reduce((current, name) => current && [...current.getElementsByTagNameNS('*', name)][0], node);
const findAll = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);
const text = (node, ...path) => find(node, ...path)?.textContent.trim() ?? '';

export function readInvoiceXml(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('The XML is not well-formed');
  const root = doc.documentElement;
  if (root.localName === 'CrossIndustryInvoice') {
    const header = find(root, 'ExchangedDocument');
    const settlement = find(root, 'ApplicableHeaderTradeSettlement');
    const party = (name) => {
      const p = find(root, name);
      return [text(p, 'Name'), text(p, 'LineOne'), `${text(p, 'PostcodeCode')} ${text(p, 'CityName')}`.trim(), text(p, 'SpecifiedTaxRegistration', 'ID')].filter(Boolean).join(', ');
    };
    return {
      syntax: 'UN/CEFACT Cross Industry Invoice',
      summary: [
        ['Number', text(header, 'ID')], ['Type code', text(header, 'TypeCode')], ['Issue date', text(header, 'DateTimeString')], ['Seller', party('SellerTradeParty')], ['Buyer', party('BuyerTradeParty')],
        ['Currency', text(settlement, 'InvoiceCurrencyCode')], ['Net', text(settlement, 'TaxBasisTotalAmount')], ['VAT', text(settlement, 'TaxTotalAmount')], ['Gross', text(settlement, 'GrandTotalAmount')], ['IBAN', text(settlement, 'IBANID')],
      ],
      lines: findAll(root, 'IncludedSupplyChainTradeLineItem').map((i) => [text(i, 'LineID'), text(i, 'SellerAssignedID'), text(i, 'Name'), text(i, 'BilledQuantity'), text(i, 'ChargeAmount'), text(i, 'LineTotalAmount')]),
    };
  }
  if (root.localName === 'Invoice' || root.localName === 'CreditNote') {
    const own = (name) => [...root.children].find((c) => c.localName === name)?.textContent.trim() ?? '';
    return {
      syntax: 'UBL',
      summary: [
        ['Number', own('ID')], ['Issue date', own('IssueDate')], ['Seller', text(find(root, 'AccountingSupplierParty'), 'RegistrationName') || text(find(root, 'AccountingSupplierParty'), 'Name')],
        ['Buyer', text(find(root, 'AccountingCustomerParty'), 'RegistrationName') || text(find(root, 'AccountingCustomerParty'), 'Name')], ['Currency', own('DocumentCurrencyCode')],
        ['Net', text(find(root, 'LegalMonetaryTotal'), 'TaxExclusiveAmount')], ['Gross', text(find(root, 'LegalMonetaryTotal'), 'TaxInclusiveAmount')], ['IBAN', text(find(root, 'PayeeFinancialAccount'), 'ID')],
      ],
      lines: [...findAll(root, 'InvoiceLine'), ...findAll(root, 'CreditNoteLine')].map((i) => [text(i, 'ID'), text(find(i, 'SellersItemIdentification'), 'ID'), text(find(i, 'Item'), 'Name'), text(i, 'InvoicedQuantity') || text(i, 'CreditedQuantity'), text(i, 'PriceAmount'), text(i, 'LineExtensionAmount')]),
    };
  }
  return { syntax: `XML (${root.localName})`, summary: [], lines: [] };
}

// Uncompressed embedded XML only; compressed attachments need the PDF reader's attachment panel.
export function embeddedInvoiceXml(bytes) {
  const latin = new TextDecoder('latin1').decode(bytes);
  const match = latin.match(/\/Type \/EmbeddedFile[\s\S]*?stream\r?\n([\s\S]*?)\r?\nendstream/);
  if (!match || !match[1].trimStart().startsWith('<')) return null;
  return new TextDecoder('utf-8').decode(Uint8Array.from(match[1], (c) => c.charCodeAt(0) & 0xff));
}

function xmlView(xml) {
  const box = el('div');
  try {
    const invoice = readInvoiceXml(xml);
    box.append(el('h3', invoice.syntax));
    if (invoice.summary.length) box.append(table(['Property', 'Value'], invoice.summary));
    if (invoice.lines.length) box.append(el('h3', `Lines (${invoice.lines.length})`), table(['No.', 'Article', 'Description', 'Quantity', 'Price', 'Total'], invoice.lines));
  } catch (error) {
    box.append(el('p', error.message, { class: 'bad' }));
  }
  const source = el('details');
  const pre = el('pre');
  pre.innerHTML = highlight(xml, 'xml'); // highlight() escapes its input
  source.append(el('summary', 'XML source'), pre);
  box.append(source);
  return box;
}

let previousUrl;

export function documentViewer({ name, base64 }) {
  const bytes = bytesOf(base64);
  const box = el('div');
  box.append(el('h3', name));
  if (/\.xml$/i.test(name)) {
    box.append(xmlView(new TextDecoder('utf-8').decode(bytes)));
  } else if (/\.pdf$/i.test(name)) {
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    previousUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    box.append(el('iframe', null, { src: previousUrl, title: name, class: 'pdf' }));
    const xml = embeddedInvoiceXml(bytes);
    if (xml) box.append(el('p', 'This PDF carries an embedded electronic invoice (ZUGFeRD / Factur-X).', { class: 'ok' }), xmlView(xml));
  } else {
    box.append(el('p', 'Preview is available for PDF and XML files.', { class: 'hint' }));
  }
  return box;
}
