import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import request from "supertest";
import { app } from "../src/app.js";
import { saveReviewResult } from "../src/services/review-results.service.js";
import {
  listExtractions,
  parseExtractionFilters,
} from "../src/services/extraction-history.service.js";
import { startupPort, startupErrorMessage } from "../src/services/startup-error.service.js";
import { assessmentFromBank } from "../../frontend/src/utils/assessment-from-bank.js";
import { validateAssessment, processAssessment } from "../src/services/assessment.service.js";

test("bank selection becomes an independent valid assessment snapshot with the same order and metadata", () => {
  const questions = [
    {
      id: "bank-b",
      prompt: "Quanto é 2+2?",
      answerKey: "B",
      alternatives: [
        { label: "A", text: "3" },
        { label: "B", text: "4" },
      ],
      pedagogy: { bnccSkills: ["EF01MA01"], descriptor: "Somar números" },
    },
    {
      id: "bank-a",
      prompt: "Quanto é 3+3?",
      answerKey: "A",
      alternatives: [
        { label: "A", text: "6" },
        { label: "B", text: "7" },
      ],
    },
  ];
  const original = structuredClone(questions);
  const draft = assessmentFromBank(questions);
  assert.deepEqual(
    draft.questions.map((question) => question.id),
    ["bank-b", "bank-a"],
  );
  assert.match(draft.appliedAt, /^\d{4}-\d{2}-\d{2}$/);
  const lowerCase = assessmentFromBank([
    {
      ...questions[0]!,
      answerKey: " b ",
      alternatives: [
        { label: "a", text: "3" },
        { label: "b", text: "4" },
      ],
    },
  ]);
  assert.equal(lowerCase.questions[0]!.answerKey, "B");
  assert.equal(lowerCase.questions[0]!.alternatives[1]!.label, "B");
  assert.throws(() =>
    assessmentFromBank([
      { ...questions[0]!, pedagogy: { bnccSkills: "legacy-invalid" as unknown as string[] } },
    ]),
  );
  draft.title = "Avaliação";
  draft.schoolId = "school";
  draft.classId = "class";
  draft.students[0]!.answers = { "bank-b": { answer: "B" } };
  const result = processAssessment(validateAssessment(draft));
  assert.equal(result.summary.correct, 1);
  assert.equal(result.summary.omitted, 1);
  draft.questions[0]!.alternatives[0]!.text = "Alterado";
  draft.questions[0]!.bnccSkills!.push("EF01MA02");
  assert.deepEqual(
    questions,
    original,
    "Editing the assessment must not mutate the bank selection",
  );
  assert.throws(() => assessmentFromBank([]));
  assert.throws(() => assessmentFromBank([questions[0]!, questions[0]!]));
  assert.throws(() => assessmentFromBank([{ ...questions[0]!, answerKey: "Z" }]));
  assert.throws(() => assessmentFromBank([{ ...questions[0]!, prompt: "x".repeat(20001) }]));
});

test("startup diagnostics recognize nested failures without echoing connection secrets", () => {
  assert.equal(startupPort(undefined), 3000);
  assert.equal(startupPort(" 3001 "), 3001);
  for (const input of ["", "0", "65536", "NaN", "3e3", "3.5"])
    assert.throws(() => startupPort(input));
  assert.match(
    startupErrorMessage(new AggregateError([{ code: "ECONNREFUSED" } as unknown as Error])),
    /PostgreSQL/,
  );
  assert.match(startupErrorMessage({ cause: { code: "EADDRINUSE" } }), /porta.*uso/);
  assert.match(
    startupErrorMessage({ code: "28P01", message: "password=secret" }),
    /usuário ou.*senha/,
  );
  assert.ok(
    !startupErrorMessage(new Error("postgres://user:secret@localhost/db")).includes("secret"),
  );
});

test("invalid startup configuration exits before opening the API or launching workers", async () => {
  await assert.rejects(
    promisify(execFile)(process.execPath, ["--import", "tsx", "src/server.ts"], {
      env: { ...process.env, PORT: "invalid", DATABASE_URL: "", MENTARY_RETENTION_DAYS: "0" },
      timeout: 12000,
    }),
    (error) => {
      const failure = error as Error & { code: number; stderr: string; stdout: string };
      assert.equal(failure.code, 1);
      assert.match(failure.stderr, /PORT deve ser/);
      assert.ok(!failure.stdout.includes("backend disponível"));
      return true;
    },
  );
});

test("history rejects malformed filters and treats wildcard characters as literal search text", () => {
  assert.deepEqual(parseExtractionFilters({ q: "  100%_  " }), {
    state: "active",
    q: "100%_",
    page: 1,
    pageSize: 20,
    review: "all",
  });
  assert.equal(parseExtractionFilters({ review: "pending" }).review, "pending");
  for (const query of [
    { review: "todas" },
    { page: "0" },
    { page: 1 },
    { pageSize: "51" },
    { state: "all" },
    { q: ["file"] },
    { page: "" },
  ])
    assert.throws(() => parseExtractionFilters(query));
});

test("extraction history and persistent trash paginate, search, restore and survive corrupt file entries", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mentary-history-"));
  const previous = process.env.MENTARY_REVIEW_DIRECTORY;
  const database = process.env.DATABASE_URL;
  process.env.MENTARY_REVIEW_DIRECTORY = directory;
  delete process.env.DATABASE_URL;
  try {
    const ids = [randomUUID(), randomUUID()];
    for (const [index, id] of ids.entries())
      await saveReviewResult(
        {
          id,
          fileName: index ? "Ciências.pdf" : "Atividade 100%_ Matemática.pdf",
          mimeType: "application/pdf",
          size: 1,
          sha256: "test",
          uploadedAt: new Date().toISOString(),
        },
        { text: "Questão", pages: 1, method: "pdf-text", pageTexts: ["Questão"] },
        [
          {
            number: 1,
            text: "Quanto é 2+2?",
            prompt: "Quanto é 2+2?",
            answerKey: "B",
            alternatives: [
              { label: "A", text: "3" },
              { label: "B", text: "4" },
            ],
            pageStart: 1,
            pageEnd: 1,
            confidence: "high",
          },
        ],
      );
    await writeFile(join(directory, randomUUID() + ".json"), "{broken");
    const first = await request(app).get("/documents").query({ pageSize: "1" }).expect(200);
    assert.equal(first.body.total, 2);
    assert.equal(first.body.pages, 2);
    assert.equal(first.body.unavailableCount, 1);
    const second = await request(app)
      .get("/documents")
      .query({ page: "2", pageSize: "1" })
      .expect(200);
    assert.notEqual(first.body.extractions[0].id, second.body.extractions[0].id);
    const found = await request(app).get("/documents").query({ q: "100%_" }).expect(200);
    assert.equal(found.body.total, 1);
    assert.equal(found.body.extractions[0].id, ids[0]);
    assert.equal("sourceText" in found.body.extractions[0], false);
    const review = (await request(app).get(`/documents/${ids[0]}/review`).expect(200)).body;
    await request(app)
      .delete(`/documents/${ids[0]}`)
      .send({
        expectedRevisions: review.questions.map(
          ({ id, revision }: { id: string; revision: string }) => ({ id, revision }),
        ),
      })
      .expect(200);
    assert.equal((await listExtractions({})).total, 1);
    const deleted = await request(app)
      .get("/documents")
      .query({ state: "deleted", q: ids[0] })
      .expect(200);
    assert.equal(deleted.body.total, 1);
    assert.ok(deleted.body.extractions[0].deletedAt);
    await request(app).post(`/documents/${ids[0]}/restore`).expect(200);
    assert.equal((await listExtractions({ state: "deleted" })).total, 0);
    assert.equal((await listExtractions({})).total, 2);
    await request(app).get("/documents").query({ state: "bogus" }).expect(400);
    assert.equal(
      (await request(app).get("/documents").expect(200)).headers["cache-control"],
      "no-store",
    );
  } finally {
    if (previous === undefined) delete process.env.MENTARY_REVIEW_DIRECTORY;
    else process.env.MENTARY_REVIEW_DIRECTORY = previous;
    if (database === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = database;
    await rm(directory, { recursive: true, force: true });
  }
});
