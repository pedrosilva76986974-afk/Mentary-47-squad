import type { LiteParse } from "@llamaindex/liteparse";
import { abortable } from "./cancellation.js";
import type { PositionedText } from "./question-regions.service.js";

let parserPromise: Promise<LiteParse> | undefined;

async function createParser(): Promise<LiteParse> {
  const { LiteParse, models } = await import("@llamaindex/liteparse");
  if (!models.list().some(model => model.name === "ocria-nano" && model.complete)) {
    throw new Error("Pesos do OCRia Nano ausentes ou incompletos. Execute npx lit models pull ocria-nano.");
  }
  return new LiteParse({
    ocrBackend: "ocria-nano",
    ocrFailureFatal: true,
    outputFormat: "text",
    keepHeadersFooters: true,
    maxPages: 1,
    numWorkers: 1,
    poolSize: 1,
    parseTimeoutMs: 15_000,
    quiet: true,
  });
}

export async function closeOcriaNano(): Promise<void> {
  const current = parserPromise;
  parserPromise = undefined;
  const parser = await current?.catch(() => undefined);
  parser?.close();
}

export async function recognizeImageWithOcriaNano(
  image: Buffer,
  signal?: AbortSignal,
): Promise<{ text: string; lines: PositionedText[] }> {
  signal?.throwIfAborted();
  const current = parserPromise ??= createParser();
  try {
    const parser = await abortable(current, signal);
    signal?.throwIfAborted();
    const { pages: [page] } = await abortable(parser.parse(image), signal);
    const text = page?.text.trim();
    if (!text || !page || !(page.width > 0 && page.height > 0)) {
      throw new Error("O OCRia Nano não retornou texto utilizável.");
    }

    const lines = page.textItems.flatMap(item => {
      const x = Math.max(0, item.x / page.width);
      const y = Math.max(0, item.y / page.height);
      const width = Math.min(1, (item.x + item.width) / page.width) - x;
      const height = Math.min(1, (item.y + item.height) / page.height) - y;
      const text = item.text.trim();
      return text && width > 0 && height > 0 ? [{ text, x, y, width, height }] : [];
    });
    if (lines.length === 0) throw new Error("O OCRia Nano não retornou coordenadas de texto utilizáveis.");
    return { text, lines };
  } catch (error) {
    if (parserPromise === current) await closeOcriaNano();
    throw error;
  }
}
