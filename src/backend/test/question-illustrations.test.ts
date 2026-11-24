import assert from "node:assert/strict";
import { test } from "node:test";
import { illustrationUrl, questionIllustrations } from "../../frontend/src/utils/question-illustrations.js";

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
