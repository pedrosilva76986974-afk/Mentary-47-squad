import assert from "node:assert/strict";
import { after, test } from "node:test";
import { extractDocument } from "../src/services/document-extraction.service.js";
import { identifyQuestionsDetailed } from "../src/services/question-identification.service.js";
import { closeOcrWorker } from "../src/services/ocr.service.js";
import { makeOcrCorpus } from "./fixtures/ocr-corpus.js";
import { readFile } from "node:fs/promises";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { renderSourcePreview } from "../src/services/source-preview.service.js";
after(closeOcrWorker);
test("real Portuguese OCR recovers objective questions, alternatives and answer keys from PNG JPEG and scanned PDF",{skip:process.env.MENTARY_OCR_TEST!=="1",timeout:120000},async t=>{
 const warnings = t.mock.method(console, "warn");
 for(const sample of await makeOcrCorpus())await t.test(sample.name,async()=>{
   const extraction=await extractDocument(sample.buffer,sample.mime);
   const result=await identifyQuestionsDetailed(extraction.pageTexts);
   assert.equal(result.questions.length,2,extraction.text);
   assert.deepEqual(result.questions.map(q=>q.alternatives?.length),[3,3],extraction.text);
   assert.deepEqual(result.questions.map(q=>q.answerKey),["B","B"]);
   assert.equal(extraction.questionRegions?.length,2);
 });
 if (process.env.MENTARY_OCR_ENGINE === "ocria-nano") {
   assert.equal(warnings.mock.calls.some(call => String(call.arguments[0]).includes("usando Tesseract")), false,
     "O teste do OCRia Nano precisa passar sem fallback para o Tesseract.");
 }
});

test("illustrated scans keep each column's questions, alternatives, key and figure", {
  skip: process.env.MENTARY_OCR_TEST !== "1",
  timeout: 120_000,
}, async t => {
  const original = await readFile(new URL("../../../docs/acervo-ilustrado/mentary-acervo-07-colunas.pdf", import.meta.url));
  const png = await renderSourcePreview(original, "application/pdf", 1, { x: 0, y: 0, width: 1, height: 1 });
  const scanned = await PDFDocument.create();
  scanned.addPage([595, 842]).drawImage(await scanned.embedPng(png), { x: 0, y: 0, width: 595, height: 842 });
  const withDigitalFooter = await PDFDocument.load(await scanned.save());
  withDigitalFooter.getPage(0).drawText("Identificação digital da folha com enunciados escaneados", {
    x: 36, y: 32, size: 12, font: await withDigitalFooter.embedFont(StandardFonts.Helvetica),
  });
  const formats = [
    { name: "imagem de duas colunas", buffer: png, mime: "image/png" },
    { name: "PDF escaneado de duas colunas", buffer: Buffer.from(await scanned.save()), mime: "application/pdf" },
    { name: "PDF com rodapé digital e questões escaneadas", buffer: Buffer.from(await withDigitalFooter.save()), mime: "application/pdf" },
  ];
  for (const { name, buffer, mime } of formats) await t.test(name, async () => {
    const extraction = await extractDocument(buffer, mime);
    const { questions } = await identifyQuestionsDetailed(extraction.pageTexts);
    assert.deepEqual(questions.map(q => [q.number, q.answerKey]), [[1, "C"], [2, "D"]], extraction.text);
    assert.deepEqual(questions.map(q => q.alternatives?.map(option => option.text)), [
      ["70", "75", "72", "77"], ["6", "11", "13", "8"],
    ], extraction.text);
    assert.match(questions[0]!.prompt ?? "", /consulte o gráfico/);
    assert.match(questions[1]!.prompt ?? "", /consulte a tabela/);
    const regions = extraction.visualPages?.flatMap(visual => visual.region ? [visual.region] : []) ?? [];
    assert.equal(regions.length, 2);
    assert.ok(regions[0]!.x + regions[0]!.width <= regions[1]!.x, "the figure crops must not overlap");
    assert.equal(extraction.questionRegions?.length, 2);
  });
});
