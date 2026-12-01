// Test invoice generator. One data model produces both the PDF and the expected result,
// so the expectation cannot drift from what is printed. All companies are test data.
const DAY = 86_400_000;

// The recipient is the demo company the Invoice subsystem already recognised.
export const RECIPIENT = { name: 'Contelo GmbH', street: 'Europaallee 5', zip: '66113', city: 'Saarbrücken', vatId: 'DE123456987' };

export const VENDORS = {
  // Demo vendor of this installation: DocXtractor matched it to a vendor number.
  computerblitz: { name: 'Computerblitz OHG', street: 'Göppinger Straße 15', zip: '70121', city: 'Stuttgart', vatId: 'DE654987321', taxNo: '3498382', bank: '68050000', account: '4000445180', bic: 'FRSPDE66XXX', known: true },
  nordlicht: { name: 'Nordlicht Bürobedarf GmbH', street: 'Hafenweg 21', zip: '24103', city: 'Kiel', vatId: 'DE811234567', taxNo: '20/112/40817', bank: '21050000', account: '1002345678', bic: 'HSHNDEHHXXX' },
  alpenwerk: { name: 'Alpenwerk Technik AG', street: 'Isarstraße 8', zip: '83646', city: 'Bad Tölz', vatId: 'DE298765431', taxNo: '139/118/70022', bank: '70054306', account: '0055012345', bic: 'BYLADEM1WOR' },
  rheinpapier: { name: 'Rheinpapier Handels KG', street: 'Uferstraße 112', zip: '50996', city: 'Köln', vatId: 'DE176543298', taxNo: '219/5782/1043', bank: '37050198', account: '1900456712', bic: 'COLSDE33XXX' },
  gruenstrom: { name: 'Grünstrom Service GmbH', street: 'Lindenallee 3', zip: '04109', city: 'Leipzig', vatId: 'DE320987654', taxNo: '231/117/05530', bank: '86055592', account: '1100887766', bic: 'WELADE8LXXX' },
};

const PRODUCTS = [
  ['A-1001', 'Monitor 27 Zoll', 219.00], ['A-1002', 'Tastatur kabellos', 49.90], ['A-1003', 'Maus ergonomisch', 34.50],
  ['A-1004', 'Dockingstation USB-C', 139.00], ['A-1005', 'Headset Stereo', 79.00], ['A-1006', 'Netzwerkkabel 5 m', 8.40],
  ['B-2001', 'Kopierpapier A4 Karton', 28.75], ['B-2002', 'Aktenordner 10er Pack', 19.90], ['B-2003', 'Fachbuch Archivierung', 42.80],
  ['C-3001', 'Wartung Serverraum', 480.00], ['C-3002', 'Montagestunde Techniker', 85.00], ['C-3003', 'Anfahrtspauschale', 65.00],
];

const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function germanIban(bankCode, account) {
  const bban = `${bankCode}${String(account).padStart(10, '0')}`;
  const check = 98n - (BigInt(`${bban}131400`) % 97n);
  return `DE${String(check).padStart(2, '0')}${bban}`;
}

export const isoDate = (date) => date.toISOString().slice(0, 10);
export const germanDate = (iso) => iso.split('-').reverse().join('.');
export const germanAmount = (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function totals(items) {
  const byRate = new Map();
  for (const item of items) byRate.set(item.rate, round((byRate.get(item.rate) ?? 0) + item.total));
  const taxes = [...byRate].sort((a, b) => b[0] - a[0]).map(([rate, net]) => ({ rate, net, tax: round((net * rate) / 100) }));
  const net = round(taxes.reduce((sum, t) => sum + t.net, 0));
  const tax = round(taxes.reduce((sum, t) => sum + t.tax, 0));
  return { taxes, net, tax, gross: round(net + tax) };
}

export function buildInvoice({ id, title, purpose, vendor, number, lines, daysAgo = 3, dueDays = 14, creditNote = false }, now = new Date()) {
  const seller = typeof vendor === 'string' ? VENDORS[vendor] : vendor;
  const items = lines.map(([article, description, quantity, price, rate], i) => ({
    position: i + 1, article, description, quantity, price: round(price), rate, total: round(quantity * price),
  }));
  const date = new Date(now.getTime() - daysAgo * DAY);
  return {
    id, title, purpose, creditNote, number, currency: 'EUR',
    date: isoDate(date),
    deliveryDate: isoDate(new Date(date.getTime() - 2 * DAY)),
    dueDate: isoDate(new Date(date.getTime() + dueDays * DAY)),
    dueDays,
    vendor: { ...seller, iban: germanIban(seller.bank, seller.account) },
    recipient: RECIPIENT,
    items,
    totals: totals(items),
  };
}

const pick = (n, count, rate) => PRODUCTS.slice(n, n + count).map(([a, d, p], i) => [a, d, (i % 3) + 1, p, rate]);

// The five reference cases. Dates are relative to "now", so they are always recent.
export function sampleInvoices(now = new Date()) {
  const year = now.getUTCFullYear();
  return [
    { id: 'case-1', title: 'Known vendor, 19 % VAT', purpose: 'Baseline: the vendor exists in the demo master data.', vendor: 'computerblitz', number: `CB-${year}-10481`, lines: pick(0, 3, 19), daysAgo: 2 },
    { id: 'case-2', title: 'Unknown vendor, 7 % VAT', purpose: 'Shows what is read when the vendor is not in the master data.', vendor: 'rheinpapier', number: `RP${year}00372`, lines: pick(6, 3, 7), daysAgo: 5, dueDays: 30 },
    { id: 'case-3', title: 'Mixed VAT 19 % and 7 %', purpose: 'Two tax rates must be separated.', vendor: 'nordlicht', number: `NB-${year}-0955`, lines: [...pick(0, 2, 19), ...pick(6, 2, 7)], daysAgo: 6 },
    { id: 'case-4', title: 'Many line items, four-digit totals', purpose: 'Table extraction and thousands separators.', vendor: 'alpenwerk', number: `AW${year}-7731`, lines: pick(0, 12, 19), daysAgo: 8, dueDays: 21 },
    { id: 'case-5', title: 'Credit note', purpose: 'Document recognised as a credit note.', vendor: 'gruenstrom', number: `GS-${year}-G0042`, lines: [['C-3002', 'Gutschrift Montagestunde', 2, 85, 19], ['C-3003', 'Gutschrift Anfahrtspauschale', 1, 65, 19]], daysAgo: 1, creditNote: true },
  ].map((spec) => buildInvoice(spec, now));
}

// Random but reproducible invoices for free testing.
export function randomInvoice({ vendor = 'nordlicht', items = 3, rate = 19, seed = 1, daysAgo = 3, creditNote = false, number } = {}, now = new Date()) {
  if (!VENDORS[vendor]) throw new Error(`Unknown vendor: ${vendor}`);
  if (![19, 7, 0, 'mixed'].includes(rate)) throw new Error('VAT rate must be 19, 7, 0 or "mixed"');
  const count = Math.min(Math.max(Number.parseInt(items, 10) || 1, 1), 20);
  let state = (Number.parseInt(seed, 10) || 1) >>> 0;
  const next = (max) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * max);
  };
  const lines = Array.from({ length: count }, (_, i) => {
    const [article, description, price] = PRODUCTS[next(PRODUCTS.length)];
    return [article, description, 1 + next(5), price, rate === 'mixed' ? [19, 7][i % 2] : rate];
  });
  const text = String(number || `T${now.getUTCFullYear()}-${String(10000 + next(89999))}`);
  if (!/^[\w./-]{1,30}$/.test(text)) throw new Error('The invoice number may contain letters, digits, . / _ and -');
  return buildInvoice({
    id: `random-${seed}`, title: 'Generated invoice', purpose: 'Created by the generator.', vendor, number: text, lines,
    daysAgo: Math.min(Math.max(Number(daysAgo) || 0, 0), 60), creditNote: Boolean(creditNote),
  }, now);
}

// Field names of the DocXtractor analysis result, with the kind of comparison.
export function expectedDocXtractor(inv) {
  const rows = [
    ['INV_NUMBER', inv.number, 'code'], ['INV_DATE', inv.date, 'date'], ['INV_DELIVERY_DATE', inv.deliveryDate, 'date'],
    ['INV_AMOUNT', inv.totals.gross, 'amount'], ['INV_CURRENCY', inv.currency, 'text'],
    ['INV_CREDIT_NOTE', inv.creditNote ? 1 : 0, 'amount'],
    ...inv.totals.taxes.flatMap((t, i) => [
      [`INV_NET_AMOUNT${i + 1}`, t.net, 'amount'], [`INV_TAX_RATE${i + 1}`, t.rate, 'amount'], [`INV_TAX_AMOUNT${i + 1}`, t.tax, 'amount'],
    ]),
    ['VE_NAME', inv.vendor.name, 'text'], ['VE_STREET', inv.vendor.street, 'text'], ['VE_ZIPCODE', inv.vendor.zip, 'code'],
    ['VE_CITY', inv.vendor.city, 'text'], ['VE_VAT_ID_NO', inv.vendor.vatId, 'code'], ['VE_IBAN', inv.vendor.iban, 'code'],
    ['RE_NAME', inv.recipient.name, 'text'], ['InvoiceItems (rows)', inv.items.length, 'amount'],
  ];
  return rows.map(([field, expected, kind]) => ({ field, expected, kind }));
}

// Metadata names written by ELO for DATEV.
export function expectedElo(inv) {
  return [
    ['ACCOUNTING_NUMBER', inv.number, 'code'], ['ACCOUNTING_DATE', inv.date, 'date'], ['ACCOUNTING_DUE_DATE', inv.dueDate, 'date'],
    ['ACCOUNTING_DELIVERY_DATE', inv.deliveryDate, 'date'], ['ACCOUNTING_NET_AMOUNT', inv.totals.net, 'amount'],
    ['ACCOUNTING_TOTAL_AMOUNT', inv.totals.gross, 'amount'], ['ACCOUNTING_CURRENCY_CODE', inv.currency, 'text'],
  ].map(([field, expected, kind]) => ({ field, expected, kind }));
}

// The Textreader returns plain text: each expected value must appear as printed.
export function expectedText(inv) {
  return [
    ['Invoice number', inv.number], ['Invoice date', germanDate(inv.date)], ['Delivery date', germanDate(inv.deliveryDate)],
    ['Net total', germanAmount(inv.totals.net)], ['Gross total', germanAmount(inv.totals.gross)],
    ...inv.totals.taxes.map((t) => [`VAT ${t.rate} %`, germanAmount(t.tax)]),
    ['Vendor name', inv.vendor.name], ['Vendor street', inv.vendor.street], ['Vendor city', `${inv.vendor.zip} ${inv.vendor.city}`],
    ['Vendor VAT ID', inv.vendor.vatId], ['IBAN', inv.vendor.iban], ['Recipient', inv.recipient.name],
    ['Last article', inv.items.at(-1).article],
  ].map(([field, expected]) => ({ field, expected, kind: 'contains' }));
}

// ---------------------------------------------------------------- PDF
// Digit-accurate Helvetica widths are enough to right-align amounts.
const textWidth = (text, size) => [...text].reduce((w, c) => w + (/[.,: ]/.test(c) ? 278 : c === '-' ? 333 : /\d/.test(c) ? 556 : /[A-ZÄÖÜ]/.test(c) ? 680 : 520), 0) * (size / 1000);
const pdfString = (text) => `(${String(text).replace(/€/g, '\u0080').replace(/[\\()]/g, '\\$&')})`;

export function invoicePdf(inv, { attachment } = {}) {
  const ops = [];
  const text = (x, y, value, size = 10, bold = false) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td ${pdfString(value)} Tj ET`);
  const right = (x, y, value, size = 10, bold = false) => text(x - textWidth(String(value), size), y, value, size, bold);
  const line = (y) => ops.push(`0.5 w 50 ${y} m 545 ${y} l S`);
  const v = inv.vendor;
  const r = inv.recipient;

  text(50, 792, v.name, 17, true);
  text(50, 776, `${v.street}, ${v.zip} ${v.city}`, 9);
  text(50, 764, `USt-IdNr.: ${v.vatId}    Steuernummer: ${v.taxNo}`, 9);

  text(50, 724, `${v.name} · ${v.street} · ${v.zip} ${v.city}`, 7);
  [r.name, r.street, `${r.zip} ${r.city}`].forEach((value, i) => text(50, 708 - i * 14, value, 11));
  text(50, 666, `USt-IdNr. Empfänger: ${r.vatId}`, 8);

  const label = inv.creditNote ? 'Gutschrift' : 'Rechnung';
  text(50, 628, label, 20, true);
  const meta = [
    [inv.creditNote ? 'Gutschrift-Nr.:' : 'Rechnungs-Nr.:', inv.number],
    [inv.creditNote ? 'Gutschriftsdatum:' : 'Rechnungsdatum:', germanDate(inv.date)],
    ['Lieferdatum:', germanDate(inv.deliveryDate)],
  ];
  meta.forEach(([k, value], i) => {
    text(350, 712 - i * 15, k, 10);
    right(545, 712 - i * 15, value, 10, true);
  });

  let y = 596;
  text(50, y, 'Pos', 9, true); text(78, y, 'Artikelnr.', 9, true); text(140, y, 'Beschreibung', 9, true);
  right(360, y, 'Menge', 9, true); right(430, y, 'Einzelpreis', 9, true); right(475, y, 'USt', 9, true); right(545, y, 'Gesamt', 9, true);
  line(y - 5);
  y -= 20;
  for (const item of inv.items) {
    text(50, y, String(item.position), 9); text(78, y, item.article, 9); text(140, y, item.description, 9);
    right(360, y, String(item.quantity), 9); right(430, y, germanAmount(item.price), 9); right(475, y, `${item.rate} %`, 9); right(545, y, germanAmount(item.total), 9);
    y -= 15;
  }
  line(y + 5);
  y -= 14;
  const sum = (k, value, bold = false) => {
    text(330, y, k, 10, bold);
    right(545, y, `${value} EUR`, 10, bold);
    y -= 16;
  };
  sum('Nettobetrag', germanAmount(inv.totals.net));
  for (const t of inv.totals.taxes) sum(`USt ${t.rate} % auf ${germanAmount(t.net)}`, germanAmount(t.tax));
  sum(inv.creditNote ? 'Gutschriftsbetrag' : 'Rechnungsbetrag', germanAmount(inv.totals.gross), true);

  y -= 14;
  text(50, y, inv.creditNote ? 'Der Betrag wird Ihrem Konto gutgeschrieben.' : `Zahlbar bis ${germanDate(inv.dueDate)} ohne Abzug (${inv.dueDays} Tage netto).`, 10);
  text(50, 92, `Bankverbindung: IBAN ${v.iban}   BIC ${v.bic}`, 9);
  text(50, 78, `${v.name}, ${v.street}, ${v.zip} ${v.city}`, 8);
  text(50, 58, 'TESTBELEG - fiktive Daten zum Testen, keine Zahlung leisten', 8, true);

  const content = Buffer.from(ops.join('\n'), 'latin1');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${content.length} >>\nstream\n${content.toString('latin1')}\nendstream`,
  ];
  if (attachment) {
    // Hybrid invoice: the XML travels inside the PDF as an associated file (Factur-X / ZUGFeRD layout).
    // PDF/A-3 conformance (fonts, colour profile) is not claimed.
    const xml = Buffer.from(attachment.xml, 'utf8');
    const xmp = Buffer.from(`<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`, 'utf8');
    objects[0] = '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(factur-x.xml) 8 0 R] >> >> /AF [8 0 R] /Metadata 9 0 R >>';
    objects.push(
      `<< /Type /EmbeddedFile /Subtype /text#2Fxml /Length ${xml.length} /Params << /Size ${xml.length} >> >>\nstream\n${xml.toString('latin1')}\nendstream`,
      '<< /Type /Filespec /F (factur-x.xml) /UF (factur-x.xml) /AFRelationship /Alternative /EF << /F 7 0 R /UF 7 0 R >> >>',
      `<< /Type /Metadata /Subtype /XML /Length ${xmp.length} >>\nstream\n${xmp.toString('latin1')}\nendstream`,
    );
  }
  let pdf = '%PDF-1.4\n%âãÏÓ\n';
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

export function packageInvoice(inv) {
  return {
    invoice: inv,
    fileName: `${inv.id}_${inv.number.replace(/[^\w-]/g, '_')}.pdf`,
    base64: invoicePdf(inv).toString('base64'),
    expected: { docxtractor: expectedDocXtractor(inv), elo: expectedElo(inv), textreader: expectedText(inv) },
  };
}
