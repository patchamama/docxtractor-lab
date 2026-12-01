// Builds the Standard XML Import request: stack ID, file names and import.xml.
const escapeXml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

export const ALLOWED_SUFFIXES = ['pdf', 'tif', 'tiff', 'xml', 'jpg', 'png'];

export function createStackId(now = new Date(), index = 0) {
  return `LAB_${now.toISOString().replace(/\D/g, '').slice(0, 17)}_${index}`;
}

export function safeFileName(name, index) {
  const suffix = String(name).split('.').pop().toLowerCase();
  if (!ALLOWED_SUFFIXES.includes(suffix)) throw new Error(`Unsupported file type: ${name}`);
  return `${String(index).padStart(4, '0')}.${suffix}`;
}

export function buildImportXml({ stackId, subsystem, category, priority = 5, fileNames }) {
  const level = Math.min(Math.max(Number.parseInt(priority, 10) || 5, 1), 9);
  const images = fileNames.map((file, i) => `  <IMAGE DocID="${i}" ImageID="${i}" LocationID="${escapeXml(file)}"/>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<STACK Category="${escapeXml(category)}" LocationType="File" Priority="${level}" StackID="${escapeXml(stackId)}" SubSystem="${escapeXml(subsystem)}">`,
    ...images,
    '</STACK>',
    '',
  ].join('\n');
}

// One stack per invoice by default, so results stay comparable; "batch" puts all files in one stack.
export function planStacks(files, { mode = 'one-per-file', subsystem, category, priority, now = new Date() }) {
  if (!files?.length) throw new Error('No files selected');
  if (!subsystem || !category) throw new Error('Subsystem and category are required');
  const groups = mode === 'batch' ? [files] : files.map((f) => [f]);
  return groups.map((group, g) => {
    const stackId = createStackId(now, g);
    const named = group.map((f, i) => ({ name: safeFileName(f.name, i), originalName: f.name, base64: f.base64 }));
    return {
      stackId,
      subsystem,
      category,
      files: named,
      importXml: buildImportXml({ stackId, subsystem, category, priority, fileNames: named.map((f) => f.name) }),
    };
  });
}

// Maps trigger and result files to the phase drawn in the flow diagram.
export function describeState(triggers = [], results = []) {
  const states = triggers.map((t) => t.state.toLowerCase());
  if (states.includes('sf_import_reading_error')) return { phase: 'import-error', step: 2, done: true };
  if (states.includes('sf_export_writing_error')) return { phase: 'export-error', step: 5, done: true };
  if (states.includes('sf_export_finished')) return { phase: 'exported', step: 5, done: true };
  if (results.some((r) => r.name.endsWith('.json'))) return { phase: 'analysed', step: 4, done: true };
  if (states.includes('sf_import_finished')) return { phase: 'analysing', step: 3, done: false };
  if (states.includes('sf_import_reading')) return { phase: 'importing', step: 2, done: false };
  if (states.includes('sf_import_start')) return { phase: 'waiting-for-importer', step: 1, done: false };
  return { phase: 'unknown', step: 0, done: false };
}
