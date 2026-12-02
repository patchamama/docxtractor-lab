// Turns one page of a PDF into a PNG in the browser (pdf.js), so that the OCR can be run on it and
// the boxes drawn over the same picture. The page is rendered about 1240 px wide (A4 at 150 dpi).
const TARGET_WIDTH = 1240;
let pdfjs;

async function load() {
  pdfjs ??= await import('/vendor/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.mjs';
  return pdfjs;
}

export async function pdfPageToPng(base64, pageNumber = 1) {
  const lib = await load();
  const document = await lib.getDocument({ data: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)) }).promise;
  try {
    const number = Math.min(Math.max(1, Math.trunc(pageNumber) || 1), document.numPages);
    const page = await document.getPage(number);
    const viewport = page.getViewport({ scale: TARGET_WIDTH / page.getViewport({ scale: 1 }).width });
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return { base64: canvas.toDataURL('image/png').split(',')[1], page: number, pages: document.numPages };
  } finally {
    await document.destroy();
  }
}
