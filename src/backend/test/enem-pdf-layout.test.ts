import assert from "node:assert/strict";
import { test } from "node:test";
import { groupPageText } from "../src/services/document-extraction.service.js";
import { identifyQuestionsDetailed } from "../src/services/question-identification.service.js";

const item = (str: string, x: number, y: number, width: number, fontName = "body") => ({
  str,
  width,
  fontName,
  height: 10,
  transform: [10, 0, 0, 10, x, y],
});

test("question headings preserve narrow columns and separate option glyphs from their text", async () => {
  const questions = [
    { number: 6, x: 66, theme: "esquerda" },
    { number: 7, x: 324, theme: "direita" },
  ];
  const items = questions.flatMap(({ number, x, theme }) => [
    item(`QUESTÃO ${number}`, x, 700, 65),
    item(`Este é o enunciado da coluna ${theme}. Qual alternativa o descreve?`, x, 680, 246),
    ..."ABCDE".split("").flatMap((label, index) => {
      const y = 640 - 15 * index;
      return [
        item(label, x, y, 10, "option-badge"),
        item(`Alternativa ${index + 1} da coluna ${theme}`, x + 13, y, 233),
      ];
    }),
  ]);

  const text = groupPageText(items, 602);
  const structured = await identifyQuestionsDetailed([text]);

  assert.deepEqual(structured.questions.map(question => question.number), [6, 7]);
  for (const [index, { theme }] of questions.entries()) {
    const question = structured.questions[index]!;
    assert.match(question.prompt ?? "", new RegExp(`coluna ${theme}`));
    assert.deepEqual(question.alternatives, Array.from("ABCDE", (label, index) => ({
      label,
      text: `Alternativa ${index + 1} da coluna ${theme}`,
    })));
  }
});
