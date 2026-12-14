import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { extractDocument } from "../src/services/document-extraction.service.js";
import { identifyQuestionsDetailed } from "../src/services/question-identification.service.js";
import {
  closeDatabase,
  initializeDatabase,
  isDatabaseConfigured,
} from "../src/services/database.service.js";
import { listExtractions } from "../src/services/extraction-history.service.js";
import {
  recordDocumentOrigin,
  removeDocumentOrigin,
} from "../src/services/document-origin.service.js";
import { saveReviewResult, updateReviewQuestion } from "../src/services/review-results.service.js";
import { withDocumentLock } from "../src/services/document-lock.service.js";
import {
  illustratedFileName,
  illustratedQuestions,
  makeIllustratedPdf,
} from "./illustrated-questions.js";

async function main() {
  const buffer = await makeIllustratedPdf();
  const extraction = await extractDocument(buffer, "application/pdf");
  const parsed = await identifyQuestionsDetailed(extraction.pageTexts);
  if (
    parsed.questions.length !== illustratedQuestions.length ||
    parsed.questions.some((question, i) => {
      const expected = illustratedQuestions[i]!;
      return (
        question.pageStart !== i + 1 ||
        question.answerKey !== expected.key ||
        question.alternatives?.length !== expected.choices.length ||
        question.alternatives.some((option, j) => option.text !== expected.choices[j])
      );
    })
  )
    throw new Error("A extração não confere com a lista ilustrada. Nenhuma questão foi publicada.");
  const path = resolve("../../docs", illustratedFileName);
  await writeFile(path, buffer);
  console.log(`PDF validado com ${parsed.questions.length} questões: ${path}`);
  if (!process.argv.includes("--publish")) return;
  if (!isDatabaseConfigured()) throw new Error("Configure DATABASE_URL para publicar no banco.");
  await initializeDatabase();
  for (const state of ["active", "deleted"]) {
    const history = await listExtractions({ state, q: illustratedFileName, pageSize: "50" });
    const existing = history.extractions.find((item) => item.fileName === illustratedFileName);
    if (existing) {
      console.log(
        `A lista já consta no histórico (${existing.id}, ${existing.approved} aprovadas). Confira a revisão existente.`,
      );
      return;
    }
  }
  const origin = await recordDocumentOrigin({
    buffer,
    size: buffer.length,
    mimetype: "application/pdf",
    originalname: illustratedFileName,
  });
  try {
    await withDocumentLock(origin.id, async () => {
      const review = await saveReviewResult(
        origin,
        extraction,
        parsed.questions,
        parsed.diagnostics,
      );
      for (const [i, question] of review.questions.entries()) {
        const definition = illustratedQuestions[i]!;
        const updated = await updateReviewQuestion(origin.id, question.id, {
          status: "approved",
          reviewedBy: "Mentary · acervo de demonstração",
          pedagogy: {
            area: "Matemática",
            discipline: "Matemática",
            topic: definition.table ? "Leitura de tabelas" : "Leitura de gráficos",
            descriptor: definition.descriptor,
          },
          visualReferences: [
            {
              page: i + 1,
              kind: "image",
              association: "manual",
              region: {
                x: 48 / 595,
                y: (842 - 651.46) / 842,
                width: 499 / 595,
                height: 269.46 / 842,
              },
            },
          ],
        });
        if (!updated) throw new Error("A revisão da questão não foi encontrada.");
      }
    });
  } catch (error) {
    await removeDocumentOrigin(origin.id);
    throw error;
  }
  console.log(`Publicadas ${parsed.questions.length} questões ilustradas. Revisão: ${origin.id}`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Falha ao gerar ou publicar a lista.");
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
