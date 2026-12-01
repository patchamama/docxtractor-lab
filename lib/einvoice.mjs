// Electronic invoices: UN/CEFACT Cross Industry Invoice (used by XRechnung CII and ZUGFeRD / Factur-X).
// The XML follows the EN 16931 structure but is not validated against the official schema or Schematron.
import { invoicePdf, packageInvoice } from './invoice.mjs';

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const money = (n) => Number(n).toFixed(2);
const ymd = (iso) => iso.replaceAll('-', '');
const XRECHNUNG = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
const ZUGFERD = 'urn:cen.eu:en16931:2017';

const dateTime = (tag, iso) => `<ram:${tag}><udt:DateTimeString format="102">${ymd(iso)}</udt:DateTimeString></ram:${tag}>`;
const party = (tag, p) => `      <ram:${tag}>
        <ram:Name>${esc(p.name)}</ram:Name>
        <ram:PostalTradeAddress><ram:PostcodeCode>${esc(p.zip)}</ram:PostcodeCode><ram:LineOne>${esc(p.street)}</ram:LineOne><ram:CityName>${esc(p.city)}</ram:CityName><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${esc(p.vatId)}</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:${tag}>`;

export function ciiXml(inv, { profile = 'xrechnung' } = {}) {
  const lines = inv.items.map((i) => `    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>${i.position}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:SellerAssignedID>${esc(i.article)}</ram:SellerAssignedID><ram:Name>${esc(i.description)}</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${money(i.price)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">${i.quantity}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${i.rate ? 'S' : 'Z'}</ram:CategoryCode><ram:RateApplicablePercent>${i.rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${money(i.total)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`).join('\n');
  const taxes = inv.totals.taxes.map((t) => `      <ram:ApplicableTradeTax><ram:CalculatedAmount>${money(t.tax)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>${money(t.net)}</ram:BasisAmount><ram:CategoryCode>${t.rate ? 'S' : 'Z'}</ram:CategoryCode><ram:RateApplicablePercent>${t.rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- TEST DOCUMENT with fictitious data. Do not pay. -->
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${profile === 'zugferd' ? ZUGFERD : XRECHNUNG}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${esc(inv.number)}</ram:ID>
    <ram:TypeCode>${inv.creditNote ? 381 : 380}</ram:TypeCode>
    ${dateTime('IssueDateTime', inv.date)}
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
${lines}
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>TEST-0000</ram:BuyerReference>
${party('SellerTradeParty', inv.vendor)}
${party('BuyerTradeParty', inv.recipient)}
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery><ram:ActualDeliverySupplyChainEvent>${dateTime('OccurrenceDateTime', inv.deliveryDate)}</ram:ActualDeliverySupplyChainEvent></ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>${inv.currency}</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${inv.vendor.iban}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount><ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>${inv.vendor.bic}</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution></ram:SpecifiedTradeSettlementPaymentMeans>
${taxes}
      <ram:SpecifiedTradePaymentTerms>${dateTime('DueDateDateTime', inv.dueDate)}</ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${money(inv.totals.net)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${money(inv.totals.net)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${inv.currency}">${money(inv.totals.tax)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${money(inv.totals.gross)}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${money(inv.totals.gross)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
}

export const zugferdPdf = (inv) => invoicePdf(inv, { attachment: { xml: ciiXml(inv, { profile: 'zugferd' }) } });

// Returns the XML embedded by zugferdPdf (uncompressed associated file).
export function embeddedXml(pdf) {
  const match = pdf.toString('latin1').match(/\/Type \/EmbeddedFile[^>]*(?:>>)?[\s\S]*?stream\n([\s\S]*?)\nendstream/);
  return match ? Buffer.from(match[1], 'latin1').toString('utf8') : null;
}

// Packages an invoice in the requested format with the same expectations.
export function packageAs(inv, format = 'pdf') {
  const base = packageInvoice(inv);
  if (format === 'pdf') return { ...base, format };
  const stem = base.fileName.replace(/\.pdf$/, '');
  if (format === 'zugferd') return { ...base, format, fileName: `${stem}_zugferd.pdf`, base64: zugferdPdf(inv).toString('base64'), xml: ciiXml(inv, { profile: 'zugferd' }) };
  if (format === 'xml') {
    const xml = ciiXml(inv);
    // Plain-text expectations use the XML notation (ISO dates, decimal point).
    const textreader = [
      ['Invoice number', inv.number], ['Invoice date', inv.date.replaceAll('-', '')], ['Gross total', inv.totals.gross.toFixed(2)],
      ['Net total', inv.totals.net.toFixed(2)], ['Vendor name', inv.vendor.name], ['Vendor VAT ID', inv.vendor.vatId], ['IBAN', inv.vendor.iban], ['Recipient', inv.recipient.name],
    ].map(([field, expected]) => ({ field, expected, kind: 'contains' }));
    return { ...base, format, fileName: `${stem}.xml`, base64: Buffer.from(xml, 'utf8').toString('base64'), xml, expected: { ...base.expected, textreader } };
  }
  throw new Error('Format must be pdf, xml or zugferd');
}
