// Normalises DocXtractor results (lab analysis JSON and Standard XML export) for display.
export function decodeText(base64) {
  const buffer = Buffer.from(base64, 'base64');
  const head = buffer.subarray(0, 200).toString('latin1');
  const latin = /encoding=["'](iso-8859-1|windows-1252)["']/i.test(head);
  return buffer.toString(latin ? 'latin1' : 'utf8').replace(/^﻿/, '').replace(/\0+$/, '');
}

function toField(f) {
  return {
    name: f.name,
    value: f.value ?? '',
    verified: Boolean(f.verified),
    visible: f.visible !== false,
    checkState: f.checkState ?? '',
    alteredBy: [f.alteredBy ?? []].flat().join(', '),
    page: f.geo?.pageIndex ?? null,
    geo: f.geo && f.geo.top !== undefined ? f.geo : null,
  };
}

export function parseAnalysisJson(text) {
  const result = JSON.parse(text)?.data?.analyseresult;
  if (!result) throw new Error('Not a DocXtractor analysis result');
  const { fields = {}, tables = {}, ...meta } = result;
  return {
    meta,
    fields: Object.values(fields).map(toField).sort((a, b) => a.name.localeCompare(b.name)),
    tables: Object.values(tables).map((table) => ({
      name: table.name,
      columns: table.columns ?? [],
      // The product numbers rows from 1, so the array starts with an empty slot.
      rows: (table.rows ?? []).filter(Boolean).map((row) => (table.columns ?? []).map((c) => row.fields?.[c]?.value ?? '')),
    })),
  };
}

// The export XML layout depends on the subsystem, so it is flattened generically:
// every element that carries a name attribute becomes one row.
export function flattenExportXml(text) {
  const unescape = (s) => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e]);
  const rows = [];
  for (const [, element, attributeText] of text.matchAll(/<([A-Za-z_][\w.-]*)((?:\s+[\w:.-]+="[^"]*")*)\s*\/?>/g)) {
    const attributes = Object.fromEntries([...attributeText.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, k, v]) => [k, unescape(v)]));
    const name = attributes.Name ?? attributes.name ?? attributes.Key;
    if (name) rows.push({ element, name, value: attributes.Value ?? attributes.value ?? '', attributes });
  }
  return rows;
}

export function readResults(results = []) {
  return results.map((r) => {
    const raw = decodeText(r.base64);
    const entry = { name: r.name, path: r.path, raw };
    try {
      if (r.name.endsWith('.json')) entry.analysis = parseAnalysisJson(raw);
      else entry.xmlRows = flattenExportXml(raw);
    } catch (error) {
      entry.error = error.message;
    }
    return entry;
  });
}
