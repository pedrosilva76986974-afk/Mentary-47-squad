import assert from "node:assert/strict";
import test from "node:test";
import { locateQuestionRegions } from "../src/services/question-regions.service.js";

test("região: questão que começa com imagem usa o primeiro texto abaixo dela", () => {
  const line = (text: string, y: number) => ({ text, x: .06, y, width: .4, height: .015 });
  const regions = locateQuestionRegions([
    line("QUESTÃO 01", .13),
    line("Disponível em: http://thumbpress.com.", .68),
    line("QUESTÃO 02", .8),
    line("Texto da segunda questão", .82),
  ], 2);
  assert.equal(regions.length, 2);
  assert.equal(regions[0]!.text, "Disponível em: http://thumbpress.com.");
  assert.ok(regions[0]!.region.y + regions[0]!.region.height <= .8);
});
