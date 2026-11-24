import assert from "node:assert/strict";
import { test } from "node:test";
import { illustrationUrl, questionIllustrations } from "../../frontend/src/utils/question-illustrations.js";
import { assessmentFromBank } from "../../frontend/src/utils/assessment-from-bank.js";
import { validateAssessment } from "../src/services/assessment.service.js";
import { assessmentFixture } from "./fixtures/assessment.js";

test("question illustrations use the first confirmed origin and keep its crop", () => {
  const region = { x: .12, y: .21, width: .38, height: .25 };
  const figures = questionIllustrations([
    { documentId: "ambiguous", visualReferences: [{ page: 1, kind: "image", region, association: "unconfirmed" }] },
    { documentId: "confirmed", visualReferences: [
      { page: 1, kind: "image" },
      { page: 2, kind: "image", region, association: "automatic" },
    ] },
    { documentId: "another-version", visualReferences: [{ page: 3, kind: "image", region }] },
  ]);
  assert.deepEqual(figures, [{ documentId: "confirmed", page: 2, region }]);
  assert.notEqual(figures[0]?.region, region);
  assert.equal(illustrationUrl(figures[0]!), "/documents/confirmed/preview?page=2&x=0.12&y=0.21&width=0.38&height=0.25");
  assert.deepEqual(questionIllustrations([{ documentId: "plain" }]), []);
});

test("assessment drafts copy confirmed bank figures and normalize persisted references", () => {
  const documentId = "0c6e362b-f75e-4723-91a9-3024ae2c90d8";
  const region = { x: .1, y: .2, width: .3, height: .4 };
  const [question] = assessmentFixture.questions;
  const draft = assessmentFromBank([{
    ...question!,
    sources: [{ documentId, visualReferences: [{ page: 2, kind: "image", association: "manual", region }] }],
  }]);
  assert.deepEqual(draft.questions[0]?.illustrations, [{ documentId, page: 2, region }]);
  assert.notEqual(draft.questions[0]?.illustrations?.[0]?.region, region);
  const payload = { ...assessmentFixture, questions: draft.questions, students: [{ id: "aluno", answers: {} }] };
  assert.deepEqual(validateAssessment(payload).questions[0]?.illustrations, draft.questions[0]?.illustrations);
  draft.questions[0]!.illustrations![0]!.region.width = 2;
  assert.throws(() => validateAssessment(payload), /recorte/);
});
