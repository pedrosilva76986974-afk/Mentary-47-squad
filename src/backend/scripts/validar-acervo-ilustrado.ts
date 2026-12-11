import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import request from "supertest";
import { app } from "../src/app.js";
import { closeDatabase, initializeDatabase, isDatabaseConfigured } from "../src/services/database.service.js";
import { extractDocument } from "../src/services/document-extraction.service.js";
import { identifyQuestionsDetailed } from "../src/services/question-identification.service.js";
import type { ReviewResult } from "../src/services/review-results.service.js";
import { collections, illustrationPng, letters, makeCollectionPdf, type Collection, type Illustration } from "./acervo-ilustrado.js";
import { volume2 } from "./acervo-ilustrado-volume-2.js";
import { historico } from "./acervo-historia.js";

type Review = ReviewResult & { publishedQuestionIds: string[] };
type ExpectedQuestion = Pick<Review["questions"][number], "number" | "prompt" | "alternatives" | "answerKey" | "pageStart" | "pageEnd">;
type BankQuestion = Pick<ExpectedQuestion, "prompt" | "answerKey" | "alternatives"> & {
  id: string;
  pedagogy: { discipline?: string; topic?: string };
  sources: Array<{
    documentId: string;
    questionId: string;
    visualReferences: Review["questions"][number]["visualReferences"];
  }>;
};

const api = request(app);
const extended = process.argv.includes("--volume-2");
const history = process.argv.includes("--historia");
const batch = history ? historico : extended ? volume2 : collections;
const output = history ? resolve("../../docs/acervo-historia") : resolve("../../docs/acervo-ilustrado", extended ? "volume-2" : ".");
const compact = (text?: string) => text?.replace(/\s+/g, " ").trim();
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const options = (question: Illustration) => question.choices.map((text, i) => ({ label: letters[i], text }));
const visual = (question: Illustration) => ({ page: question.page, kind: "image", association: "manual", region: question.region });
const reviewer = "Mentary · acervo ilustrado";

function verifyContent(collection: Collection, questions: ExpectedQuestion[]) {
  assert.equal(questions.length, collection.questions.length, collection.filename);
  for (const [i, expected] of collection.questions.entries()) {
    const extracted = questions[i]!;
    const label = `${collection.filename}, questão ${expected.number}`;
    assert.equal(new Set(expected.choices).size, letters.length, `${label}: alternativas repetidas`);
    assert.equal(extracted.number, expected.number, `${label}: ordem`);
    assert.equal(compact(extracted.prompt), expected.prompt, `${label}: enunciado`);
    assert.equal(extracted.answerKey, expected.answerKey, `${label}: gabarito`);
    assert.deepEqual(extracted.alternatives, options(expected), `${label}: alternativas`);
    assert.equal(extracted.pageStart, expected.page, `${label}: página inicial`);
    assert.equal(extracted.pageEnd, expected.page, `${label}: página final`);
  }
}

async function openReview(collection: Collection, buffer: Buffer, publish: boolean) {
  const active = await api.get("/documents").query({ q: collection.filename }).expect(200);
  const existing = active.body.extractions.filter((item: { fileName: string }) => item.fileName === collection.filename);
  assert.ok(existing.length <= 1, `Registros duplicados para ${collection.filename}`);
  if (existing.length) {
    const { body } = await api.get(`/documents/${existing[0].id}/review`).expect(200);
    assert.equal(body.origin.sha256, sha256(buffer), `Arquivo diferente no histórico: ${collection.filename}`);
    return body as Review;
  }
  assert.ok(publish, `Lista ausente do histórico: ${collection.filename}`);
  const trash = await api.get("/documents").query({ q: collection.filename, state: "deleted" }).expect(200);
  assert.ok(!trash.body.extractions.some((item: { fileName: string }) => item.fileName === collection.filename), `Lista na lixeira: ${collection.filename}`);
  const upload = await api.post("/documents").attach("document", buffer, {
    filename: collection.filename, contentType: "application/pdf",
  }).expect(200);
  verifyContent(collection, upload.body.questions);
  const review = await api.get(upload.body.reviewUrl).expect(200);
  return review.body as Review;
}

async function compareCrop(actual: Buffer, expected: Buffer, label: string) {
  const images = await Promise.all([loadImage(actual), loadImage(expected)]);
  const pixels = images.map((image) => {
    const ctx = createCanvas(64, 36).getContext("2d");
    ctx.drawImage(image, 0, 0, 64, 36);
    return ctx.getImageData(0, 0, 64, 36).data;
  });
  const averageError = pixels[0]!.reduce((sum, value, i) => sum + Math.abs(value - pixels[1]![i]!), 0) / pixels[0]!.length;
  assert.ok(averageError < 8, `${label}: imagem diferente do recorte esperado (erro médio ${averageError.toFixed(2)})`);
}

async function imageFingerprint(buffer: Buffer) {
  const image = await loadImage(buffer);
  const ctx = createCanvas(image.width, image.height).getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, image.width, image.height);
  return `${image.width}x${image.height}:${createHash("sha256").update(data).digest("hex")}`;
}

async function validateAndPublish(collection: Collection, buffer: Buffer, publish: boolean) {
  let review = await openReview(collection, buffer, publish);
  verifyContent(collection, review.questions);
  const documentId = review.documentId;
  const imagesPerPage = new Map<number, Buffer[]>();
  const expectedImages = collection.questions.map((question) => {
    const image = illustrationPng(collection.labels, question);
    const pageImages = imagesPerPage.get(question.page) ?? [];
    imagesPerPage.set(question.page, [...pageImages, image]);
    return image;
  });
  for (const [page, originals] of imagesPerPage) {
    const gallery = await api.get(`/documents/${documentId}/images/${page}`).expect(200);
    const embedded = (gallery.body.images as Array<{ kind: string; key: string }>).filter(({ kind }) => kind === "embedded");
    assert.equal(embedded.length, originals.length, `${collection.filename}: quantidade de imagens separadas na página ${page}`);
    const extracted = await Promise.all(embedded.map(async ({ key }) => {
      const image = await api.get(`/documents/${documentId}/images/${page}/${key}`)
        .expect("Content-Type", /image\/png/).expect(200);
      return imageFingerprint(image.body);
    }));
    const expected = await Promise.all(originals.map(imageFingerprint));
    assert.deepEqual(extracted.sort(), expected.sort(), `${collection.filename}: imagens separadas da página ${page}`);
  }
  for (const [i, question] of collection.questions.entries()) {
    const crop = await api.get(`/documents/${documentId}/preview`)
      .query({ page: question.page, ...question.region }).expect("Content-Type", /image\/png/).expect(200);
    await compareCrop(crop.body, expectedImages[i]!, `${collection.filename}, questão ${question.number}`);
  }

  let approvedNow = 0;
  for (const [i, question] of collection.questions.entries()) {
    const current = review.questions[i]!;
    if (current.status === "approved") continue;
    assert.ok(publish, `Questão ainda não aprovada: ${current.id}`);
    assert.equal(current.status, "pending_review", `Revise manualmente a questão ${current.id}`);
    assert.ok(current.revision);
    const updated = await api.patch(`/documents/${documentId}/review/questions/${current.id}`).send({
      expectedRevision: current.revision,
      prompt: compact(current.prompt),
      status: "approved",
      reviewedBy: reviewer,
      pedagogy: collection.discipline ? {
        area: "Ciências Humanas", discipline: collection.discipline,
        topic: collection.theme,
        descriptor: question.chart === "cronologia" ? "Ordenar marcos no tempo" : "Reconhecer e contextualizar marcos históricos",
      } : {
        area: "Matemática", discipline: "Matemática",
        topic: question.chart === "tabela" ? "Leitura de tabelas" : "Leitura de gráficos",
        descriptor: "Interpretar dados em gráficos e tabelas",
      },
      visualReferences: [visual(question)],
    }).expect(200);
    review = updated.body as Review;
    assert.ok(review.publishedQuestionIds.includes(current.id), `Questão ${current.id} ausente no banco após aprovação`);
    approvedNow += 1;
  }
  const filter = collection.discipline
    ? { discipline: collection.discipline, topic: collection.theme }
    : { q: `da ${collection.theme}, consulte` };
  const search = await api.get("/questions").query({ ...filter, pageSize: 100 }).expect(200);
  const bank = (search.body.questions as BankQuestion[]).filter((item) => item.sources.some((source) => source.documentId === documentId));
  assert.equal(bank.length, collection.questions.length, `${collection.filename}: total encontrado no banco`);
  const selected = await api.post("/questions/selection").send({ ids: bank.map(({ id }) => id) }).expect(200);
  const questions = collection.questions.map((question, i) => {
    const saved = review.questions[i]!;
    assert.equal(saved.status, "approved");
    const matching = (selected.body.questions as BankQuestion[]).filter((item) => item.sources.some((source) => source.questionId === saved.id && source.documentId === documentId));
    assert.equal(matching.length, 1, `Publicação da questão ${saved.id}`);
    const item = matching[0]!;
    const source = item.sources.find((entry) => entry.questionId === saved.id && entry.documentId === documentId)!;
    assert.equal(compact(item.prompt), question.prompt);
    assert.deepEqual(item.alternatives, options(question));
    assert.equal(item.answerKey, question.answerKey);
    assert.deepEqual(source.visualReferences, [visual(question)]);
    if (collection.discipline) {
      assert.equal(item.pedagogy.discipline, collection.discipline);
      assert.equal(item.pedagogy.topic, collection.theme);
    }
    return { number: question.number, bankId: item.id, page: question.page, answerKey: question.answerKey, illustration: question.chart };
  });
  console.log(`${collection.filename}: ${questions.length} conferidas no banco (${approvedNow} novas)`);
  return { filename: collection.filename, layout: collection.layout, keyAtEnd: collection.keyAtEnd, documentId, approvedNow, questions };
}

try {
  const runApi = process.argv.includes("--publicar") || process.argv.includes("--conferir");
  const publish = process.argv.includes("--publicar");
  const prompts = batch.flatMap(({ questions }) => questions.map(({ prompt }) => prompt));
  assert.equal(prompts.length, history || extended ? 1000 : 180);
  assert.equal(new Set(prompts).size, prompts.length, "Enunciados repetidos no lote");
  await mkdir(output, { recursive: true });
  const inputs = [];
  for (const collection of batch) {
    const file = resolve(output, collection.filename);
    const existing = runApi ? await readFile(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT" || !publish) throw error;
      return undefined;
    }) : undefined;
    const pdf = existing ?? await makeCollectionPdf(collection);
    const extraction = await extractDocument(pdf, "application/pdf");
    assert.equal(extraction.method, "pdf-text", collection.filename);
    verifyContent(collection, (await identifyQuestionsDetailed(extraction.pageTexts)).questions);
    if (!existing) await writeFile(file, pdf);
    console.log(`${collection.filename}: ${collection.questions.length} extraídas corretamente`);
    inputs.push({ collection, pdf });
  }
  if (runApi) {
    if (!isDatabaseConfigured()) throw new Error("Configure o PostgreSQL para testar a publicação.");
    await initializeDatabase();
    const results = [];
    for (const { collection, pdf } of inputs)
      results.push(await validateAndPublish(collection, pdf, publish));
    const bankIds = results.flatMap(({ questions }) => questions.map(({ bankId }) => bankId));
    assert.equal(new Set(bankIds).size, prompts.length, "O banco não tem uma publicação única por questão");
    const path = resolve(output, "validacao.json");
    if (publish) await writeFile(path, JSON.stringify({ questions: results.reduce((total, list) => total + list.questions.length, 0), lists: results }, null, 2) + "\n");
  }
} finally {
  await closeDatabase();
}
