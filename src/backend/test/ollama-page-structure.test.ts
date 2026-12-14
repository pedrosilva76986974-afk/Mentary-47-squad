import assert from "node:assert/strict";
import { test } from "node:test";
import { reconstructPageStructure } from "../src/services/ollama-page-structure.service.js";

const candidate = {
  page: 12,
  lines: [
    "Cabeçalho da prova",
    "QUESTÃO",
    "15",
    "Texto de apoio sobre recursos naturais.",
    "Qual elemento representa um curso de água?",
    "AFloresta",
    "BEstrada",
    "CMontanha",
    "DRio",
    "ELago",
    "QUESTÃO 16: Qual fica no norte?",
    "A",
    "Boa Vista",
    "B) Maceió",
    "C) Vitória",
    "Gabarito: 16-A",
  ],
};
const first = { start: 1, optionStarts: [5, 6, 7, 8, 9], end: 10 };
const second = { start: 10, optionStarts: [11, 13, 14], end: 15 };

test("rebuilds multiple questions from original page lines with glued and isolated choices", () => {
  const result = reconstructPageStructure(candidate, JSON.stringify({ questions: [first, second] }));
  assert.deepEqual(result.map(question => question.number), [15, 16]);
  assert.equal(result[0]?.prompt, "Texto de apoio sobre recursos naturais.\nQual elemento representa um curso de água?");
  assert.deepEqual(result[0]?.alternatives?.map(option => option.text), ["Floresta", "Estrada", "Montanha", "Rio", "Lago"]);
  assert.deepEqual(result[1]?.alternatives?.map(option => option.text), ["Boa Vista", "Maceió", "Vitória"]);
  assert.ok(result.every(question => question.pageStart === 12 && question.answerKey === undefined));
});

test("rejects spans crossing questions or answer keys, incomplete glued labels and invented text", () => {
  const invalid = [
    { ...first, end: 11 },
    { ...second, end: 16 },
    { ...first, optionStarts: first.optionStarts.slice(0, 4) },
    { ...first, prompt: "Texto alucinado" },
    { ...first, optionStarts: [5, 6, 7, 9, 8] },
  ];
  for (const proposal of invalid) {
    assert.deepEqual(reconstructPageStructure(candidate, JSON.stringify({ questions: [proposal] })), []);
  }
});

test("keeps an unnumbered question unnumbered when its structure is evidenced by the page", () => {
  const result = reconstructPageStructure(
    { page: 2, lines: ["Qual é o próximo mês?", "A) Março", "B) Abril", "C) Maio"] },
    JSON.stringify({ questions: [{ start: 0, optionStarts: [1, 2, 3], end: 4 }] }),
  );
  assert.equal(result.length, 1);
  assert.equal(result[0]?.number, null);
  assert.equal(result[0]?.pageStart, 2);
});
