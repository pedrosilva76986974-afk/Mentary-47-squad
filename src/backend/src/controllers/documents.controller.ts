import { getDatabasePool, isDatabaseConfigured } from "../services/database.service.js";
import type { Request, Response, NextFunction } from "express";
import { extractDocument } from "../services/document-extraction.service.js";
import {
  getStoredDocument,
  recordDocumentOrigin,
  removeDocumentOrigin,
} from "../services/document-origin.service.js";
import { validateDocument } from "../services/document-validation.service.js";
import { identifyQuestionsDetailed } from "../services/question-identification.service.js";
import {
  cancelQuestionStructure,
  getQuestionStructure,
  startQuestionStructure,
} from "../services/question-structure-progress.service.js";
import {
  getReviewResult,
  saveReviewResult,
  removeReviewResult,
  updateReviewQuestion,
  type ReviewResult,
} from "../services/review-results.service.js";
import { enforceExtractionLimits } from "../services/extraction-limit.service.js";
import { classifyWhenReady } from "../services/auto-classification.service.js";

function routeParameter(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

async function uploadAndExtract(req: Request, res: Response, next: NextFunction): Promise<void> {
  const file = req.file;
  if (!file) {
    res.status(400).json({
      error: "Envie um arquivo PDF, PNG, JPG ou JPEG no campo 'document'.",
    });
    return;
  }

  const cancellation = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) cancellation.abort();
  };
  res.on("close", onClose);
  let createdId: string | undefined;
  try {
    cancellation.signal.throwIfAborted();
    await validateDocument(file);
    cancellation.signal.throwIfAborted();
    const extractionStartedAt = Date.now();
    const result = await extractDocument(file.buffer, file.mimetype, undefined, cancellation.signal);
    const extractionDurationMs = Date.now() - extractionStartedAt;
    const identification = await identifyQuestionsDetailed(result.pageTexts, {
      signal: cancellation.signal,
    });
    cancellation.signal.throwIfAborted();
    const origin = await recordDocumentOrigin(file);
    createdId = origin.id;
    let review: ReviewResult;
    try {
      review = await saveReviewResult(origin, result, identification.questions, {
        ...identification.diagnostics,
        extractionDurationMs,
      });
    } catch (error) {
      try {
        await removeDocumentOrigin(origin.id);
      } catch (rollbackError) {
        console.error("Falha ao remover a origem após erro ao salvar a revisão.", rollbackError);
      }
      throw error;
    }
    cancellation.signal.throwIfAborted();
    await enforceExtractionLimits(origin.id).catch((e) =>
      console.error("Falha ao aplicar o limite de extrações.", e),
    );
    const structureProgress = startQuestionStructure(origin.id, review.questions, result.pageTexts, result.visualPages);
    // Começa já: o que a organização ainda vai analisar fica para o fim da fila.
    if (review.questions.length) classifyWhenReady(origin.id);
    res.status(200).json({
      status: review.status,
      message: review.message,
      origin,
      sourceUrl: `/documents/${origin.id}/source`,
      pages: result.pages,
      method: result.method,
      identification: review.identification,
      structureProgress,
      text: result.text,
      questionCount: review.questions.length,
      questions: review.questions,
      reviewUrl: `/documents/${origin.id}/review`,
    });
  } catch (error) {
    if (cancellation.signal.aborted) {
      if (createdId) {
        cancelQuestionStructure(createdId);
        await removeReviewResult(createdId).catch((e) =>
          console.error("Falha ao desfazer revisão cancelada.", e),
        );
        await removeDocumentOrigin(createdId).catch((e) =>
          console.error("Falha ao desfazer origem cancelada.", e),
        );
      }
      return;
    }
    next(error);
  } finally {
    res.off("close", onClose);
  }
}

async function withPublication(review: ReviewResult) {
  if (!isDatabaseConfigured()) return review;
  const rows = await getDatabasePool().query(
    "SELECT review_question_id FROM banco.question_sources WHERE document_id=$1 AND active",
    [review.documentId],
  );
  return {
    ...review,
    publishedQuestionIds: rows.rows.map((row) => String(row.review_question_id)),
  };
}

async function getDocumentReview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const documentId = routeParameter(req.params.documentId);
    const review = await getReviewResult(documentId);
    if (!review) {
      res.status(404).json({ error: "Resultado de revisão não encontrado." });
      return;
    }
    res.json({
      ...await withPublication(review),
      structureProgress: getQuestionStructure(documentId),
    });
  } catch (error) {
    next(error);
  }
}

async function updateDocumentReviewQuestion(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const documentId = routeParameter(req.params.documentId);
    const questionId = routeParameter(req.params.questionId);
    const review = await updateReviewQuestion(documentId, questionId, req.body);
    if (!review) {
      res.status(404).json({ error: "Questão ou registro de revisão não encontrado." });
      return;
    }
    res.json(await withPublication(review));
  } catch (error) {
    next(error);
  }
}

async function getDocumentSource(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const documentId = routeParameter(req.params.documentId);
    const document = await getStoredDocument(documentId);
    if (!document) {
      res.status(404).json({ error: "Documento original não encontrado ou expirado." });
      return;
    }
    res.type(document.origin.mimeType).set("Content-Disposition", "inline").send(document.content);
  } catch (error) {
    next(error);
  }
}

export { getDocumentReview, getDocumentSource, updateDocumentReviewQuestion, uploadAndExtract };
