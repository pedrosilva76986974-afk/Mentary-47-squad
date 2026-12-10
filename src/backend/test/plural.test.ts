import assert from "node:assert/strict";
import { test } from "node:test";
import { plural } from "../../frontend/src/utils/plural.js";

test("plural agrees the word with the number", () => {
  assert.equal(plural(0, "questão", "questões"), "0 questões");
  assert.equal(plural(1, "questão", "questões"), "1 questão");
  assert.equal(plural(2, "aplicação", "aplicações"), "2 aplicações");
  assert.equal(plural(1250, "aluno", "alunos"), "1.250 alunos");
});
