import test from "node:test";
import assert from "node:assert/strict";
import { questionQuality } from "../../frontend/src/utils/question-quality.js";
import { processAssessment, type AssessmentInput } from "../src/services/assessment.service.js";

const base = { id: "q1", correct: 5, omitted: 0, total: 10, percentage: 50, answerKey: "A", distribution: { A: 5, B: 3, C: 2 }, discrimination: 0.5 };
const kinds = (question: Parameters<typeof questionQuality>[0]) => questionQuality(question).map(flag => flag.kind);

test("a balanced question raises no quality flag", () => {
  assert.deepEqual(kinds(base), []);
});

test("small samples are not judged", () => {
  assert.deepEqual(kinds({ ...base, total: 4, percentage: 100, correct: 4 }), []);
});

test("extreme success rates, strong distractors and blanks are flagged", () => {
  assert.deepEqual(kinds({ ...base, correct: 10, percentage: 100, distribution: { A: 10, B: 0 } }), ["easy"]);
  assert.deepEqual(kinds({ ...base, correct: 1, percentage: 10, distribution: { A: 1, B: 7, C: 2 } }), ["hard", "distractor"]);
  assert.deepEqual(kinds({ ...base, omitted: 4, distribution: { A: 5, B: 1 } }), ["omitted"]);
  assert.match(questionQuality({ ...base, distribution: { A: 3, B: 5 } })[0]!.message, /alternativa B .*gabarito \(A\)/);
});

test("low and negative discrimination are told apart", () => {
  assert.deepEqual(kinds({ ...base, discrimination: 0.1 }), ["discrimination"]);
  assert.deepEqual(kinds({ ...base, discrimination: -0.3 }), ["inverted"]);
  assert.deepEqual(kinds({ ...base, discrimination: null }), []);
});

test("processAssessment computes discrimination from the top and bottom groups", () => {
  const questions: AssessmentInput["questions"] = ["q1", "q2"].map(id => ({ id, prompt: id, answerKey: "A", alternatives: [{ label: "A", text: "a" }, { label: "B", text: "b" }] }));
  // q1 separa: os 5 melhores acertam, os 5 piores erram. q2: todos acertam.
  const students = Array.from({ length: 10 }, (_, index) => ({
    id: `s${index}`,
    answers: { q1: { answer: index < 5 ? "A" : "B" }, q2: { answer: "A" } },
  }));
  const results = processAssessment({ externalId: "e", schoolId: "s", classId: "c", title: "t", appliedAt: "2026-01-01", questions, students });
  assert.equal(results.version, 3);
  assert.equal(results.questions[0]!.discrimination, 1);
  assert.equal(results.questions[1]!.discrimination, 0);
  assert.equal(results.questions[0]!.answerKey, "A");
  const few = processAssessment({ externalId: "e", schoolId: "s", classId: "c", title: "t", appliedAt: "2026-01-01", questions, students: students.slice(0, 9) });
  assert.equal(few.questions[0]!.discrimination, null);
});
