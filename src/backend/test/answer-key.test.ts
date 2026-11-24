import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPrintedAnswerKey, isPrintedAnswerKeyPage } from "../src/services/answer-key.service.js";
import type { ParsedQuestion } from "../src/services/question-parser.service.js";

const question: ParsedQuestion = {
  number: 3,
  text: "Sobre hardware?",
  prompt: "Sobre hardware?",
  responseType: "multiple_choice",
  alternatives: [
    { label: "A", text: "Software de sistemas." },
    { label: "B", text: "Software aplicativo." },
    { label: "C", text: "Hardware." },
  ],
  missingComponents: ["answer"],
  pageStart: 1,
  pageEnd: 1,
  confidence: "high",
};

test("answer key associates a numbered printed choice with its question", () => {
  const [result] = applyPrintedAnswerKey([question], ["GABARITO\n3-B"]);

  assert.equal(result?.answerKey, "B");
  assert.deepEqual(result?.missingComponents, []);
});

test("answer key leaves an answer unset when its label is not present among alternatives", () => {
  const [result] = applyPrintedAnswerKey([question], ["GABARITO\n3-E"]);

  assert.equal(result?.answerKey, undefined);
  assert.deepEqual(result?.missingComponents, ["answer"]);
});

test("answer key does not replace an answer key already identified in the question", () => {
  const [result] = applyPrintedAnswerKey([{ ...question, answerKey: "A" }], ["GABARITO\n3-B"]);

  assert.equal(result?.answerKey, "A");
});

test("answer key reads compact labels with or without punctuation", () => {
  const [first, second, third] = applyPrintedAnswerKey(
    [question, { ...question, number: 4 }, { ...question, number: 5 }],
    ["Gabarito: 3-A 4 B 5-C"],
  );

  assert.equal(first?.answerKey, "A");
  assert.equal(second?.answerKey, "B");
  assert.equal(third?.answerKey, "C");
});

test("answer key ignores numbered explanatory prose after the key section", () => {
  const [result] = applyPrintedAnswerKey([question], [
    "Gabarito",
    "Comentários das respostas:",
    "3) A resposta correta deve considerar as alternativas disponíveis.",
  ]);

  assert.equal(result?.answerKey, undefined);
});

test("answer key pairs question-number rows with answer-letter rows", () => {
  const [first, second, third] = applyPrintedAnswerKey(
    [question, { ...question, number: 4 }, { ...question, number: 5 }],
    ["Gabarito", "3 4 5", "A C B"],
  );

  assert.equal(first?.answerKey, "A");
  assert.equal(second?.answerKey, "C");
  assert.equal(third?.answerKey, "B");
});

test("answer key reads compact Q-number entries from a generated worksheet", () => {
  const [first, second, ninth] = applyPrintedAnswerKey(
    [{ ...question, number: 1 }, { ...question, number: 2 }, { ...question, number: 9 }],
    ["GABARITO OFICIAL DE REFERÊNCIA: Q01: C Q02: B Q09: A"],
  );

  assert.equal(first?.answerKey, "C");
  assert.equal(second?.answerKey, "B");
  assert.equal(ninth?.answerKey, "A");
});

test("official tables distinguish English and Spanish even when columns share a line", () => {
  const table = "GABARITO\nQUESTÃO | QUESTÃO GABARITO\nINGLÊS ESPANHOL\n1 | C | A | 46 | B\n47 | C\n48 | A";
  assert.ok(isPrintedAnswerKeyPage(table));
  const input = [
    { ...question, number: 1 },
    { ...question, number: 1, pageStart: 2, pageEnd: 2 },
    { ...question, number: 1, pageStart: 3, pageEnd: 3 },
    { ...question, number: 46 },
  ];
  const keys = applyPrintedAnswerKey(input, [
    "Questões de 01 a 05 (opção inglês)\nQUESTÃO 01",
    "Questões de 01 a 05 (opção espanhol)\nQUESTÃO 01",
    "Texto sem indicação da questão",
    table,
  ]);
  assert.deepEqual(keys.map(item => item.answerKey), ["C", "A", undefined, "B"]);
});
