import type { PositionedText } from "./question-regions.service.js";
import { createWorker } from "tesseract.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { abortable } from "./cancellation.js";
import { closeOcriaNano, recognizeImageWithOcriaNano } from "./ocria-nano.service.js";
import { mergedQuestionNumbers } from "./ocr-page-layout.service.js";
import { classifyQuestionLine } from "./question-line-classifier.service.js";

const MAX_OCR_IMAGE_SIDE = 2_400;
const MAX_UPSCALE = 2;

let workerPromise: ReturnType<typeof createWorker> | undefined;
let warnedAboutOcriaFallback = false;

async function prepareImageForOcr(image: Buffer, maxUpscale = MAX_UPSCALE): Promise<Buffer> {
  const raster = await loadImage(image);
  const longestSide = Math.max(raster.width, raster.height);
  const scale = Math.min(maxUpscale, MAX_OCR_IMAGE_SIDE / longestSide);
  if (scale === 1) return image;

  const width = Math.round(raster.width * scale);
  const height = Math.round(raster.height * scale);
  const canvas = createCanvas(width, height);
  canvas.getContext("2d").drawImage(raster, 0, 0, width, height);
  return canvas.toBuffer("image/png");
}

type OcrBlock = {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
};

function orderOcrBlocks(blocks: OcrBlock[] | null | undefined): string {
  const validBlocks = (blocks ?? []).filter((block) => block.text.trim()
    && Number.isFinite(block.bbox?.x0) && Number.isFinite(block.bbox?.y0)
    && Number.isFinite(block.bbox?.x1) && Number.isFinite(block.bbox?.y1))
    .map((block) => ({ text: block.text.trim(), ...block.bbox }))
    .sort((left, right) => left.y0 - right.y0 || left.x0 - right.x0);

  if (validBlocks.length === 0) return "";
  const pageWidth = Math.max(...validBlocks.map((block) => block.x1));
  const narrowBlocks = validBlocks.filter((block) => block.x1 - block.x0 < pageWidth * 0.72);
  const centers = narrowBlocks.map((block) => (block.x0 + block.x1) / 2).sort((left, right) => left - right);
  let split: number | undefined;
  let largestGap = pageWidth * 0.1;
  for (let index = 1; index < centers.length; index += 1) {
    const gap = centers[index]! - centers[index - 1]!;
    const candidate = (centers[index]! + centers[index - 1]!) / 2;
    const leftCount = narrowBlocks.filter((block) => block.x1 <= candidate).length;
    const rightCount = narrowBlocks.filter((block) => block.x0 >= candidate).length;
    const crossingCount = narrowBlocks.filter((block) => block.x0 < candidate && block.x1 > candidate).length;
    if (gap > largestGap && leftCount >= 2 && rightCount >= 2 && crossingCount <= 1) {
      split = candidate;
      largestGap = gap;
    }
  }

  if (split === undefined) return validBlocks.map((block) => block.text).join("\n");

  const spanningBlocks = validBlocks.filter((block) => block.x0 < split && block.x1 > split);
  const leftBlocks = validBlocks.filter((block) => block.x1 <= split);
  const rightBlocks = validBlocks.filter((block) => block.x0 >= split);
  const ordered: string[] = [];
  let upperY = Number.NEGATIVE_INFINITY;
  const appendBand = (lowerY: number): void => {
    ordered.push(...leftBlocks.filter((block) => block.y0 >= upperY && block.y0 < lowerY).sort((a, b) => a.y0 - b.y0).map((block) => block.text));
    ordered.push(...rightBlocks.filter((block) => block.y0 >= upperY && block.y0 < lowerY).sort((a, b) => a.y0 - b.y0).map((block) => block.text));
  };
  for (const block of spanningBlocks.sort((left, right) => left.y0 - right.y0)) {
    appendBand(block.y0);
    ordered.push(block.text);
    upperY = block.y1;
  }
  appendBand(Number.POSITIVE_INFINITY);
  return ordered.join("\n");
}

async function recognizeImageWithTesseract(image: Buffer, signal?: AbortSignal): Promise<{ text: string; lines: PositionedText[] }> {
  signal?.throwIfAborted();
  workerPromise ??= createWorker("por");
  const current = workerPromise;
  const cancel = () => {
    if (workerPromise === current) workerPromise = undefined;
    void current.then(worker => worker.terminate()).catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const worker = await abortable(current, signal);
    const preparedImage = await abortable(prepareImageForOcr(image), signal);
    signal?.throwIfAborted();
    const result = await abortable(worker.recognize(preparedImage, {}, { text: true, blocks: true }), signal);
    const raster = await loadImage(preparedImage);
    const lines = (result.data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.map(line => ({
      text: line.text.trim(), x: line.bbox.x0 / raster.width, y: line.bbox.y0 / raster.height,
      width: (line.bbox.x1 - line.bbox.x0) / raster.width, height: (line.bbox.y1 - line.bbox.y0) / raster.height,
    }))));
    return { text: orderOcrBlocks(result.data.blocks) || result.data.text.trim(), lines };
  } finally { signal?.removeEventListener("abort", cancel); }
}

async function recognizeImage(image: Buffer, signal?: AbortSignal): Promise<{ text: string; lines: PositionedText[] }> {
  signal?.throwIfAborted();
  if (process.env.MENTARY_OCR_ENGINE === "ocria-nano") {
    try {
      const preparedImage = await abortable(prepareImageForOcr(image, 1), signal);
      const result = await recognizeImageWithOcriaNano(preparedImage, signal);
      warnedAboutOcriaFallback = false;
      return result;
    } catch (error) {
      signal?.throwIfAborted();
      if (!warnedAboutOcriaFallback) {
        console.warn("OCRia Nano indisponível para esta imagem; usando Tesseract.", error instanceof Error ? error.message : "");
        warnedAboutOcriaFallback = true;
      }
    }
  }
  return recognizeImageWithTesseract(image, signal);
}

async function recognizeImageWithLayout(image: Buffer, signal?: AbortSignal): Promise<{ text: string; lines: PositionedText[] }> {
  const original = await recognizeImage(image, signal);
  const merged = mergedQuestionNumbers(original.lines);
  if (!merged.length) return original;

  try {
    const bounded = await abortable(prepareImageForOcr(image, 1), signal);
    const raster = await abortable(loadImage(bounded), signal);
    const split = Math.floor(raster.width / 2);
    if (split === 0) return original;
    const columns = [];
    for (const [x, width] of [[0, split], [split, raster.width - split]] as const) {
      signal?.throwIfAborted();
      const canvas = createCanvas(width, raster.height);
      canvas.getContext("2d").drawImage(raster, x, 0, width, raster.height, 0, 0, width, raster.height);
      const column = await recognizeImage(canvas.toBuffer("image/png"), signal);
      const found = column.lines.some(line => {
        const heading = classifyQuestionLine(line.text);
        return heading.kind === "explicit-label" && heading.number === merged[columns.length];
      });
      if (!found) return original;
      columns.push({ text: column.text, lines: column.lines.map(line => ({
        ...line, x: (x + line.x * width) / raster.width, width: line.width * width / raster.width,
      })) });
    }
    return { text: columns.map(column => column.text).join("\n"), lines: columns.flatMap(column => column.lines) };
  } catch {
    signal?.throwIfAborted();
    return original;
  }
}

async function closeOcrWorker(): Promise<void> {
  const current = workerPromise;
  workerPromise = undefined;
  await closeOcriaNano();
  if (current) await (await current).terminate();
}
export { closeOcrWorker, orderOcrBlocks, prepareImageForOcr, recognizeImageWithLayout };
