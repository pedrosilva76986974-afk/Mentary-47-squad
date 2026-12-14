import { createCanvas, loadImage } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { renderSourcePreview } from "../../src/services/source-preview.service.js";

export const ocrExpected = [
  { number: 1, prompt: "Qual e o resultado de 2 + 2?", choices: ["3", "4", "5"], answerKey: "B" },
  { number: 2, prompt: "Qual e o resultado de 3 + 3?", choices: ["5", "6", "7"], answerKey: "B" },
];

export async function makeOcrCorpus() {
  const fixture = await PDFDocument.create();
  const font = await fixture.embedFont(StandardFonts.Helvetica);
  const page = fixture.addPage([700, 500]);
  const lines = [
    "Lista de exercicios - Matematica",
    ...ocrExpected.flatMap(({ number, prompt, choices }) => [
      `Questao ${number}: ${prompt}`,
      ...choices.map((choice, index) => `${"ABC"[index]}) ${choice}`),
      "",
    ]),
    "Gabarito: 1-B 2-B",
  ];
  lines.forEach((line, index) => page.drawText(line, { x: 30, y: 470 - index * 32.5, size: 16, font }));
  const png = await renderSourcePreview(Buffer.from(await fixture.save()), "application/pdf", 1, { x: 0, y: 0, width: 1, height: 1 });
  const raster = await loadImage(png);
  const canvas = createCanvas(raster.width, raster.height);
  canvas.getContext("2d").drawImage(raster, 0, 0);
  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(png);
  pdf.addPage([700, 500]).drawImage(image, { x: 0, y: 0, width: 700, height: 500 });
  return [
    { name: "PNG", mime: "image/png", buffer: png },
    { name: "JPEG", mime: "image/jpeg", buffer: canvas.toBuffer("image/jpeg") },
    { name: "PDF escaneado", mime: "application/pdf", buffer: Buffer.from(await pdf.save()) },
  ];
}
