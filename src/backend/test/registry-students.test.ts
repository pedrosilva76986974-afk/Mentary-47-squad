import assert from "node:assert/strict";
import { test } from "node:test";
import { studentsFromClass } from "../../frontend/src/utils/registry-students.js";

test("class students replace blank rows, keep answered ones and separate namesakes", () => {
  const answered = { id: "estudante-9", answers: { q1: { answer: "A" } } };
  const result = studentsFromClass([{ id: "estudante-1", answers: {} }, answered], ["Ana", "Ana", "Bia"]);
  assert.deepEqual(result.map((student) => student.id), ["estudante-9", "Ana", "Ana (2)", "Bia"]);
  assert.equal(result[0], answered);
  assert.deepEqual(studentsFromClass(result, ["Ana", "Ana", "Bia"]).map((s) => s.id), result.map((s) => s.id));
});
