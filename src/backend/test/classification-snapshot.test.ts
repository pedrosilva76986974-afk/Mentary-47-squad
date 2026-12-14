import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { classificationIsStale, hashSnapshot, type ClassificationJob } from "../src/services/pedagogical-classification.service.js";
import { saveReviewResult } from "../src/services/review-results.service.js";

test("a job read back from JSONB, with reordered keys, is not stale", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mentary-snapshot-"));
  const previous = { ...process.env };
  process.env.MENTARY_REVIEW_DIRECTORY = directory;
  delete process.env.DATABASE_URL;
  try {
    const id = randomUUID();
    const alternatives = [{ label: "A", text: "3" }, { label: "B", text: "4" }];
    await saveReviewResult(
      { id, fileName: "test.pdf", mimeType: "application/pdf", size: 10, sha256: "test", uploadedAt: new Date().toISOString() },
      { pages: 1, method: "pdf-text", text: "test", pageTexts: ["test"] },
      [{ number: 1, text: "Quanto é 2 + 2?", prompt: "Quanto é 2 + 2?", alternatives, pageStart: 1, pageEnd: 1, confidence: "high" }],
    );
    // Same content as the review, in the key order JSONB returns.
    const source = [{ id: `${id}-q1`, prompt: "Quanto é 2 + 2?", alternatives: alternatives.map(({ label, text }) => ({ text, label })) }];
    const reordered = source.map(({ id, prompt, alternatives }) => ({ id, alternatives, prompt }));
    assert.equal(hashSnapshot(source), hashSnapshot(reordered));
    const job = { documentId: id, source: reordered, sourceHash: "", suggestions: [] } as unknown as ClassificationJob;
    assert.equal(await classificationIsStale(id, job), false);
    job.source![0]!.prompt = "Quanto é 3 + 3?";
    assert.equal(await classificationIsStale(id, job), true, "real content changes must still be detected");
  } finally {
    process.env = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
