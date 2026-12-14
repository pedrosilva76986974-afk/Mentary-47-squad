import { detectVisualReferences } from "./visual-detection.service.js";
import { assertRenderSize } from "./canvas-limits.service.js";
import { locateQuestionRegions, type QuestionRegion, type PositionedText } from "./question-regions.service.js";
import type { Region } from "./source-preview.service.js";
import { createCanvas } from "@napi-rs/canvas";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { MAX_PDF_PAGES, standardFontDataUrl } from "./pdf-config.js";
import { recognizeImageWithLayout } from "./ocr.service.js";
import { organizeOcrPage } from "./ocr-page-layout.service.js";
import { abortable } from "./cancellation.js";
import { classifyQuestionLine } from "./question-line-classifier.service.js";
import { startsPrintedAnswerKey } from "./answer-key.service.js";

const MIN_DIGITAL_TEXT_LENGTH = 40;

type ExtractionResult = {
  text: string;
  pageTexts: string[];
  pages: number;
  method: "pdf-text" | "ocr" | "hybrid";
  visualPages?: VisualPageReference[];
  questionRegions?: QuestionRegion[];
};

type VisualPageReference = { page: number; kind: "image" | "graphic"; region?: Region; association?: "automatic" | "manual" | "unconfirmed"; extractionWarning?: string };

type ImageRecognizer = (image: Buffer, signal?: AbortSignal) => Promise<string | { text: string; lines: PositionedText[] }>;

type PdfTextItem = { str: string; hasEOL?: boolean; transform?: number[]; width?: number; height?: number; fontName?: string };
type PositionedLine = { text: string; y: number; left: number; right: number };
type PageTextContent = { items: unknown[]; width: number; height: number; xMin: number; yMin: number };
type QuestionPageLayout = { columnSplit?: number; choiceMarkers: Set<unknown> };

function artifactKey(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR")
    .replace(/\d+/g, "#").replace(/[^\p{L}#]+/gu, " ").trim();
}

function findRepeatedPageArtifacts(pages: PageTextContent[]): Set<string> {
  if (pages.length < 2) return new Set();
  const pageCounts = new Map<string, number>();
  pages.forEach(({ items, height, yMin }) => {
    const keys = new Set<string>();
    for (const item of items) {
      if (typeof item !== "object" || item === null || !("str" in item)) continue;
      const textItem = item as PdfTextItem;
      const y = textItem.transform?.[5];
      const text = textItem.str.trim();
      if (!text || y === undefined || (y > yMin + height * 0.12 && y < yMin + height * 0.88)) continue;
      if (classifyQuestionLine(text).kind !== "other" || startsPrintedAnswerKey(text)) continue;
      const key = artifactKey(text);
      if (key.length >= 12) keys.add(key);
    }
    for (const key of keys) pageCounts.set(key, (pageCounts.get(key) ?? 0) + 1);
  });
  const minimumPageCount = Math.min(3, pages.length);
  return new Set([...pageCounts].filter(([, count]) => count >= minimumPageCount).map(([key]) => key));
}

function findDecorativeBadgeItems(items: unknown[], pageWidth: number): Set<unknown> {
  const positioned = items.flatMap((item) => {
    if (typeof item !== "object" || item === null || !("str" in item)) return [];
    const textItem = item as PdfTextItem;
    const text = textItem.str.trim();
    const x = textItem.transform?.[4];
    const y = textItem.transform?.[5];
    const height = Math.abs(textItem.height ?? textItem.transform?.[3] ?? 0);
    if (!text || x === undefined || y === undefined) return [];
    return [{ item, text, x, y, height }];
  });
  const leftAnchors = positioned.filter(({ x, height }) => x < pageWidth * 0.4 && height >= 8.5);
  return new Set(positioned.filter(({ x, y, height, text }) =>
    x > pageWidth * 0.6 && height > 0 && height < 8.5 && text.length < 100
    && leftAnchors.some((anchor) => Math.abs(anchor.y - y) <= 3.5)).map(({ item }) => item));
}

function isRepeatedWatermark(text: string, height: number): boolean {
  if (height > 3.5) return false;
  const compact = text.replace(/\s+/g, "");
  const repeated = /(.{4,})\1{2,}/u.exec(compact)?.[0];
  return Boolean(repeated && repeated.length >= 24);
}

function questionPageLayout(items: unknown[], pageWidth: number): QuestionPageLayout {
  const positioned = items.flatMap(item => {
    if (typeof item !== "object" || item === null || !("str" in item)) return [];
    const textItem = item as PdfTextItem;
    const x = textItem.transform?.[4];
    const y = textItem.transform?.[5];
    if (x === undefined || y === undefined) return [];
    return [{ item, x, y, text: textItem.str.trim(), width: Math.abs(textItem.width ?? 0), font: textItem.fontName }];
  });
  const anchors = positioned.filter(part => part.width < pageWidth * 0.2 && classifyQuestionLine(part.text).kind === "explicit-label");
  const left = Math.min(...anchors.map(part => part.x));
  const right = Math.min(...anchors.filter(part => part.x >= Math.max(pageWidth * 0.43, left + pageWidth * 0.28)).map(part => part.x));
  // Página de continuação: o único título está na direita e a esquerda segue a questão anterior.
  const onlyRight = !Number.isFinite(right) && Number.isFinite(left) && left >= pageWidth * 0.43;
  const split = (onlyRight ? left : right) - pageWidth * 0.01;
  const crossing = positioned.some(part => part.text && part.x < split && part.x + part.width > split + pageWidth * 0.01);
  const isTwoColumn = Number.isFinite(split) && !(onlyRight && crossing)
    && positioned.filter(part => part.text && part.x + part.width <= split).length >= 3
    && positioned.filter(part => part.text && part.x >= split).length >= 3;

  // A PDF can draw the option label and its text in different fonts. A whole
  // A–E run at a question margin distinguishes these glyphs from text initials.
  const markersByMargin = new Map<string, typeof positioned>();
  const margins = [...new Set(anchors.map(part => Math.round(part.x)))];
  for (const part of positioned) {
    const margin = margins.find(x => Math.abs(part.x - x) < 3);
    if (margin === undefined || !/^[A-E]$/.test(part.text)) continue;
    const key = `${margin}:${part.font ?? ""}`;
    const markers = markersByMargin.get(key) ?? [];
    markers.push(part);
    markersByMargin.set(key, markers);
  }
  const labels = "ABCDE";
  const choiceMarkers = new Set<unknown>();
  for (const markers of markersByMargin.values()) {
    let sequence: typeof positioned = [];
    for (const marker of markers.sort((first, second) => second.y - first.y)) {
      if (marker.text === "A") sequence = [];
      if (marker.text !== labels[sequence.length]) {
        sequence = [];
        continue;
      }
      sequence.push(marker);
      if (sequence.length === labels.length) {
        for (const option of sequence) choiceMarkers.add(option.item);
        sequence = [];
      }
    }
  }
  return { columnSplit: isTwoColumn ? split : undefined, choiceMarkers };
}

function getPositionedLines(items: unknown[], pageWidth: number, repeatedArtifacts: Set<string>, layout: QuestionPageLayout): PositionedLine[] {
  const decorativeBadges = layout.columnSplit === undefined ? findDecorativeBadgeItems(items, pageWidth) : new Set<unknown>();
  const positionedItems = items.flatMap((item): Array<{ text: string; x: number; y: number; width: number; height: number }> => {
    if (decorativeBadges.has(item)) return [];
    if (typeof item !== "object" || item === null || !("str" in item)) return [];
    const textItem = item as PdfTextItem;
    const text = textItem.str.trim();
    const x = textItem.transform?.[4];
    const y = textItem.transform?.[5];
    const height = Math.abs(textItem.height ?? textItem.transform?.[3] ?? 0);
    const width = Math.abs(textItem.width ?? 0);
    if (!text || x === undefined || y === undefined || isRepeatedWatermark(text, height)) return [];
    if (repeatedArtifacts.has(artifactKey(text)) && classifyQuestionLine(text).kind === "other") return [];
    return [{ text: layout.choiceMarkers.has(item) ? `${text})` : text, x, y, width, height }];
  }).sort((left, right) => right.y - left.y || left.x - right.x);

  const rows: Array<typeof positionedItems> = [];
  for (const item of positionedItems) {
    const row = rows.find((candidate) => Math.abs((candidate[0]?.y ?? item.y) - item.y) <= Math.max(2, item.height * 0.3));
    if (row) row.push(item);
    else rows.push([item]);
  }

  const lines: PositionedLine[] = [];
  for (const row of rows) {
    row.sort((left, right) => left.x - right.x);
    let parts: typeof row = [];
    const flushPart = (): void => {
      if (parts.length === 0) return;
      const text = parts.reduce((joined, part, index) => {
        if (index === 0) return part.text;
        const previous = parts[index - 1]!;
        const gap = part.x - (previous.x + previous.width);
        const spaceThreshold = Math.max(1.5, Math.min(previous.height, part.height) * 0.15);
        return `${joined}${gap > spaceThreshold ? " " : ""}${part.text}`;
      }, "").replace(/[ \t]+/g, " ").trim();
      if (text) lines.push({ text, y: parts.reduce((sum, part) => sum + part.y, 0) / parts.length,
        left: Math.min(...parts.map((part) => part.x)),
        right: Math.max(...parts.map((part) => part.x + part.width)) });
      parts = [];
    };
    for (const item of row) {
      const previous = parts.at(-1);
      const gap = previous ? item.x - (previous.x + previous.width) : 0;
      const split = layout.columnSplit;
      const crossesGutter = split !== undefined && previous && previous.x + previous.width <= split && item.x >= split;
      if (previous && (gap > pageWidth * 0.08 || crossesGutter)) flushPart();
      parts.push(item);
    }
    flushPart();
  }
  return lines.sort((left, right) => right.y - left.y || left.left - right.left);
}

function findColumnSplit(lines: PositionedLine[], pageWidth: number): number | undefined {
  const narrowLines = lines.filter((line) => line.right - line.left < pageWidth * 0.72);
  const candidates = [...new Set(narrowLines.flatMap(({ left, right }) => [left, right]))]
    .sort((left, right) => left - right);
  let best: { split: number; gap: number } | undefined;
  for (let index = 1; index < candidates.length; index += 1) {
    const left = candidates[index - 1]!;
    const right = candidates[index]!;
    const gap = right - left;
    if (gap < pageWidth * 0.075) continue;
    const split = (left + right) / 2;
    const leftCount = narrowLines.filter((line) => line.right <= split).length;
    const rightCount = narrowLines.filter((line) => line.left >= split).length;
    const crossing = narrowLines.length - leftCount - rightCount;
    if (leftCount < 3 || rightCount < 3 || crossing > Math.max(1, Math.floor(narrowLines.length * 0.08))) continue;
    if (!best || gap > best.gap) best = { split, gap };
  }
  return best?.split;
}

function reconstructColumnOrder(lines: PositionedLine[], split: number, pageWidth: number): string[] {
  const dividers = lines.filter((line) => line.left < split && line.right > split);
  const leftLines = lines.filter((line) => line.right <= split);
  const rightLines = lines.filter((line) => line.left >= split);
  const ordered: string[] = [];
  let upperY = Number.POSITIVE_INFINITY;
  const appendBand = (lowerY: number): void => {
    ordered.push(...leftLines.filter((line) => line.y < upperY && line.y >= lowerY).sort((a, b) => b.y - a.y).map((line) => line.text));
    ordered.push(...rightLines.filter((line) => line.y < upperY && line.y >= lowerY).sort((a, b) => b.y - a.y).map((line) => line.text));
  };
  for (const divider of dividers.sort((left, right) => right.y - left.y)) {
    appendBand(divider.y);
    ordered.push(divider.text);
    upperY = divider.y;
  }
  appendBand(Number.NEGATIVE_INFINITY);
  if (ordered.length === 0 && pageWidth > 0) return lines.map((line) => line.text);
  return ordered;
}

function groupAlignedRows(lines: PositionedLine[]): PositionedLine[][] {
  const rows: PositionedLine[][] = [];
  for (const line of lines) {
    const row = rows.find((candidate) => Math.abs((candidate[0]?.y ?? line.y) - line.y) <= 2.5);
    if (row) row.push(line);
    else rows.push([line]);
  }
  return rows;
}

/** O quadro "rascunho de gabarito" não pertence a nenhuma questão. */
function dropAnswerDraft(lines: string[]): string[] {
  const start = lines.findIndex(line => /^\s*rascunho\s+(?:de|do)\s+gabarito/iu.test(line));
  if (start < 0) return lines;
  const next = lines.findIndex((line, index) => index > start && classifyQuestionLine(line).kind === "explicit-label");
  return [...lines.slice(0, start), ...(next < 0 ? [] : lines.slice(next))];
}

/** Texto nativo bom o bastante dispensa o OCR: cada questão traz as alternativas A e B. */
function hasCompleteQuestions(text: string): boolean {
  const lines = text.split("\n");
  const starts = lines.flatMap((line, index) => classifyQuestionLine(line).kind === "explicit-label" ? [index] : []);
  // A última questão pode continuar na página seguinte.
  const checked = starts.length > 1 ? starts.slice(0, -1) : starts;
  return checked.length > 0 && checked.every((start, index) => {
    const block = lines.slice(start, starts[index + 1]).join("\n");
    // Letra em círculo sai sem pontuação ("A Fila"), por isso a segunda forma.
    return /^(?:\s*[([]?[aA]\s*[).:\]]|A[ \t]+\S)/mu.test(block) && /^(?:\s*[([]?[bB]\s*[).:\]]|B[ \t]+\S)/mu.test(block);
  });
}

function groupPageText(items: unknown[], pageWidth: number, repeatedArtifacts = new Set<string>(), layout = questionPageLayout(items, pageWidth)): string {
  const lines = getPositionedLines(items, pageWidth, repeatedArtifacts, layout);
  if (layout.columnSplit !== undefined) return dropAnswerDraft(reconstructColumnOrder(lines, layout.columnSplit, pageWidth)).join("\n");
  const alignedRows = groupAlignedRows(lines);
  const gridRows = alignedRows.filter((row) => {
    const columns = row.slice().sort((left, right) => left.left - right.left);
    return columns.length >= 3 && columns.slice(1).every((column, index) =>
      column.left - (columns[index]?.right ?? column.left) > pageWidth * 0.1);
  });
  if (gridRows.length >= 3) {
    return alignedRows.map((row) => row.sort((left, right) => left.left - right.left).map((line) => line.text).join(" | ")).join("\n");
  }
  const columnSplit = findColumnSplit(lines, pageWidth);
  const ordered = columnSplit === undefined
    ? lines.map((line) => line.text)
    : reconstructColumnOrder(lines, columnSplit, pageWidth);
  return dropAnswerDraft(ordered).join("\n");
}

function hasBrokenTextLayer(text: string): boolean {
  if (text.length < MIN_DIGITAL_TEXT_LENGTH) return true;
  const replacementCharacters = (text.match(/[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) ?? []).length;
  const suspiciousSequences = (text.match(/(?:\?{4,}|�{2,}|(?:undefined|NaN){2,})/giu) ?? []).length;
  return replacementCharacters >= 2 || suspiciousSequences >= 1;
}

function mayContainScannedQuestions(text: string, visuals: VisualPageReference[]): boolean {
  const largeImage = visuals.some(({ kind, region }) => kind === "image" && (!region || region.width * region.height >= .45));
  if (!largeImage) return false;
  if (/^\s*A\s*[).:]\s*\S/im.test(text) && /^\s*B\s*[).:]\s*\S/im.test(text)) return false;
  return !text.split("\n").some(line => {
    const heading = classifyQuestionLine(line);
    return heading.kind === "explicit-label" || heading.kind === "direct-prompt"
      || (heading.kind === "numbered-prompt" && heading.startsWithWords);
  });
}

function extractOcrLayout(recognition: Awaited<ReturnType<ImageRecognizer>>, page: number) {
  if (typeof recognition === "string") return { text: recognition, questionRegions: [], visuals: [] };
  const organized = organizeOcrPage(recognition);
  return {
    text: organized.text,
    questionRegions: locateQuestionRegions(recognition.lines, page, organized.split),
    visuals: organized.illustrations.map(region => ({ page, kind: "image" as const, region })),
  };
}

async function extractPdf(buffer: Buffer, recognize: ImageRecognizer, signal?: AbortSignal): Promise<ExtractionResult> {
  signal?.throwIfAborted();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer), standardFontDataUrl });
  try {
    const pdf = await abortable(loadingTask.promise, signal);
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`O PDF pode ter no máximo ${MAX_PDF_PAGES} páginas neste MVP.`);
    }

    const pageContents: PageTextContent[] = [];
    const pages = [];
    const visualPages: VisualPageReference[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(pageNumber);
      pages.push(page);
      const content = await page.getTextContent();
      const [xMin, yMin, xMax, yMax] = page.view;
      pageContents.push({ items: content.items, width: xMax - xMin, height: yMax - yMin, xMin, yMin });
    }
    const repeatedArtifacts = findRepeatedPageArtifacts(pageContents);
    const pageTexts: string[] = [];
    const questionRegions: QuestionRegion[] = [];
    let digitalPageCount = 0;
    let ocrPageCount = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      signal?.throwIfAborted();
      const page = pages[pageNumber - 1]!;
      const { items, width } = pageContents[pageNumber - 1]!;
      const layout = questionPageLayout(items, width);
      const digitalPageText = groupPageText(items, width, repeatedArtifacts, layout);
      const visuals = await detectVisualReferences(page, pageNumber, signal);
      // Com o OCRia Nano ativo, páginas em duas colunas com texto nativo incompleto passam pelo OCR.
      const forceNano = process.env.MENTARY_OCR_ENGINE === "ocria-nano" && layout.columnSplit !== undefined
        && !hasCompleteQuestions(digitalPageText);
      if (!forceNano && !hasBrokenTextLayer(digitalPageText) && !mayContainScannedQuestions(digitalPageText, visuals)) {
        visualPages.push(...visuals);
        const meta = pageContents[pageNumber - 1]!;
        const split = layout.columnSplit === undefined ? undefined : (layout.columnSplit - meta.xMin) / width;
        const lines = getPositionedLines(items, width, repeatedArtifacts, layout).map(line => ({
          text: line.text, x: (line.left - meta.xMin) / width, y: 1 - (line.y - meta.yMin) / meta.height,
          width: (line.right - line.left) / width, height: .015,
        }));
        questionRegions.push(...locateQuestionRegions(lines, pageNumber, split && split > 0 && split < 1 ? split : undefined));
        pageTexts.push(digitalPageText);
        digitalPageCount += 1;
        continue;
      }

      const viewport = page.getViewport({ scale: 1.6 });
      assertRenderSize(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext("2d");
      const render = page.render({ canvas: canvas as never, canvasContext: context as never, viewport });
      const cancelRender = () => render.cancel();
      signal?.addEventListener("abort", cancelRender, { once: true });
      try { await abortable(render.promise, signal); }
      finally { signal?.removeEventListener("abort", cancelRender); }
      signal?.throwIfAborted();
      const recognition = await abortable(recognize(canvas.toBuffer("image/png"), signal), signal);
      const ocr = extractOcrLayout(recognition, pageNumber);
      questionRegions.push(...ocr.questionRegions);
      if (ocr.visuals.length) {
        visualPages.push(...ocr.visuals);
      } else {
        // A whole-page scan can still be reviewed using its question anchors.
        const pageVisual = visuals.find(reference => reference.kind === "image") ?? visuals[0];
        if (pageVisual) {
          const { region: _region, ...reference } = pageVisual;
          visualPages.push(reference);
        }
      }
      pageTexts.push(ocr.text.trim() || digitalPageText);
      ocrPageCount += 1;
    }

    const method = ocrPageCount === 0 ? "pdf-text" : digitalPageCount === 0 ? "ocr" : "hybrid";
    return { text: pageTexts.filter(Boolean).join("\n\n"), pageTexts, pages: pdf.numPages, method, visualPages, questionRegions };
  } finally {
    await loadingTask.destroy();
  }
}

async function extractDocument(
  buffer: Buffer,
  mimeType: string,
  recognize: ImageRecognizer = recognizeImageWithLayout,
  signal?: AbortSignal,
): Promise<ExtractionResult> {
  signal?.throwIfAborted();
  if (mimeType === "application/pdf") return extractPdf(buffer, recognize, signal);
  const recognition = await abortable(recognize(buffer, signal), signal);
  const { text, questionRegions, visuals } = extractOcrLayout(recognition, 1);
  const visualPages: VisualPageReference[] = visuals.length ? visuals : [{ page: 1, kind: "image" }];
  return { text, pageTexts: [text], pages: 1, method: "ocr", visualPages, ...(typeof recognition !== "string" ? { questionRegions } : {}) };
}

export { extractDocument, groupPageText };
export type { ExtractionResult, VisualPageReference };
