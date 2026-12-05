import assert from "node:assert/strict";
import { test } from "node:test";
import type { PedagogicalJob } from "../../frontend/src/types/review.js";
import { CLASSIFICATION_VERSION, classificationProgress, shouldRestartClassification } from "../../frontend/src/utils/classification-progress.js";

test("previously stored fetch failures display recovery instructions", () => {
  const progress = classificationProgress({ status: "failed", error: "fetch failed", suggestions: [] }, 1);
  assert.match(progress.message, /Classificar novamente/);
  assert.doesNotMatch(progress.message, /fetch failed/);
});

test("cancelled and failed classifications explicitly distinguish partial results from completion", () => {
  const suggestions: PedagogicalJob["suggestions"] = [{
    questionId: "q1", area: "Matemática", discipline: "Matemática", questionType: "Múltipla escolha",
    grade: "", topic: "Adição", descriptor: "Somar", difficulty: "easy",
  }];
  for (const status of ["cancelled", "failed"] as const) {
    const progress = classificationProgress({ status, suggestions, error: "Tempo excedido." }, 3);
    assert.match(progress.message, /1 de 3 questões já classificadas foram mantidas/);
    assert.notEqual(progress.label, "Concluída");
  }
  const completed = classificationProgress({ status: "completed", suggestions }, 1);
  assert.equal(completed.label, "Concluída");
  assert.doesNotMatch(completed.message, /mantidas/);
  assert.equal(classificationProgress({ status: "queued", suggestions: [] }, 3).label, "Em andamento");
});

test("opening a review requests fresh classifications when a completed result is stale", () => {
  const completed: PedagogicalJob = { version: CLASSIFICATION_VERSION, status: "completed", suggestions: [] };
  assert.equal(shouldRestartClassification({ ...completed, stale: true }), true);
  assert.equal(shouldRestartClassification(completed), false);
  assert.equal(shouldRestartClassification({ ...completed, version: CLASSIFICATION_VERSION - 1 }), true);
  assert.equal(shouldRestartClassification({ ...completed, status: "running", stale: true }), false);
  assert.equal(shouldRestartClassification({ ...completed, status: "failed" }), false);
});
