import assert from "node:assert/strict";
import test from "node:test";
import { lastSchoolYear, singleSchoolYear } from "../src/services/pedagogical-fields.service.js";

test("série: a faixa da BNCC indica o último ano", () => {
  assert.equal(lastSchoolYear("6º ao 9º ano do Ensino Fundamental"), "9º ano do Ensino Fundamental");
  assert.equal(lastSchoolYear("1º ao 3º ano do Ensino Médio"), "3ª série do Ensino Médio");
  assert.equal(lastSchoolYear("Ensino Médio"), "");
});

test("série: aceita uma só e recusa faixa ou etapa", () => {
  assert.equal(singleSchoolYear("9º ano"), "9º ano do Ensino Fundamental");
  assert.equal(singleSchoolYear("3º ano do Ensino Médio"), "3ª série do Ensino Médio");
  assert.equal(singleSchoolYear("3ª série"), "3ª série do Ensino Médio");
  for (const value of ["6º ao 9º ano do Ensino Fundamental", "1º ao 3º ano do Ensino Médio", "Ensino Médio", "", undefined])
    assert.equal(singleSchoolYear(value), "");
});
