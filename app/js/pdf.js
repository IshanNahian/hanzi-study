// Reads the text of a PDF with pdf.js (vendor/pdfjs), keeping the layout: one string per printed
// line, with a tab where the page leaves a column gap. The file never leaves the device.

let library = null;
async function pdfjs() {
  library ??= import("../vendor/pdfjs/pdf.min.js").then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.js", import.meta.url).href;
    return lib;
  });
  library.catch(() => (library = null)); // allow another try
  return library;
}

/** Join the pieces of text on one page into lines. items: {str, x, y, width, size} */
export function toLines(items) {
  const lines = [];
  for (const item of items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const line = lines.findLast((l) => Math.abs(l.y - item.y) < 4);
    if (line) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  return lines.map(({ items: parts }) => {
    parts.sort((a, b) => a.x - b.x);
    let text = "", end = null;
    for (const p of parts) {
      const gap = end === null ? 0 : p.x - end;
      const size = Math.min(p.size || 10, 12);
      if (gap > size * 1.1) text += "\t";
      else if (gap > size * 0.12 && !/\s$/.test(text) && !/^\s/.test(p.str)) text += " ";
      text += p.str;
      end = p.x + p.width;
    }
    return text.trim();
  });
}

/** Open a PDF file. Returns {count, page(i)} where page(i) resolves to its lines. */
export async function openPdf(file) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
  return {
    count: doc.numPages,
    title: typeof info?.Title === "string" ? info.Title.trim() : "",
    async page(i) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent({ disableNormalization: true }); // keeps the scrambled fonts decodable
      page.cleanup();
      return toLines(items.filter((t) => t.str !== undefined).map((t) => ({
        str: t.str, x: t.transform[4], y: t.transform[5], width: t.width, size: Math.hypot(t.transform[2], t.transform[3]) })));
    },
    close: () => doc.destroy(),
  };
}
