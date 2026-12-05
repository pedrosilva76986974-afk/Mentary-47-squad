import { documentTransaction } from "./document-transaction.js";
import { getDatabasePool, initializeDatabase, isDatabaseConfigured } from "./database.service.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { removeDocumentOrigin, type DocumentOrigin } from "./document-origin.service.js";
import { removeReviewResult } from "./review-results.service.js";
import { withDocumentLock } from "./document-lock.service.js";
import { classificationIsActiveAcrossServers, removeClassification } from "./pedagogical-classification.service.js";

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const documentIdPattern = /^[\da-f-]{36}$/i;

function getRetentionDays(): number {
  const configuredDays = process.env.MENTARY_RETENTION_DAYS;
  const days = configuredDays === undefined ? 30 : Number(configuredDays);
  if (!Number.isInteger(days) || days < 0) {
    throw new Error("MENTARY_RETENTION_DAYS deve ser um inteiro maior ou igual a zero.");
  }
  return days;
}

/** Publicada no banco ou usada em avaliação: não pode sair. */
async function isDocumentProtected(id: string): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;
  const protectedRows = await (documentTransaction.getStore()?.client ?? getDatabasePool()).query(
    `SELECT 1
     WHERE EXISTS (SELECT 1 FROM banco.question_sources WHERE active AND document_id=$1)
        OR EXISTS (SELECT 1 FROM avaliacoes.aplicacoes WHERE payload @> $2::jsonb)
        OR EXISTS (SELECT 1 FROM avaliacoes.revisoes WHERE payload @> $2::jsonb)`,
    [id, JSON.stringify({ questions: [{ illustrations: [{ documentId: id }] }] })],
  );
  return Boolean(protectedRows.rowCount);
}

/** Apaga de vez uma extração, salvo se estiver em análise ou protegida. */
async function removeStoredExtraction(id: string): Promise<boolean> {
  return withDocumentLock(id, async () => {
    if (await classificationIsActiveAcrossServers(id)) return false;
    if (await isDocumentProtected(id)) return false;
    await removeReviewResult(id);
    await removeClassification(id);
    await removeDocumentOrigin(id);
    return true;
  });
}

async function cleanupExpiredDocuments(now = Date.now()): Promise<number> {
  const retentionDays = getRetentionDays();
  if (retentionDays === 0) return 0;

  const registryPath =
    process.env.MENTARY_UPLOAD_REGISTRY ?? resolve(process.cwd(), "uploads", "manifest.json");
  let records: DocumentOrigin[];
  try {
    records = JSON.parse(await readFile(registryPath, "utf8")) as DocumentOrigin[];
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return 0;
    throw error;
  }
  if (!Array.isArray(records)) throw new Error("Registro de documentos inválido.");

  const cutoff = now - retentionDays * DAY_IN_MS;
  const expiredIds = records
    .filter(
      (record) =>
        record &&
        documentIdPattern.test(record.id) &&
        Number.isFinite(Date.parse(record.uploadedAt)) &&
        Date.parse(record.uploadedAt) < cutoff,
    )
    .map((record) => record.id);
  if (expiredIds.length === 0) return 0;
  if (isDatabaseConfigured()) {
    await initializeDatabase();
  }
  let removed = 0;
  for (const id of new Set(expiredIds)) {
    if (await removeStoredExtraction(id)) removed += 1;
  }
  return removed;
}

export { cleanupExpiredDocuments, isDocumentProtected, removeStoredExtraction };
