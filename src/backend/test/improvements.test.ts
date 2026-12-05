import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultDashboardConfig,
  validateDashboardConfig,
  assessmentQuestionSet,
} from "../src/services/assessment-management.service.js";
import { assessmentFixture } from "./fixtures/assessment.js";
import {
  assessmentAlerts,
  defaultDashboardConfig as frontendDefaults,
} from "../../frontend/src/utils/assessment-alerts.js";
import { demoAssessments } from "../../frontend/src/utils/assessment-demo.js";
import { reviewIssues, reconcileReview } from "../../frontend/src/utils/review-checklist.js";
import { createQuestionDraft } from "../../frontend/src/utils/review-draft.js";
import type { Question } from "../../frontend/src/types/review.js";

test("dashboard settings agree across layers and reject contradictory limits", () => {
  assert.deepEqual(frontendDefaults, defaultDashboardConfig);
  for (const config of [
    { ...defaultDashboardConfig, criticalThreshold: 61 },
    { ...defaultDashboardConfig, minimumResponses: 0 },
    { ...defaultDashboardConfig, omissionThreshold: NaN },
  ])
    assert.throws(() => validateDashboardConfig(config));
  assert.deepEqual(
    validateDashboardConfig({ ...defaultDashboardConfig, extra: "ignored" }),
    defaultDashboardConfig,
  );
});
test("question fingerprints ignore database key order but distinguish changed answer keys", () => {
  const original = structuredClone(assessmentFixture);
  const reordered = structuredClone(original);
  reordered.questions.reverse();
  reordered.questions.forEach((q) => q.alternatives.reverse());
  assert.equal(assessmentQuestionSet(original), assessmentQuestionSet(reordered));
  reordered.questions[0]!.answerKey = "B";
  assert.notEqual(assessmentQuestionSet(original), assessmentQuestionSet(reordered));
});
test("alerts respect sample size, exact boundaries and answered-only alternative denominators", () => {
  const detail = demoAssessments()[0]!;
  const config = { ...defaultDashboardConfig, minimumResponses: 1000 };
  assert.ok(assessmentAlerts(detail, config).every((alert) => alert.level === "sample"));
  detail.results.skills = [
    {
      id: "skill",
      correct: 2,
      incorrect: 1,
      omitted: 1,
      total: 4,
      percentage: 50,
      averageDurationMs: null,
    },
  ];
  detail.results.descriptors = [];
  detail.results.questions = [
    {
      id: "q",
      correct: 2,
      incorrect: 0,
      omitted: 2,
      total: 4,
      percentage: 50,
      averageDurationMs: null,
      distribution: { A: 2, B: 0 },
    },
  ];
  const alerts = assessmentAlerts(detail, {
    ...config,
    minimumResponses: 4,
    attentionThreshold: 50,
    omissionThreshold: 50,
  });
  assert.equal(
    alerts.some((alert) => alert.dimension === "skills"),
    false,
  );
  assert.ok(alerts.some((alert) => alert.id === "omission:q"));
  assert.ok(alerts.find((alert) => alert.id === "alternative:q")?.message.includes("Base: 2"));
  assert.equal(new Set(alerts.map((alert) => alert.id)).size, alerts.length);
});
test("review checklist uses drafts without requiring optional BNCC, reconciliation never publishes", () => {
  const remote: Question = {
    id: "q",
    number: 1,
    text: "Pergunta",
    prompt: "Pergunta",
    pageStart: 1,
    pageEnd: 1,
    status: "approved",
    revision: "new",
    reviewedBy: "Pessoa",
    answerKey: "B",
    alternatives: [
      { label: "A", text: "Um" },
      { label: "B", text: "Dois" },
    ],
  };
  assert.deepEqual(reviewIssues(remote), []);
  const local = createQuestionDraft(remote);
  local.prompt = "Novo texto";
  local.expectedRevision = "old";
  local.answerKey = null;
  local.reviewedBy = "";
  assert.deepEqual(reviewIssues(remote, local), ["Gabarito", "Responsável"]);
  const merged = reconcileReview(remote, local, ["Enunciado"]);
  assert.equal(merged.prompt, "Novo texto");
  assert.equal(merged.answerKey, "B");
  assert.equal(merged.expectedRevision, "new");
  assert.equal(merged.status, "pending_review");
  assert.equal(remote.prompt, "Pergunta");
  assert.equal(local.expectedRevision, "old");
});
