import test from "node:test";
import assert from "node:assert/strict";
import { parsePlanReview, suggestActivities, validateActivities, validateFocus } from "../src/services/recovery-plan.service.js";

test("a decision needs a reviewer, and rejecting also needs the reason", () => {
  const base = { expectedRevision: 1, reviewer: "Coordenação" };
  assert.equal(parsePlanReview({ ...base, status: "approved" }).status, "approved");
  assert.throws(() => parsePlanReview({ expectedRevision: 1, status: "approved" }), /responsável/);
  assert.throws(() => parsePlanReview({ ...base, status: "rejected" }), /motivo/);
  assert.throws(() => parsePlanReview({ ...base, status: "rejected", reviewNote: "   " }), /motivo/);
  assert.equal(parsePlanReview({ ...base, status: "rejected", reviewNote: "Atividades longas demais" }).note, "Atividades longas demais");
});

test("focus accepts 1 to 6 distinct gaps with a valid success rate", () => {
  assert.deepEqual(validateFocus([{ kind: "skill", id: " EF09MA14 ", percentage: 32.456 }]), [{ kind: "skill", id: "EF09MA14", percentage: 32.46 }]);
  assert.throws(() => validateFocus([]), /1 a 6/);
  assert.throws(() => validateFocus(Array.from({ length: 7 }, (_, i) => ({ kind: "skill", id: `S${i}`, percentage: 10 }))), /1 a 6/);
  assert.throws(() => validateFocus([{ kind: "other", id: "x", percentage: 10 }]), /inválida/);
  assert.throws(() => validateFocus([{ kind: "skill", id: "x", percentage: 120 }]), /Percentual/);
  assert.throws(() => validateFocus([{ kind: "skill", id: "x", percentage: 1 }, { kind: "skill", id: "x", percentage: 2 }]), /repetidas/);
});

test("activities need title, objective and description", () => {
  const activity = { focus: "EF09MA14", title: "Título", objective: "Resolver", description: "Passos", duration: "1 aula" };
  assert.equal(validateActivities([activity]).length, 1);
  assert.throws(() => validateActivities([]), /1 a 10/);
  assert.throws(() => validateActivities([{ ...activity, title: " " }]), /título/);
  assert.equal(validateActivities([{ title: "T", objective: "O", description: "D" }])[0]!.duration, "");
});

test("model output is clipped to the limits instead of discarding the plan", async () => {
  const previous = { fetch: globalThis.fetch, model: process.env.OLLAMA_MODEL };
  process.env.OLLAMA_MODEL = "test-model";
  let request: { messages: Array<{ content: string }> } | undefined;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    request = JSON.parse(String(init.body));
    const activities = Array.from({ length: 3 }, () => ({ focus: "EF09MA14", title: "T".repeat(500), objective: "Objetivo", description: "Descrição", duration: "1 aula" }));
    return new Response(JSON.stringify({ message: { content: JSON.stringify({ activities }) } }));
  }) as typeof fetch;
  try {
    const activities = await suggestActivities([{ kind: "skill", id: "EF09MA14", percentage: 30 }], new Map([["EF09MA14", "Resolver problemas"]]));
    assert.equal(activities.length, 3);
    assert.equal(activities[0]!.title.length, 120);
    assert.match(request!.messages[1]!.content, /Resolver problemas/);
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.model === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = previous.model;
  }
});

test("an unusable model answer becomes a clear error", async () => {
  const previous = { fetch: globalThis.fetch, model: process.env.OLLAMA_MODEL };
  process.env.OLLAMA_MODEL = "test-model";
  globalThis.fetch = (async () => new Response(JSON.stringify({ message: { content: "{oops" } }))) as unknown as typeof fetch;
  try {
    await assert.rejects(suggestActivities([{ kind: "descriptor", id: "Somar", percentage: 30 }], new Map()), /incompleto/);
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.model === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = previous.model;
  }
});
