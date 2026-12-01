// Compares expected invoice values with what an engine returned. Used by the browser and by tests.
const squeeze = (s) => String(s).normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const asCode = (s) => squeeze(s).replace(/ /g, '');
const asDate = (s) => String(s).replace(/\D/g, '');

// Accepts 1.234,56 as well as 1234.56.
export function asNumber(value) {
  let text = String(value).replace(/[^\d,.-]/g, '');
  if (/,\d{1,2}$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');
  else text = text.replace(/,/g, '');
  return text === '' ? Number.NaN : Number(text);
}

function matches(kind, expected, actual) {
  if (kind === 'amount') return Math.abs(asNumber(actual) - Number(expected)) < 0.005;
  if (kind === 'date') return asDate(actual) === asDate(expected);
  if (kind === 'code') return asCode(actual) === asCode(expected);
  return squeeze(actual) === squeeze(expected);
}

// "actual" is a name -> value object, or the full text for kind "contains".
export function evaluate(expectations, actual) {
  const text = typeof actual === 'string' ? squeeze(actual) : null;
  const compactText = text?.replace(/ /g, '');
  const rows = expectations.map(({ field, expected, kind }) => {
    if (kind === 'contains') {
      const found = text.includes(squeeze(expected)) || compactText.includes(asCode(expected));
      return { field, expected, actual: found ? 'found in text' : '', status: found ? 'match' : 'missing' };
    }
    const value = actual[field];
    const empty = value === undefined || value === null || String(value) === '';
    // A credit note may carry negative or positive amounts depending on the subsystem; sign is not normalised.
    return { field, expected, actual: empty ? '' : value, status: empty ? 'missing' : matches(kind, expected, value) ? 'match' : 'mismatch' };
  });
  const matched = rows.filter((r) => r.status === 'match').length;
  return { rows, matched, total: rows.length, percent: rows.length ? Math.round((matched / rows.length) * 100) : 0 };
}

// Turns a parsed DocXtractor analysis into the name -> value object used above.
export function analysisValues(analysis) {
  const values = Object.fromEntries(analysis.fields.map((f) => [f.name, f.value]));
  const items = analysis.tables.find((t) => t.name === 'InvoiceItems');
  values['InvoiceItems (rows)'] = items ? items.rows.length : '';
  return values;
}
