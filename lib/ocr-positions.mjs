// OCR with character positions through the Indexserver (processOcr, output format 7).
// The parsing of the character stream is shared with the browser (lib/ocr-parse.mjs): the static build runs the same
// processOcr call and needs the same boxes.
import { isEmptyBox, parseCharPositions, wordsFromChars } from '../public/ocr-parse.mjs';

export { isEmptyBox, parseCharPositions, wordsFromChars };

const OUTPUT_CHAR_XML = 7;
const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'pdf'];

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
