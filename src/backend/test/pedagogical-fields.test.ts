import assert from "node:assert/strict";
import { test } from "node:test";
import { explicitGrade, isUsefulDescriptor, classificationSnapshotHash } from "../src/services/pedagogical-fields.service.js";

test("classification content hashes ignore JSONB key order but detect real edits and reordered alternatives", () => {
  const original = [{ id: "q1", prompt: "Pergunta", alternatives: [{ label: "A", text: "Uma" }, { label: "B", text: "Outra" }], grade: undefined }];
  const reordered = [{ alternatives: [{ text: "Uma", label: "A" }, { text: "Outra", label: "B" }], prompt: "Pergunta", id: "q1" }];
  assert.equal(classificationSnapshotHash(original), classificationSnapshotHash(reordered));
  assert.notEqual(classificationSnapshotHash(original), classificationSnapshotHash([{ ...reordered[0], prompt: "Edição real" }]));
  assert.notEqual(classificationSnapshotHash(original), classificationSnapshotHash([{ ...reordered[0], alternatives: [...reordered[0]!.alternatives].reverse() }]));
});

test("school grade extraction uses explicit ordinals and preserves uncertainty", () => {
  assert.equal(explicitGrade("Atividade de Matemática do 5º ano: frações"), "5º ano");
  assert.equal(explicitGrade("Exercício da 3ª série"), "3ª série");
  assert.equal(explicitGrade("Duas turmas: 4º ano e 5º ano"), "");
  assert.equal(explicitGrade("Uma população cresceu durante 5 anos"), "");
  assert.equal(explicitGrade("Qual é o resultado de 2 + 2?"), "");
});
test("descriptors must describe an action and content rather than a generic label or the answer", () => {
  assert.equal(isUsefulDescriptor("Identificar curvas de nível em mapas"), true);
  assert.equal(isUsefulDescriptor("Calcular porcentagens"), true);
  assert.equal(isUsefulDescriptor("Leitura de mapas topográficos"), true);
  assert.equal(isUsefulDescriptor("Identificação de organela e sua função energética"), true);
  for (const text of ["Conceito fundamental", "Lei de Ohm", "Evento histórico de 1822", "", "Identificar", `Identificar ${"conteúdo ".repeat(40)}`]) assert.equal(isUsefulDescriptor(text), false);
  assert.equal(isUsefulDescriptor("Calcular porcentagens", [{ text: "Calcular porcentagens" }]), false);
});
