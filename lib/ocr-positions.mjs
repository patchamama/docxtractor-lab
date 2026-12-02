// OCR with character positions through the Indexserver (processOcr, output format 7).
// The result is an XML stream in UTF-16: one <ch .../> per character with its box in pixels.
const OUTPUT_CHAR_XML = 7;
const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'pdf'];

export function parseCharPositions(buffer) {
  const text = Buffer.from(buffer).toString('utf16le').replace(/^﻿/, '');
  const pages = [];
  for (const part of text.split(/<page no=/).slice(1)) {
    const page = { no: Number.parseInt(part, 10), chars: [] };
    for (const m of part.matchAll(/<ch idx=\d+ c=(.*?) org=(.*?) l=(-?\d+) t=(-?\d+),? r=(-?\d+) b=(-?\d+)/g)) {
      page.chars.push({ c: m[1], org: m[2], left: Number(m[3]), top: Number(m[4]), right: Number(m[5]), bottom: Number(m[6]) });
    }
    pages.push(page);
  }
  return { pages };
}

const isEmptyBox = (ch) => ch.left === 0 && ch.top === 0 && ch.right === 0 && ch.bottom === 0;

// A word ends at a space, at an empty box and when the next character starts further left (a new line).
export function wordsFromChars(chars) {
  const words = [];
  let current = null;
  let previous = null;
  for (const ch of chars) {
    if (previous && ch.left < previous.left) current = null;
    if (ch.c.trim() === '' || isEmptyBox(ch)) {
      current = null;
    } else if (!current) {
      current = { text: ch.c, left: ch.left, top: ch.top, right: ch.right, bottom: ch.bottom };
      words.push(current);
    } else {
      current.text += ch.c;
      current.right = Math.max(current.right, ch.right);
      current.top = Math.min(current.top, ch.top);
      current.bottom = Math.max(current.bottom, ch.bottom);
    }
    previous = isEmptyBox(ch) ? null : ch;
  }
  return words;
}

export async function ocrPositions(elo, { name, base64, language = 'German', timeoutSeconds = 120 }, trace = []) {
  const suffix = String(name).split('.').pop().toLowerCase();
  if (!IMAGE_TYPES.includes(suffix)) throw new Error(`Unsupported file type: .${suffix}`);
  const result = await elo.call('processOcr', {
    ocrInfo: { recognizeFile: { imageData: { data: base64, contentType: `.${suffix}` }, pageNo: 0, outputFormat: OUTPUT_CHAR_XML, recognizeLangs: [language], originalFileName: String(name), timeoutSeconds } },
  }, trace);
  const recognized = result.recognizeFile;
  const url = recognized?.textData?.stream?.url;
  if (!url) throw new Error('The OCR returned no character stream');
  // The stream is served under /rest/ and can be read only once.
  const { pages } = parseCharPositions(await elo.download(`${elo.base}/rest/${url}`));
  const chars = pages.flatMap((p) => p.chars).filter((ch) => !isEmptyBox(ch));
  const words = pages.flatMap((p) => wordsFromChars(p.chars).map((w) => ({ ...w, page: p.no })));
  return {
    width: recognized.width, height: recognized.height, skewAngle: recognized.skewAngle ?? 0,
    characters: chars.length, chars: chars.map((ch) => ({ c: ch.c, org: ch.org, l: ch.left, t: ch.top, r: ch.right, b: ch.bottom })),
    words, text: words.map((w) => w.text).join(' '),
  };
}
