/**
 * Reads a ticket on the person's own device. Nothing is sent anywhere for
 * reading. The reading libraries are large, so they load only when needed.
 */
import type { TripPlan } from '../../shared/itinerary';
import { fullest, isComplete, readTicketText, type TicketReading } from '../../shared/ticket';

const MAX_PAGES = 5;
const NOTHING: TicketReading = { in: null, out: null, within: null };

export const isPdf = async (file: Blob): Promise<boolean> => (await file.slice(0, 5).text()) === '%PDF-';

export async function readTicket(plan: TripPlan, file: Blob): Promise<TicketReading> {
  if (!(await isPdf(file))) return readPictures(plan, [await toCanvas(await createImageBitmap(file))]);

  const pdf = await openPdf(file);
  try {
    const texts = await pdfTexts(pdf);
    // A PDF with next to no text is a scan, so look at it instead.
    if (texts.every((t) => t.replace(/\s/g, '').length < 40)) return await readPictures(plan, await pdfPictures(pdf));
    return fullest(texts.map((t) => readTicketText(plan, t)));
  } finally {
    await pdf.loadingTask.destroy();
  }
}

// ---------- PDFs ----------

type Pdf = Awaited<ReturnType<typeof openPdf>>;

async function openPdf(file: Blob) {
  // The "legacy" build also runs on phones that are a few years old.
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

interface Piece {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  endsLine: boolean;
}

/** The words in the order the file stores them, and again in the order they appear on the page. */
async function pdfTexts(pdf: Pdf): Promise<string[]> {
  const stored: string[] = [];
  const seen: string[] = [];
  for (let n = 1; n <= Math.min(MAX_PAGES, pdf.numPages); n += 1) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    const pieces = items.flatMap((item): Piece[] =>
      'str' in item ? [{ text: item.str, x: item.transform[4] as number, y: item.transform[5] as number, width: item.width, height: item.height, endsLine: item.hasEOL }] : [],
    );
    stored.push(pieces.map((p) => p.text + (p.endsLine ? '\n' : ' ')).join(''));
    seen.push(asSeen(pieces.filter((p) => p.text.trim() !== '')));
  }
  return [stored.join('\n'), seen.join('\n')];
}

/** Rebuilds the lines a person would see, top to bottom and left to right. */
export function asSeen(pieces: Piece[]): string {
  const lines: Piece[][] = [];
  for (const piece of [...pieces].sort((a, b) => b.y - a.y)) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0]!.y - piece.y) < Math.max(3, piece.height * 0.45)) line.push(piece);
    else lines.push([piece]);
  }
  return lines
    .map((line) =>
      line
        .sort((a, b) => a.x - b.x)
        .reduce((text, piece, i) => {
          const gap = i === 0 ? 0 : piece.x - (line[i - 1]!.x + line[i - 1]!.width);
          return text + (gap > 14 ? '   ' : gap > 1 ? ' ' : '') + piece.text;
        }, ''),
    )
    .join('\n');
}

async function pdfPictures(pdf: Pdf): Promise<HTMLCanvasElement[]> {
  const pictures: HTMLCanvasElement[] = [];
  for (let n = 1; n <= Math.min(2, pdf.numPages); n += 1) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1700 / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    pictures.push(canvas);
  }
  return pictures;
}

// ---------- Screenshots ----------

/** Makes a screenshot easier to read: a good size, no colour, dark words on a light ground. */
async function toCanvas(picture: ImageBitmap): Promise<HTMLCanvasElement> {
  const longest = Math.max(picture.width, picture.height);
  const scale = Math.min(picture.width < 1100 ? 2 : 1, 3600 / longest);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const paint = canvas.getContext('2d', { willReadFrequently: true })!;
  paint.fillStyle = '#fff';
  paint.fillRect(0, 0, canvas.width, canvas.height);
  paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();

  const image = paint.getImageData(0, 0, canvas.width, canvas.height);
  const px = image.data;
  let total = 0;
  for (let i = 0; i < px.length; i += 4) {
    const grey = (px[i]! * 77 + px[i + 1]! * 150 + px[i + 2]! * 29) >> 8;
    px[i] = px[i + 1] = px[i + 2] = grey;
    total += grey;
  }
  const isDark = total / (px.length / 4) < 110;
  if (isDark) for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 255 - px[i]!;
  paint.putImageData(image, 0, 0);
  return canvas;
}

async function readPictures(plan: TripPlan, pictures: HTMLCanvasElement[]): Promise<TicketReading> {
  const [{ createWorker, PSM }, worker, core] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'),
  ]);
  const reader = await createWorker('eng', 1, {
    langPath: new URL('/ocr', location.href).href,
    workerPath: new URL(worker.default, location.href).href,
    corePath: new URL(core.default, location.href).href,
    workerBlobURL: false,
    cacheMethod: 'none',
  });
  try {
    let best = NOTHING;
    // First as separate columns, then straight across. Tickets come in both.
    for (const layout of [PSM.AUTO, PSM.SINGLE_BLOCK]) {
      await reader.setParameters({ tessedit_pageseg_mode: layout });
      const texts: string[] = [];
      for (const picture of pictures) texts.push((await reader.recognize(picture)).data.text);
      best = fullest([best, readTicketText(plan, texts.join('\n'))]);
      if (isComplete(best)) break;
    }
    return best;
  } finally {
    await reader.terminate();
  }
}
