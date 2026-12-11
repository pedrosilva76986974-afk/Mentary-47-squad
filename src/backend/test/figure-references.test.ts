import assert from "node:assert/strict";
import { test } from "node:test";
import { citedFigure, missingFigure } from "../../frontend/src/utils/figure-references.js";

test("prompts that depend on a visual element are recognised", () => {
  assert.equal(citedFigure("No registro 37 da copa de jogos de mesa, consulte o gráfico. Qual é a soma?"), "gráfico");
  assert.equal(citedFigure("Consulte a tabela. Ao ordenar os valores, qual fica no meio?"), "tabela");
  assert.equal(citedFigure("Observe a figura abaixo e responda."), "figura");
  assert.equal(citedFigure("De acordo com o mapa, qual região é mais populosa?"), "mapa");
  assert.equal(citedFigure("A tirinha a seguir mostra Mafalda."), "tirinha");
  assert.equal(citedFigure("Com base no infográfico, assinale a alternativa correta."), "infográfico");
});

test("prompts that only mention the words are not flagged", () => {
  assert.equal(citedFigure("Construa uma tabela com os dados da turma."), null);
  assert.equal(citedFigure("Qual tipo de gráfico é mais indicado para mostrar partes de um todo?"), null);
  assert.equal(citedFigure("Calcule 3 + 4."), null);
});

test("a question with its figure attached needs no warning", () => {
  assert.equal(missingFigure("Consulte o gráfico.", 1), null);
  assert.equal(missingFigure("Consulte o gráfico.", 0), "gráfico");
});
