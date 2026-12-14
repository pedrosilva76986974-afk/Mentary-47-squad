import { mkdir, writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { getReviewResult, type ReviewResult } from "./review-results.service.js";
import { withDocumentLock } from "./document-lock.service.js";
import { documentTransaction } from "./document-transaction.js";
import { isDatabaseConfigured } from "./database.service.js";
import { cancelClassification } from "./pedagogical-classification.service.js";
import { cancelQuestionStructure } from "./question-structure-progress.service.js";
import { DocumentValidationError } from "./document-validation.service.js";
import { ReviewConflictError } from "./review-conflict.js";

async function setDeleted(review: ReviewResult, deleted: boolean) {
  const deletedAt = deleted ? new Date().toISOString() : null;
  if (isDatabaseConfigured()) {
    await documentTransaction
      .getStore()!
      .client.query(
        "UPDATE extrator.review_documents SET deleted_at=$2,updated_at=now() WHERE document_id=$1",
        [review.documentId, deletedAt],
      );
  } else {
    const directory =
      process.env.MENTARY_REVIEW_DIRECTORY ?? resolve(process.cwd(), "uploads", "reviews");
    await mkdir(directory, { recursive: true });
    const path = resolve(directory, `${review.documentId}.json`);
    await writeFile(`${path}.tmp`, JSON.stringify({ ...review, deletedAt }));
    await rename(`${path}.tmp`, path);
  }
}

export async function excludeExtraction(id: string, expectedRevisions: unknown) {
  return withDocumentLock(id, async () => {
    const review = await getReviewResult(id, true);
    if (!review) return undefined;
    if (review.deletedAt) return { id, deleted: true };
    if (
      !Array.isArray(expectedRevisions) ||
      expectedRevisions.length !== review.questions.length ||
      expectedRevisions.some(
        (item) => !item || typeof item.id !== "string" || typeof item.revision !== "string",
      )
    )
      throw new DocumentValidationError("Recarregue a extração antes de excluí-la.");
    const revisions = new Map(expectedRevisions.map((item) => [item.id, item.revision]));
    if (
      revisions.size !== review.questions.length ||
      review.questions.some((question) => revisions.get(question.id) !== question.revision)
    )
      throw new ReviewConflictError();
    await cancelClassification(id);
    await setDeleted(review, true);
    cancelQuestionStructure(id);
    return { id, deleted: true };
  });
}

export async function restoreExtraction(id: string) {
  return withDocumentLock(id, async () => {
    const review = await getReviewResult(id, true);
    if (!review) return undefined;
    await setDeleted(review, false);
    return { id, restored: true };
  });
}
