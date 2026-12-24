// Turns the character stream of the Textreader (processOcr, output format 7) into boxes and words.
// Shared by the server and the browser, so it must stay free of Node APIs: the bytes arrive as a Uint8Array and the
// stream is UTF-16 XML with one <ch .../> per character.

export function parseCharPositions(bytes) {
  const text = new TextDecoder('utf-16le').decode(bytes).replace(/^\uFEFF/, '');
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

export const isEmptyBox = (ch) => ch.left === 0 && ch.top === 0 && ch.right === 0 && ch.bottom === 0;

// The next character is on another line (it overlaps the previous one by less than a quarter of the lower box),
// to the left, or too far to the right (more than 0.8 of the line height) to belong to the word.
function startsNewWord(previous, ch, lineHeight) {
  const overlap = Math.min(previous.bottom, ch.bottom) - Math.max(previous.top, ch.top);
  const lower = Math.max(1, Math.min(previous.bottom - previous.top, ch.bottom - ch.top));
  return ch.left < previous.left || overlap < lower / 4 || ch.left - previous.right > lineHeight * 0.8;
}

// A word ends at a space, at an empty box and where startsNewWord says so.
export function wordsFromChars(chars) {
  const words = [];
  let current = null;
  let previous = null;
  for (const ch of chars) {
    if (previous && startsNewWord(previous, ch, Math.max(previous.bottom - previous.top, ch.bottom - ch.top, current ? current.bottom - current.top : 0))) current = null;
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
