import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { PDFDocument } from "pdf-lib";
import { extractDocument } from "../src/services/document-extraction.service.js";
import { closeOcrWorker } from "../src/services/ocr.service.js";
import { identifyQuestionsDetailed } from "../src/services/question-identification.service.js";
import { renderSourcePreview } from "../src/services/source-preview.service.js";
import { makeOcrCorpus, ocrExpected } from "../test/fixtures/ocr-corpus.js";
import { collections, makeCollectionPdf } from "./acervo-ilustrado.js";

type ExpectedQuestion = (typeof ocrExpected)[number];
type LiteParseInstance = {
  parse: (buffer: Buffer) => Promise<{ pages: { text: string }[] }>;
  close: () => void;
};

const require = createRequire(import.meta.url);
const liteParseRoot = resolve(process.argv[2] ?? fileURLToPath(new URL("../../../tmp/ocria-eval", import.meta.url)));
const { LiteParse, models } = require(resolve(liteParseRoot, "node_modules/@llamaindex/liteparse")) as {
  LiteParse: new (options: object) => LiteParseInstance;
  models: { list: () => { name: string }[] };
};
if (!models.list().some(model => model.name === "ocria-nano")) {
  throw new Error("Baixe o OCRia Nano com lit models pull ocria-nano antes de rodar a comparação.");
}
const parser = new LiteParse({ ocrBackend: "ocria-nano", outputFormat: "text", numWorkers: 1, quiet: true });

async function nanoRead(buffer: Buffer) {
  return (await parser.parse(buffer)).pages.map(page => page.text);
}

function normalize(text: string | undefined) {
  return (text ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

async function measure(extract: () => Promise<string[]>, expected: ExpectedQuestion[]) {
  const started = performance.now();
  const pageTexts = await extract();
  const { questions } = await identifyQuestionsDetailed(pageTexts);
  const details = expected.map(item => {
    const question = questions.find(candidate => candidate.number === item.number);
    const choices = question?.alternatives ?? [];
    return {
      number: item.number,
      found: Boolean(question),
      prompt: normalize(question?.prompt) === normalize(item.prompt),
      alternatives: choices.length === item.choices.length && choices.every((choice, index) =>
        choice.label === "ABCDE"[index] && normalize(choice.text) === normalize(item.choices[index])),
      answerKey: question?.answerKey === item.answerKey,
    };
  });
  return {
    ms: Math.round(performance.now() - started),
    detected: questions.length,
    expected: expected.length,
    complete: details.filter(item => item.prompt && item.alternatives && item.answerKey).length,
    mismatches: details.filter(item => !item.prompt || !item.alternatives || !item.answerKey),
  };
}

try {
  const collection = collections[6]!;
  const digital = Buffer.from(await makeCollectionPdf(collection));
  const png = await renderSourcePreview(digital, "application/pdf", 1, { x: 0, y: 0, width: 1, height: 1 });
  const rasterPdf = await PDFDocument.create();
  const image = await rasterPdf.embedPng(png);
  rasterPdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  const corpus = await makeOcrCorpus();
  const warmup = corpus[0]!;
  await extractDocument(warmup.buffer, warmup.mime);
  await nanoRead(warmup.buffer);
  const samples = [
    ...corpus.map(sample => ({ ...sample, expected: ocrExpected })),
    { name: "Acervo em duas colunas (digital)", mime: "application/pdf", buffer: digital, expected: collection.questions },
    { name: "Acervo em duas colunas (rasterizado)", mime: "application/pdf", buffer: Buffer.from(await rasterPdf.save()), expected: collection.questions.slice(0, 2) },
  ];
  const results = [];
  for (const sample of samples) {
    const mentary = await measure(async () => (await extractDocument(sample.buffer, sample.mime)).pageTexts, sample.expected);
    const nano = await measure(() => nanoRead(sample.buffer), sample.expected);
    const selectiveNano = await measure(async () => (
      await extractDocument(sample.buffer, sample.mime, async image => (await nanoRead(image)).join("\n"))
    ).pageTexts, sample.expected);
    results.push({ sample: sample.name, mentary, nano, selectiveNano });
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  parser.close();
  await closeOcrWorker();
}
