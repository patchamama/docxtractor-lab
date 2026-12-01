// Builds the animated flow diagram of the READMEs, one SVG per language.
// SVG animations (SMIL) play inside an <img>, so they also work on GitHub.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const LANGUAGES = ['en', 'es', 'de'];
const SECONDS = 9; // per scenario

const W = 190;
const H = 62;
const BOXES = {
  workflow: { x: 30, y: 90, title: { en: 'ELO workflow', es: 'Workflow de ELO', de: 'ELO-Workflow' }, detail: { en: 'node or ribbon button', es: 'nodo o botón del menú', de: 'Knoten oder Ribbon-Button' } },
  client: { x: 30, y: 200, title: { en: 'Script or app', es: 'Script o aplicación', de: 'Skript oder App' }, detail: { en: 'IX REST, curl, this lab', es: 'IX REST, curl, este lab', de: 'IX-REST, curl, dieses Lab' } },
  disk: { x: 30, y: 310, title: { en: 'Files on disk', es: 'Archivos en disco', de: 'Dateien auf Platte' }, detail: { en: 'scanner, share, script', es: 'escáner, carpeta, script', de: 'Scanner, Freigabe, Skript' } },
  elo: { x: 305, y: 145, title: { en: 'ELO Indexserver', es: 'ELO Indexserver', de: 'ELO Indexserver' }, detail: { en: 'documents and metadata', es: 'documentos y metadatos', de: 'Dokumente und Metadaten' } },
  exchange: { x: 305, y: 310, title: { en: 'Exchange folder', es: 'Carpeta Exchange', de: 'Exchange-Verzeichnis' }, detail: { en: 'import.xml + trigger file', es: 'import.xml + archivo trigger', de: 'import.xml + Triggerdatei' } },
  textreader: { x: 580, y: 80, title: { en: 'ELO Textreader', es: 'ELO Textreader', de: 'ELO Textreader' }, detail: { en: 'OCR: plain text only', es: 'OCR: solo texto plano', de: 'OCR: nur Klartext' } },
  docxtractor: { x: 580, y: 255, title: { en: 'DocXtractor', es: 'DocXtractor', de: 'DocXtractor' }, detail: { en: 'classify and extract fields', es: 'clasifica y extrae campos', de: 'klassifiziert und extrahiert' } },
  verifier: { x: 835, y: 175, title: { en: 'AutoVerifier', es: 'AutoVerifier', de: 'AutoVerifier' }, detail: { en: 'learn file <GUID>.xml', es: 'learn file <GUID>.xml', de: 'Lerndatei <GUID>.xml' } },
  sql: { x: 835, y: 310, title: { en: 'SQL Server', es: 'SQL Server', de: 'SQL Server' }, detail: { en: 'master and learn tables', es: 'datos maestros y aprendizaje', de: 'Stamm- und Lerndaten' } },
};

const t = (en, es, de) => ({ en, es, de });
export const SCENARIOS = [
  { id: 'textreader-api', color: '#7b4fd0', path: ['client', 'elo', 'textreader', 'elo', 'client'],
    title: t('1. Textreader from a script', '1. Textreader desde un script', '1. Textreader per Skript'),
    text: t('Upload to ELO, ask for the full text: you get text, not invoice fields.', 'Se sube a ELO y se pide el texto completo: devuelve texto, no campos.', 'Nach ELO laden, Volltext anfordern: Ergebnis ist Text, keine Felder.') },
  { id: 'disk', color: '#0b7a75', path: ['disk', 'exchange', 'docxtractor', 'exchange', 'disk'],
    title: t('2. DocXtractor from files on disk', '2. DocXtractor desde archivos en disco', '2. DocXtractor per Datei'),
    text: t('Copy the PDF and import.xml, create the trigger, read the result XML.', 'Se copian el PDF e import.xml, se crea el trigger y se lee el XML.', 'PDF und import.xml ablegen, Trigger anlegen, Ergebnis-XML lesen.') },
  { id: 'workflow', color: '#1565c0', path: ['workflow', 'elo', 'exchange', 'docxtractor', 'elo'],
    title: t('3. DocXtractor from a workflow (Invoice)', '3. DocXtractor desde un workflow (Invoice)', '3. DocXtractor aus dem Workflow (Invoice)'),
    text: t('The export node writes to the Exchange folder; fields return to ELO.', 'El nodo de exportación escribe en Exchange; los campos vuelven a ELO.', 'Der Export-Knoten schreibt ins Exchange-Verzeichnis; Felder gehen zurück.') },
  { id: 'datev', color: '#a96300', path: ['workflow', 'elo', 'docxtractor', 'sql', 'docxtractor', 'elo'],
    title: t('4. ELO for DATEV (Invoice4Datev)', '4. ELO for DATEV (Invoice4Datev)', '4. ELO for DATEV (Invoice4Datev)'),
    text: t('DX_STATUS = Start: DocXtractor fetches the document from ELO itself.', 'DX_STATUS = Start: DocXtractor va a buscar el documento a ELO.', 'DX_STATUS = Start: DocXtractor holt das Dokument selbst aus ELO.') },
  { id: 'learning', color: '#1b7f3b', path: ['workflow', 'elo', 'verifier', 'docxtractor', 'sql'],
    title: t('5. Learning after the formal check', '5. Aprendizaje tras la revisión formal', '5. Lernen nach der formellen Prüfung'),
    text: t('The learn file verifies the stack; the LearnModule stores it in SQL.', 'El learn file verifica el lote; el LearnModule lo guarda en SQL.', 'Die Lerndatei verifiziert den Stapel; das LearnModule speichert in SQL.') },
];

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// A smooth line between the centres of consecutive boxes; return trips bend the other way.
function route(ids) {
  const centre = (id) => [BOXES[id].x + W / 2, BOXES[id].y + H / 2];
  let d = `M ${centre(ids[0]).join(' ')}`;
  for (let i = 1; i < ids.length; i += 1) {
    const [x1, y1] = centre(ids[i - 1]);
    const [x2, y2] = centre(ids[i]);
    const length = Math.hypot(x2 - x1, y2 - y1);
    const bend = 26;
    d += ` Q ${Math.round((x1 + x2) / 2 - ((y2 - y1) / length) * bend)} ${Math.round((y1 + y2) / 2 + ((x2 - x1) / length) * bend)} ${x2} ${y2}`;
  }
  return d;
}

export function buildAnimation(lang) {
  const total = SCENARIOS.length * SECONDS;
  const share = 1 / SCENARIOS.length;
  const fixed = (n) => Number(n.toFixed(4));
  // Visible only during its own slot of the loop.
  const visible = (i) => {
    const times = [0, fixed(i * share), fixed((i + 1) * share)];
    const values = i === 0 ? '1;0' : i === SCENARIOS.length - 1 ? '0;1' : '0;1;0';
    const keys = i === 0 ? [0, times[2]] : i === SCENARIOS.length - 1 ? [0, times[1]] : times;
    return `<animate attributeName="opacity" calcMode="discrete" values="${values}" keyTimes="${keys.join(';')}" dur="${total}s" repeatCount="indefinite"/>`;
  };

  // The paths lie in their own layer under the boxes, so the labels stay readable.
  const routes = SCENARIOS.map((scenario, i) => `  <g class="route" opacity="${i === 0 ? 1 : 0}">
    ${visible(i)}
    <path d="${route(scenario.path)}" fill="none" stroke="${scenario.color}" stroke-width="3" stroke-dasharray="8 7" opacity="0.85">
      <animate attributeName="stroke-dashoffset" values="30;0" dur="1s" repeatCount="indefinite"/>
    </path>
  </g>`);

  const layers = SCENARIOS.map((scenario, i) => {
    const d = route(scenario.path);
    const start = fixed(i * share);
    const end = fixed((i + 0.9) * share);
    // The dot waits at the start, travels during its slot and rests at the end.
    const points = i === 0 ? { points: '0;1;1', times: `0;${end};1` } : { points: '0;0;1;1', times: `0;${start};${end};1` };
    const boxes = [...new Set(scenario.path)].map((id) => `<rect x="${BOXES[id].x - 4}" y="${BOXES[id].y - 4}" width="${W + 8}" height="${H + 8}" rx="13" fill="none" stroke="${scenario.color}" stroke-width="4"/>`).join('');
    return `  <g class="scenario" opacity="${i === 0 ? 1 : 0}">
    ${visible(i)}
    ${boxes}
    <circle r="11" fill="${scenario.color}" stroke="#fff" stroke-width="3">
      <animateMotion path="${d}" calcMode="linear" keyPoints="${points.points}" keyTimes="${points.times}" dur="${total}s" repeatCount="indefinite"/>
    </circle>
    <text x="30" y="438" class="headline" fill="${scenario.color}">${escape(scenario.title[lang])}</text>
    <text x="30" y="466" class="caption">${escape(scenario.text[lang])}</text>
  </g>`;
  });

  const boxes = Object.values(BOXES).map((box) => `  <g>
    <rect x="${box.x}" y="${box.y}" width="${W}" height="${H}" rx="10" class="box"/>
    <text x="${box.x + W / 2}" y="${box.y + 26}" class="name">${escape(box.title[lang])}</text>
    <text x="${box.x + W / 2}" y="${box.y + 46}" class="detail">${escape(box.detail[lang])}</text>
  </g>`);

  const heading = t('How a document travels: five scenarios', 'Cómo viaja un documento: cinco escenarios', 'Der Weg eines Dokuments: fünf Szenarien')[lang];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1055 490" role="img" aria-label="${escape(heading)}" font-family="system-ui, Segoe UI, sans-serif">
  <style>
    .box { fill: #ffffff; stroke: #8a94a3; stroke-width: 1.5 }
    .name { font-size: 15px; font-weight: 600; text-anchor: middle; fill: #1c2430 }
    .detail { font-size: 12px; text-anchor: middle; fill: #5b6573 }
    .heading { font-size: 18px; font-weight: 700; fill: #1c2430 }
    .headline { font-size: 17px; font-weight: 700 }
    .caption { font-size: 14px; fill: #1c2430 }
  </style>
  <rect width="1055" height="490" rx="12" fill="#f5f6f8"/>
  <text x="30" y="42" class="heading">${escape(heading)}</text>
${routes.join('\n')}
${boxes.join('\n')}
${layers.join('\n')}
</svg>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = new URL('../docs/img/', import.meta.url);
  fs.mkdirSync(folder, { recursive: true });
  for (const lang of LANGUAGES) fs.writeFileSync(new URL(`flows.${lang}.svg`, folder), buildAnimation(lang));
  console.log('Wrote docs/img/flows.{en,es,de}.svg');
}
