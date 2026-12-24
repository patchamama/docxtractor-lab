// Choices shared by the pages: the subsystems the Exchange tab offers and the formats of the ABBYY conversion.

// Used when the machine cannot be asked: the two subsystems this lab was tested with.
const TESTED = ['Invoice', 'Order'];

// The Exchange channel needs the smartBlock StdXmlImport. `subsystems` comes from /api/status.
export function exchangeSubsystems(subsystems) {
  const found = [subsystems ?? []].flat().filter((s) => s?.name);
  if (!found.length) return TESTED.map((name) => ({ name, category: name, usable: true, label: name }));
  return found.map((s) => {
    const usable = [s.blocks ?? []].flat().includes('StdXmlImport');
    const categories = [s.categories ?? []].flat().filter(Boolean);
    return { name: s.name, category: categories.includes(s.name) ? s.name : categories[0] ?? s.name, usable, label: usable ? s.name : `${s.name} (no StdXmlImport)` };
  });
}

// id, label, ticked at first, media type
export const DIRECT_FORMATS = [
  ['docx', 'Word (.docx)', true, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['html', 'HTML', true, 'text/html'],
  ['md', 'Markdown (.md)', true, 'text/markdown'],
  ['rtf', 'RTF', false, 'application/rtf'],
  ['xlsx', 'Excel (.xlsx)', false, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['odt', 'OpenDocument (.odt)', false, 'application/vnd.oasis.opendocument.text'],
  ['txt', 'Text (.txt)', false, 'text/plain'],
];
export const mediaTypeOf = (format) => DIRECT_FORMATS.find(([id]) => id === format)?.[3] ?? 'application/octet-stream';
