// The text lines of an invoice, laid out top to bottom, for painting it as an image (the browser draws them
// on a canvas). A scan of this image is what the OCR is tested with.
import { germanAmount, germanDate } from './invoice.mjs';

export function invoiceImageLines(inv) {
  const eur = (n) => `${germanAmount(n)} EUR`;
  const lines = [
    { text: inv.vendor.name, size: 40, bold: true },
    { text: `${inv.vendor.street}, ${inv.vendor.zip} ${inv.vendor.city}` },
    { text: `USt-IdNr.: ${inv.vendor.vatId}` },
    { gap: true },
    { text: inv.recipient.name }, { text: inv.recipient.street }, { text: `${inv.recipient.zip} ${inv.recipient.city}` },
    { gap: true },
    { text: inv.creditNote ? 'Gutschrift' : 'Rechnung', size: 34, bold: true },
    { text: `Rechnungs-Nr.: ${inv.number}` },
    { text: `Rechnungsdatum: ${germanDate(inv.date)}` },
    { text: `Lieferdatum: ${germanDate(inv.deliveryDate)}` },
    { gap: true },
    ...inv.items.map((i) => ({ text: `${i.position}  ${i.article}  ${i.description}   ${i.quantity} x ${germanAmount(i.price)} EUR   ${eur(i.total)}` })),
    { gap: true },
    { text: `Nettobetrag: ${eur(inv.totals.net)}` },
    ...inv.totals.taxes.map((t) => ({ text: `MwSt ${t.rate} %: ${eur(t.tax)}` })),
    { text: `Rechnungsbetrag: ${eur(inv.totals.gross)}`, bold: true },
    { gap: true },
    { text: `IBAN: ${inv.vendor.iban}` },
  ];
  return lines;
}
