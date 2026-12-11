import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { PDFDocument, rgb } from "pdf-lib";
import { documentPageImages, renderPageImage } from "../src/services/document-images.service.js";
import { makeIllustratedPdf } from "../scripts/illustrated-questions.js";

test("illustrated questions yield embedded PNGs at native resolution and distinct rendered pages", async () => {
  const pdf = await makeIllustratedPdf();
  for (const page of [1, 5]) {
    const listed = await documentPageImages(pdf, "application/pdf", page);
    assert.deepEqual(listed.images, [{ key: "0", kind: "embedded", width: 1000, height: 540 }]);
    const extracted = await documentPageImages(pdf, "application/pdf", page, 0);
    assert.ok(extracted.binary);
    const png = await loadImage(extracted.binary);
    assert.equal(png.width, 1000);
    assert.equal(png.height, 540);
    const rendered = await loadImage(await renderPageImage(pdf, "application/pdf", page));
    assert.notEqual(rendered.height, png.height);
  }
  await assert.rejects(documentPageImages(pdf, "application/pdf", 7), /Página fora/);
  assert.equal((await documentPageImages(pdf, "application/pdf", 1, 11)).binary, undefined);
});

test("a mixed document separates a scanned page from vector artwork and preserves uploaded images", async () => {
  const canvas = createCanvas(240, 120);
  canvas.getContext("2d").fillRect(20, 20, 50, 50);
  const bytes = canvas.toBuffer("image/png");
  const pdf = await PDFDocument.create();
  const scan = await pdf.embedPng(bytes);
  pdf.addPage([240, 120]).drawImage(scan, { x: 0, y: 0, width: 240, height: 120 });
  pdf
    .addPage([240, 120])
    .drawRectangle({ x: 20, y: 20, width: 40, height: 50, color: rgb(0, 0, 1) });
  const content = Buffer.from(await pdf.save());
  assert.equal(
    (await documentPageImages(content, "application/pdf", 1)).images[0]?.kind,
    "embedded",
  );
  assert.deepEqual((await documentPageImages(content, "application/pdf", 2)).images, []);
  assert.ok((await renderPageImage(content, "application/pdf", 2)).length);
  assert.deepEqual((await documentPageImages(bytes, "image/png", 1, 0)).binary, bytes);
  await assert.rejects(documentPageImages(bytes, "image/png", 2), /uma página/);
});
