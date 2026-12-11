import assert from "node:assert/strict";
import test from "node:test";
import { findSaebLevel, saebCandidates, saebLevels, saebScaleId } from "../src/services/saeb.service.js";

test("SAEB: escala só existe para Português e Matemática nas séries avaliadas", async () => {
  assert.equal(saebScaleId("Matemática", "9º ano"), "MT9");
  assert.equal(saebScaleId("Língua Portuguesa", "5º ano do Ensino Fundamental"), "LP5");
  assert.equal(saebScaleId("Matemática", "3ª série do Ensino Médio"), "MT3EM");
  assert.equal(saebScaleId("Matemática", "6º ao 9º ano"), undefined);
  assert.equal(saebScaleId("Matemática", "3º ano do Ensino Fundamental"), undefined);
  assert.equal(saebScaleId("História", "9º ano"), undefined);
  assert.equal((await findSaebLevel("MT9-5"))?.range.includes("300"), true);
  assert.equal(await findSaebLevel("MT9-99"), undefined);
  assert.equal(saebCandidates(await saebLevels("MT9"), "Calcular a hipotenusa usando o Teorema de Pitágoras")[0]?.id.startsWith("MT9-"), true);
});
