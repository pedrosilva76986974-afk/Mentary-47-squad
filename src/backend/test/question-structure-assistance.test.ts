import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { identifyQuestionsDetailed } from "../src/services/question-identification.service.js";

const mixedOptions = [
  "Questão 1: Qual é a capital de Pernambuco?",
  "A)",
  "Curitiba",
  "B Recife",
  "C.",
  "Natal",
  "D)",
  "Salvador",
  "E)",
  "Fortaleza",
].join("\n");
const healthy = "Questão 2: Qual é a capital do Ceará?\nA) Fortaleza\nB) Teresina\nC) Maceió";
const officialKey = "Gabarito:\n1-B\n2-A";
const labels = ["A", "B", "C", "D", "E"];
const markers = ["A)", "B Recife", "C.", "D)", "E)"];
const alternatives = [
  { label: "A", text: "Curitiba" },
  { label: "B", text: "Recife" },
  { label: "C", text: "Natal" },
  { label: "D", text: "Salvador" },
  { label: "E", text: "Fortaleza" },
];

function propose(candidate: { id: number; lines: string[] }) {
  const optionStarts = markers.map(marker => candidate.lines.indexOf(marker));
  assert.ok(optionStarts.every(index => index >= 0));
  return { id: candidate.id, firstOption: optionStarts[0]!, labels, optionStarts };
}

test("recovers standalone A through E markers locally without spending the Ollama budget", async () => {
  const original = [
    "Questão 1: Qual é a capital de Pernambuco?",
    ...alternatives.flatMap(({ label, text }) => [label, text]),
  ].join("\n");
  let requests = 0;
  const result = await identifyQuestionsDetailed([original, officialKey], {
    assist: async () => {
      requests += 1;
      return [];
    },
  });

  assert.equal(requests, 0);
  assert.equal(result.diagnostics.method, "rules");
  assert.equal(result.questions[0]?.prompt, "Qual é a capital de Pernambuco?");
  assert.deepEqual(result.questions[0]?.alternatives, alternatives);
  assert.equal(result.questions[0]?.answerKey, "B");
});

test("repairs incomplete choices from the source and then applies the printed answer key", async () => {
  const pages = [mixedOptions, healthy, officialKey];
  const local = await identifyQuestionsDetailed(pages, { assist: async () => [] });
  let supplied = 0;

  const result = await identifyQuestionsDetailed(pages, {
    assist: async candidates => {
      supplied += candidates.length;
      assert.equal(candidates.length, 1);
      assert.ok(candidates[0]!.lines.every(line => !line.includes("Gabarito")));
      return [propose(candidates[0]!)];
    },
  });

  assert.equal(supplied, 1);
  assert.equal(result.diagnostics.method, "ollama+rules");
  assert.equal(result.questions[0]?.text, local.questions[0]?.text);
  assert.equal(result.questions[0]?.prompt, "Qual é a capital de Pernambuco?");
  assert.deepEqual(result.questions[0]?.alternatives, alternatives);
  assert.equal(result.questions[0]?.answerKey, "B");
  assert.deepEqual(result.questions[0]?.missingComponents, []);
  assert.deepEqual(result.questions[1], local.questions[1]);
});

test("splits a swallowed choice at its original marker without dropping option text", async () => {
  const source = [
    "Questão 1: Qual é a capital de Pernambuco?",
    "A) Curitiba",
    "B",
    "Recife",
    "C) Natal",
    "D) Salvador",
    "E) Fortaleza",
  ].join("\n");
  const pages = [source, officialKey];
  const local = await identifyQuestionsDetailed(pages, { assist: async () => [] });
  assert.deepEqual(local.questions[0]?.alternatives, [
    { label: "A", text: "Curitiba\nB\nRecife" },
    ...alternatives.slice(2),
  ]);

  const result = await identifyQuestionsDetailed(pages, {
    assist: async ([candidate]) => {
      assert.ok(candidate);
      const optionStarts = ["A) Curitiba", "B", "C) Natal", "D) Salvador", "E) Fortaleza"]
        .map(marker => candidate.lines.indexOf(marker));
      return [{ id: candidate.id, labels, firstOption: optionStarts[0]!, optionStarts }];
    },
  });

  assert.equal(result.diagnostics.method, "ollama+rules");
  assert.equal(result.questions[0]?.text, local.questions[0]?.text);
  assert.deepEqual(result.questions[0]?.alternatives, alternatives);
  assert.equal(result.questions[0]?.answerKey, "B");
});

test("leaves an answer pending after a successful repair without a printed key", async () => {
  const result = await identifyQuestionsDetailed([mixedOptions], {
    assist: async candidates => [propose(candidates[0]!)],
  });

  assert.deepEqual(result.questions[0]?.alternatives, alternatives);
  assert.equal(result.questions[0]?.answerKey, undefined);
  assert.deepEqual(result.questions[0]?.missingComponents, ["answer"]);
});

test("ignores proposals with an unknown candidate or offsets unsupported by the source", async () => {
  const pages = [mixedOptions, healthy, officialKey];
  const local = await identifyQuestionsDetailed(pages, { assist: async () => [] });
  const invalid = await identifyQuestionsDetailed(pages, {
    assist: async candidates => {
      const candidate = candidates[0]!;
      const proposal = propose(candidate);
      const wrongStart = candidate.lines.indexOf("Curitiba");
      return [
        { ...proposal, id: proposal.id + 1000 },
        { ...proposal, firstOption: wrongStart, optionStarts: [wrongStart, ...proposal.optionStarts.slice(1)] },
      ];
    },
  });

  assert.equal(invalid.diagnostics.method, "rules");
  assert.deepEqual(invalid.questions, local.questions);
});

test("keeps the local result when Ollama rejects or returns after the document deadline", { timeout: 3000 }, async () => {
  const pages = [mixedOptions, officialKey];
  const local = await identifyQuestionsDetailed(pages, { assist: async () => [] });
  const failed = await identifyQuestionsDetailed(pages, {
    assist: async () => {
      throw new Error("Ollama unavailable");
    },
  });

  assert.equal(failed.diagnostics.method, "rules");
  assert.deepEqual(failed.questions, local.questions);

  let request: Promise<ReturnType<typeof propose>[]> | undefined;
  let modelSignal: AbortSignal | undefined;
  let returned = false;
  const timedOut = await identifyQuestionsDetailed(pages, {
    budgetMs: 10,
    assist: (candidates, signal) => {
      modelSignal = signal;
      request = delay(150).then(() => {
        returned = true;
        return [propose(candidates[0]!)];
      });
      return request;
    },
  });

  assert.ok(modelSignal?.aborted);
  assert.equal(returned, false);
  assert.equal(timedOut.diagnostics.method, "rules");
  assert.deepEqual(timedOut.questions, local.questions);
  await request;
  assert.deepEqual(timedOut.questions, local.questions);
});

test("propagates cancellation of the upload while assistance is in flight", async () => {
  const controller = new AbortController();
  const reason = new Error("Upload cancelled");

  await assert.rejects(
    identifyQuestionsDetailed([mixedOptions], {
      signal: controller.signal,
      assist: async () => {
        controller.abort(reason);
        return [];
      },
    }),
    error => error === reason,
  );
});

test("keeps every question when only one can be sent to Ollama", async () => {
  const pages = [mixedOptions, mixedOptions.replace("Questão 1:", "Questão 2:"),
    mixedOptions.replace("Questão 1:", "Questão 3:")];
  const result = await identifyQuestionsDetailed(pages, {
    assist: async (candidates) => {
      assert.deepEqual(candidates.map(candidate => candidate.id), [0]);
      return candidates.map(propose);
    },
  });
  assert.deepEqual(result.questions.map(question => question.number), [1, 2, 3]);
  assert.deepEqual(result.questions[0]?.alternatives, alternatives);
  assert.ok((result.questions[1]?.alternatives?.length ?? 0) < 5);
  assert.ok((result.questions[2]?.alternatives?.length ?? 0) < 5);
});
