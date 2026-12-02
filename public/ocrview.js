// Draws the boxes the OCR returned over the image they belong to. The SVG uses the image's own
// pixel size as its coordinate system, so the boxes keep their place when the image is scaled.
const NS = 'http://www.w3.org/2000/svg';

export function ocrOverlay(src, result, mode = 'words') {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${result.width} ${result.height}`);
  svg.setAttribute('class', 'ocr-overlay');
  const image = document.createElementNS(NS, 'image');
  image.setAttribute('href', src);
  image.setAttribute('width', result.width);
  image.setAttribute('height', result.height);
  svg.append(image);
  const boxes = mode === 'chars'
    ? result.chars.filter((c) => c.c.trim()).map((c) => ({ text: c.c === c.org ? c.c : `${c.c} (original: ${c.org})`, left: c.l, top: c.t, right: c.r, bottom: c.b }))
    : result.words;
  for (const box of boxes) {
    const rect = document.createElementNS(NS, 'rect');
    rect.setAttribute('x', box.left);
    rect.setAttribute('y', box.top);
    rect.setAttribute('width', Math.max(1, box.right - box.left));
    rect.setAttribute('height', Math.max(1, box.bottom - box.top));
    rect.setAttribute('class', 'ocr-box');
    const title = document.createElementNS(NS, 'title');
    title.textContent = `${box.text}  [${box.left}, ${box.top}, ${box.right}, ${box.bottom}]`;
    rect.append(title);
    svg.append(rect);
  }
  return svg;
}
