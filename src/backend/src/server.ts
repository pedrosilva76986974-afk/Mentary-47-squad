import type { Server } from "node:http";
import { startupErrorMessage, startupPort } from "./services/startup-error.service.js";
import { publishExistingApprovedQuestions } from "./services/question-bank.service.js";
import { app } from "./app.js";
import { cleanupExpiredDocuments } from "./services/document-retention.service.js";
import { initializeDatabase, closeDatabase } from "./services/database.service.js";
import { migrateLegacyReviewFiles } from "./services/review-results.service.js";
import { runDurableClassificationWorker } from "./services/durable-classification.service.js";
import { recalculateStoredAssessments } from "./services/assessment.service.js";

async function startServer(): Promise<void> {
  const port = startupPort(process.env.PORT);
  const runRetentionCleanup = async (): Promise<void> => {
    try {
      const removedCount = await cleanupExpiredDocuments();
      if (removedCount > 0) console.log(`${removedCount} registro(s) expirado(s) removido(s).`);
    } catch (error) {
      console.error("Falha na limpeza de documentos expirados.", error);
    }
  };

  await initializeDatabase();
  const migratedReviews = await migrateLegacyReviewFiles();
  if (migratedReviews > 0)
    console.log(`${migratedReviews} revisão(ões) antiga(s) migrada(s) para o PostgreSQL.`);
  await publishExistingApprovedQuestions();
  const recalculated = await recalculateStoredAssessments();
  if (recalculated > 0) console.log(`${recalculated} resultado(s) de avaliação recalculado(s) com a regra atual.`);
  await new Promise<Server>((resolve, reject) => {
    // Só este computador acessa, a menos que MENTARY_HOST libere a rede (ex.: 0.0.0.0).
    const server = app.listen(port, process.env.MENTARY_HOST?.trim() || "127.0.0.1");
    server.once("error", reject);
    server.once("listening", () => resolve(server));
  });
  console.log(`Mentary backend disponível em http://localhost:${port}`);
  const runWorker = () => {
    void runDurableClassificationWorker().catch((error) =>
      console.error("Falha no processamento da fila pedagógica.", error),
    );
  };
  runWorker();
  const workerTimer = setInterval(runWorker, 2000);
  workerTimer.unref();
  await runRetentionCleanup();
  const cleanupTimer = setInterval(() => void runRetentionCleanup(), 24 * 60 * 60 * 1000);
  cleanupTimer.unref();
}

void startServer().catch(async (error) => {
  console.error(startupErrorMessage(error));
  await closeDatabase();
  process.exitCode = 1;
});
