import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { app } from "../src/app.js";
import { saveReviewResult } from "../src/services/review-results.service.js";

test("extraction deletion is reversible, rejects stale versions and blocks further edits", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mentary-trash-"));
  const previous = process.env.MENTARY_REVIEW_DIRECTORY;
  const originalDatabase = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  process.env.MENTARY_REVIEW_DIRECTORY = directory;
  try {
    const id = randomUUID();
    await saveReviewResult(
      {
        id,
        fileName: "fixture.pdf",
        mimeType: "application/pdf",
        size: 1,
        sha256: "test",
        uploadedAt: new Date().toISOString(),
      },
      { text: "Quanto é 2+2?", pages: 1, method: "pdf-text", pageTexts: ["Quanto é 2+2?"] },
      [
        {
          number: 1,
          text: "Quanto é 2+2?",
          prompt: "Quanto é 2+2?",
          alternatives: [
            { label: "A", text: "4" },
            { label: "B", text: "5" },
          ],
          answerKey: "A",
          pageStart: 1,
          pageEnd: 1,
          confidence: "high",
        },
      ],
    );
    const original = (await request(app).get(`/documents/${id}/review`).expect(200)).body;
    const expectedRevisions = original.questions.map(
      ({ id, revision }: { id: string; revision: string }) => ({ id, revision }),
    );
    await request(app)
      .delete(`/documents/${id}`)
      .send({ expectedRevisions: [{ id: expectedRevisions[0].id, revision: "old" }] })
      .expect(409);
    await request(app).get(`/documents/${id}/review`).expect(200);
    await request(app).delete(`/documents/${id}`).send({ expectedRevisions }).expect(200);
    await request(app).get(`/documents/${id}/review`).expect(404);
    await request(app)
      .patch(`/documents/${id}/review/questions/${id}-q1`)
      .send({ reviewedBy: "Another person" })
      .expect(404);
    await request(app).post(`/documents/${id}/classification`).expect(404);
    await request(app).delete(`/documents/${id}`).send({ expectedRevisions }).expect(200);
    await request(app).post(`/documents/${id}/restore`).expect(200);
    const restored = (await request(app).get(`/documents/${id}/review`).expect(200)).body;
    assert.deepEqual(restored.questions, original.questions);
    await request(app).post(`/documents/${randomUUID()}/restore`).expect(404);
  } finally {
    if (previous === undefined) delete process.env.MENTARY_REVIEW_DIRECTORY;
    else process.env.MENTARY_REVIEW_DIRECTORY = previous;
    if (originalDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabase;
    await rm(directory, { recursive: true, force: true });
  }
});
