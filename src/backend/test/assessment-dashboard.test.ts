import assert from "node:assert/strict";
import { test } from "node:test";
import { demoAssessments } from "../../frontend/src/utils/assessment-demo.js";
import { assessmentReportCsv, needsAttention, percentage, relatedQuestions } from "../../frontend/src/utils/assessment-dashboard.js";

test("dashboard attention respects the selected boundary and never classifies an empty sample", () => {
  const row = demoAssessments()[0]!.results.skills[1]!;
  assert.equal(needsAttention(row, 60), true);
  assert.equal(needsAttention(row, 50), false);
  assert.equal(needsAttention({ ...row, percentage: 60 }, 60), false);
  assert.equal(needsAttention({ ...row, total: 0 }, 100), false);
  assert.equal(percentage(0, 0), 0);
  assert.equal(percentage(1, 3), 33.33);
});

test("local dashboard examples reconcile students, questions and omissions without entering storage", () => {
  for (const detail of demoAssessments()) {
    for (const groups of [detail.results.students, detail.results.questions]) {
      for (const key of ["correct", "incorrect", "omitted", "total"] as const) assert.equal(groups.reduce((sum, row) => sum + row[key], 0), detail.results.summary[key]);
    }
    assert.equal(detail.results.summary.percentage, percentage(detail.results.summary.correct, detail.results.summary.total));
    assert.equal(relatedQuestions(detail, "skills", "EF05MA08").length, 2);
    assert.equal(relatedQuestions(detail, "descriptors", "Multiplicação e divisão").length, 2);
    assert.equal(relatedQuestions(detail, "skills", "inexistente").length, 0);
  }
});

test("CSV keeps missing times explicit, quotes content and neutralizes spreadsheet formulas", () => {
  const detail = structuredClone(demoAssessments()[0]!);
  detail.title = '=HYPERLINK("https://example.test")';
  detail.results.students[0]!.id = '@SUM(1;2)';
  detail.results.students[0]!.averageDurationMs = null;
  const csv = assessmentReportCsv(detail);
  assert.ok(csv.startsWith('\uFEFF"Aplicação";'));
  assert.ok(csv.includes('"\'=HYPERLINK(""https://example.test"")"'));
  assert.ok(csv.includes('"\'@SUM(1;2)"'));
  assert.ok(csv.includes('"Não informado"'));
  assert.equal(csv.split("\r\n").length, 6 + 6 + 3 + 3 + 2);
});
