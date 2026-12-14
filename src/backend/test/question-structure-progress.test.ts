import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { PDFDocument, StandardFonts } from "pdf-lib";
import request from "supertest";
import { app } from "../src/app.js";
import { cancelQuestionStructure } from "../src/services/question-structure-progress.service.js";
import type { ReviewQuestion } from "../src/services/review-results.service.js";

type Progress = {
  status: "queued" | "running" | "completed" | "cancelled" | "failed";
  total: number;
  processed: number;
  applied: number;
  changes: { beforeRevision: string; question: ReviewQuestion }[];
};

type StructureCall = {
  signal: RequestInit["signal"];
  answer: () => void;
};

const ollama = "http://mentary-ollama.test";
const fixture = [
  { prompt: "Qual é a capital de Pernambuco?", choices: ["Curitiba", "Recife", "Natal", "Salvador", "Fortaleza"] },
  { prompt: "Qual é o satélite natural da Terra?", choices: ["Fobos", "Lua", "Titã", "Europa", "Deimos"] },
];

async function createPdf(questionCount: number) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  for (const [index, { prompt, choices }] of fixture.slice(0, questionCount).entries()) {
    const page = pdf.addPage([595, 842]);
    const lines = [
      `Questão ${index + 1}: ${prompt}`,
      `A) ${choices[0]}`,
      "B",
      choices[1]!,
      `C) ${choices[2]}`,
      `D) ${choices[3]}`,
      `E) ${choices[4]}`,
      `Gabarito: ${index + 1}-B`,
    ];
    lines.forEach((text, line) => page.drawText(text, { x: 50, y: 690 - line * 20, size: 12, font }));
  }

  return Buffer.from(await pdf.save());
}

async function waitFor<T>(sample: () => Promise<T> | T, matches: (value: T) => boolean) {
  const start = performance.now();
  let current = await sample();
  while (!matches(current) && performance.now() - start < 2_000) {
    await nextTurn();
    current = await sample();
  }
  assert.ok(matches(current), "O fluxo não chegou ao estado esperado.");
  return current;
}

async function createHarness(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "mentary-structure-progress-"));
  const settings = {
    DATABASE_URL: undefined,
    MENTARY_DOCUMENT_DIRECTORY: join(directory, "documents"),
    MENTARY_UPLOAD_REGISTRY: join(directory, "manifest.json"),
    MENTARY_REVIEW_DIRECTORY: join(directory, "reviews"),
    OLLAMA_BASE_URL: ollama,
    OLLAMA_STRUCTURE_ENABLED: "1",
    OLLAMA_STRUCTURE_MODEL: "estrutura-teste",
  };
  const previous = Object.keys(settings).map(key => [key, process.env[key]] as const);
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  const documentIds = new Set<string>();
  t.after(async () => {
    for (const id of documentIds) cancelQuestionStructure(id);
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    await rm(directory, { recursive: true, force: true });
  });

  const calls: StructureCall[] = [];
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== `${ollama}/api/chat`) return fetch(input, init);
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      messages: { content: string }[];
    };
    assert.equal(body.model, settings.OLLAMA_STRUCTURE_MODEL);
    const candidates = JSON.parse(body.messages[1]!.content) as {
      id: number;
      anchors: Record<string, number[]>;
    }[] | { blocks: { start: number; end: number; anchors: Record<string, number[]> }[]; lines: [number, string][] };
    if (!Array.isArray(candidates)) {
      const { start, end, anchors } = candidates.blocks[0]!;
      const optionStarts = Array.from("ABCDE", label =>
        anchors[label]?.find(index => candidates.lines[index]?.[1].startsWith(`${label})`)));
      assert.ok(optionStarts.every(Number.isInteger));
      return new Promise<Response>(resolveCall => {
        calls.push({
          signal: init?.signal,
          answer: () => resolveCall(Response.json({ message: { content: JSON.stringify({ questions: [{
            start, optionStarts, end,
          }] }) } })),
        });
      });
    }
    assert.equal(candidates.length, 1);
    const { id, anchors } = candidates[0]!;
    const optionStarts = Array.from("ABCDE", label => anchors[label]?.[0]);
    assert.ok(optionStarts.every(Number.isInteger));

    return new Promise<Response>(resolveCall => {
      calls.push({
        signal: init?.signal,
        answer: () => resolveCall(Response.json({
          message: { content: JSON.stringify({ suggestions: [{ id, optionStarts }] }) },
        })),
      });
    });
  });

  async function upload(questionCount: number | Buffer) {
    const response = await request(app)
      .post("/documents")
      .attach("document", typeof questionCount === "number" ? await createPdf(questionCount) : questionCount, {
        filename: "estrutura-progressiva.pdf",
        contentType: "application/pdf",
      })
      .expect(200);
    const documentId: string = response.body.origin.id;
    documentIds.add(documentId);
    return {
      documentId,
      reviewUrl: response.body.reviewUrl as string,
      questions: response.body.questions as ReviewQuestion[],
      structureProgress: response.body.structureProgress as Progress,
    };
  }

  async function progress(id: string) {
    const response = await request(app).get(`/documents/${id}/structure`).expect(200);
    assert.ok(response.body);
    return response.body as Progress;
  }

  return { upload, calls, progress };
}

test("organizes a page whose question numbering was missed by the local parser", { timeout: 8_000 }, async t => {
  const { upload, calls, progress } = await createHarness(t);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  [
    "QUESTÃO", "17", "Assinale a alternativa que descreve corretamente o satélite.",
    "A) Fobos", "B) Lua", "C) Titã", "D) Europa", "E) Deimos", "Gabarito: 17-B",
  ].forEach((line, index) => page.drawText(line, { x: 50, y: 690 - index * 20, size: 12, font }));
  const initial = await upload(Buffer.from(await pdf.save()));
  assert.equal(initial.questions.length, 0);
  assert.equal(initial.structureProgress.total, 1);
  await waitFor(() => calls.length, count => count === 1);
  calls[0]!.answer();
  const completed = await waitFor(() => progress(initial.documentId), value => value.status === "completed");
  assert.equal(completed.applied, 1);
  assert.equal(completed.changes[0]?.beforeRevision, undefined);
  assert.equal(completed.changes[0]?.question.number, 17);
  assert.equal(completed.changes[0]?.question.answerKey, "B");
  const review = await request(app).get(initial.reviewUrl).expect(200);
  assert.equal(review.body.questions.length, 1);
  assert.equal(review.body.questions[0].alternatives.length, 5);
});

test("opens review during the first model call and persists each result before the next finishes", { timeout: 8_000 }, async t => {
  const { upload, calls, progress } = await createHarness(t);
  const initial = await upload(2);
  assert.equal(initial.questions.length, 2);
  assert.ok(initial.questions.every(question => question.alternatives?.length === 4));
  assert.equal(initial.structureProgress.total, 2);
  assert.equal(initial.structureProgress.processed, 0);
  assert.deepEqual(initial.structureProgress.changes, []);

  await waitFor(() => calls.length, count => count === 1);
  const before = await progress(initial.documentId);
  assert.equal(before.status, "running");
  assert.equal(before.applied, 0);
  assert.equal(calls.length, 1);

  calls[0]!.answer();
  const first = await waitFor(() => progress(initial.documentId), value => value.applied === 1);
  assert.equal(first.status, "running");
  assert.equal(first.processed, 1);
  assert.equal(first.changes[0]?.beforeRevision, initial.questions[0]?.revision);
  assert.equal(first.changes[0]?.question.id, initial.questions[0]?.id);
  assert.equal(first.changes[0]?.question.answerKey, "B");
  assert.deepEqual(first.changes[0]?.question.alternatives?.map(choice => choice.text), fixture[0]?.choices);
  const partialReview = await request(app).get(initial.reviewUrl).expect(200);
  assert.equal(partialReview.body.questions[0].alternatives.length, 5);
  assert.equal(partialReview.body.questions[1].alternatives.length, 4);

  await waitFor(() => calls.length, count => count === 2);
  calls[1]!.answer();
  const complete = await waitFor(() => progress(initial.documentId), value => value.status === "completed");
  assert.equal(complete.processed, 2);
  assert.equal(complete.applied, 2);
  assert.deepEqual(complete.changes.map(change => change.question.id), initial.questions.map(question => question.id));
  assert.deepEqual(complete.changes[1]?.question.alternatives?.map(choice => choice.text), fixture[1]?.choices);
  const finalReview = await request(app).get(initial.reviewUrl).expect(200);
  assert.deepEqual(finalReview.body.questions, complete.changes.map(change => change.question));
});

test("keeps the parser result past the deadline and organizes later questions", { timeout: 8_000 }, async t => {
  const { upload, calls, progress } = await createHarness(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const initial = await upload(2);
  await waitFor(() => calls.length, count => count === 1);

  t.mock.timers.tick(3_000);
  assert.equal(calls[0]?.signal?.aborted, true);
  await waitFor(() => calls.length, count => count === 2);
  const between = await progress(initial.documentId);
  assert.equal(between.processed, 1);
  assert.equal(between.applied, 0);

  calls[0]!.answer();
  calls[1]!.answer();
  const complete = await waitFor(() => progress(initial.documentId), value => value.status === "completed");
  const review = await request(app).get(initial.reviewUrl).expect(200);
  assert.equal(complete.processed, 2);
  assert.equal(complete.applied, 1);
  assert.equal(complete.changes[0]?.question.id, initial.questions[1]?.id);
  assert.deepEqual(review.body.questions[0], initial.questions[0]);
  assert.equal(review.body.questions[1].alternatives.length, 5);
});

test("the model completion preserves a reviewer's newer revision", { timeout: 8_000 }, async t => {
  const { upload, calls, progress } = await createHarness(t);
  const initial = await upload(1);
  const original = initial.questions[0]!;
  await waitFor(() => calls.length, count => count === 1);

  const saved = await request(app)
    .patch(`${initial.reviewUrl}/questions/${original.id}`)
    .send({ expectedRevision: original.revision, prompt: "Enunciado editado pelo revisor." })
    .expect(200);
  assert.notEqual(saved.body.questions[0].revision, original.revision);
  calls[0]!.answer();

  const complete = await waitFor(() => progress(initial.documentId), value => value.status === "completed");
  assert.equal(complete.processed, 1);
  assert.equal(complete.applied, 0);
  assert.deepEqual(complete.changes, []);
  const review = await request(app).get(initial.reviewUrl).expect(200);
  assert.deepEqual(review.body.questions[0], saved.body.questions[0]);
});

test("a new document gets its first turn before the previous document resumes", { timeout: 8_000 }, async t => {
  const { upload, calls, progress } = await createHarness(t);
  const first = await upload(2);
  await waitFor(() => calls.length, count => count === 1);
  const second = await upload(1);
  assert.equal(second.structureProgress.status, "queued");
  assert.equal(calls.length, 1);

  calls[0]!.answer();
  await waitFor(() => calls.length, count => count === 2);
  const waitingFirst = await progress(first.documentId);
  const startingSecond = await progress(second.documentId);
  assert.equal(waitingFirst.processed, 1);
  assert.equal(startingSecond.status, "running");
  assert.equal(startingSecond.processed, 0);

  calls[1]!.answer();
  const completedSecond = await waitFor(() => progress(second.documentId), value => value.status === "completed");
  assert.equal(completedSecond.applied, 1);
  await waitFor(() => calls.length, count => count === 3);
  calls[2]!.answer();
  const completedFirst = await waitFor(() => progress(first.documentId), value => value.status === "completed");
  assert.equal(completedFirst.applied, 2);
});
