import { listExtractions } from "../services/extraction-history.service.js";
import { documentPageImages, renderPageImage } from "../services/document-images.service.js";
import { getReviewResult } from "../services/review-results.service.js";
import { excludeExtraction, restoreExtraction } from "../services/extraction-trash.service.js";
import { getStoredDocument } from "../services/document-origin.service.js";
import { renderSourcePreview } from "../services/source-preview.service.js";
import { getQuestionStructure } from "../services/question-structure-progress.service.js";
import { enforceExtractionLimits } from "../services/extraction-limit.service.js";
import { Router } from "express";
import multer from "multer";
import {
  getDocumentReview,
  getDocumentSource,
  updateDocumentReviewQuestion,
  uploadAndExtract,
} from "../controllers/documents.controller.js";
import { limitConcurrentUploads } from "../middlewares/upload-concurrency.middleware.js";
import { limitUploadRate } from "../middlewares/upload-rate.middleware.js";
import { DocumentValidationError } from "../services/document-validation.service.js";
import {
  startClassification,
  getClassification,
  classificationIsStale,
  staleQuestionIds,
  cancelClassification,
} from "../services/pedagogical-classification.service.js";

const router = Router();
router.get("/", async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json(await listExtractions(req.query));
  } catch (error) {
    next(error);
  }
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowedTypes = ["application/pdf", "image/png", "image/jpeg"];
    if (!allowedTypes.includes(file.mimetype)) {
      callback(new DocumentValidationError("Formato inválido. Envie PDF, PNG ou JPG."));
      return;
    }
    callback(null, true);
  },
});

router.delete("/:documentId", async (req, res, next) => {
  try {
    const result = await excludeExtraction(
      String(req.params.documentId),
      req.body?.expectedRevisions,
    );
    if (!result) {
      res.status(404).json({ error: "Extração não encontrada." });
      return;
    }
    await enforceExtractionLimits(result.id).catch((e) =>
      console.error("Falha ao aplicar o limite de extrações.", e),
    );
    res.json(result);
  } catch (error) {
    next(error);
  }
});
router.post("/:documentId/restore", async (req, res, next) => {
  try {
    const result = await restoreExtraction(String(req.params.documentId));
    if (!result) {
      res.status(404).json({ error: "Extração não encontrada ou já removida pela retenção." });
      return;
    }
    res.json(result);
  } catch (error) {
    next(error);
  }
});
router.post("/", limitConcurrentUploads, limitUploadRate, upload.single("document"), uploadAndExtract);
router.get("/:documentId/review", getDocumentReview);
router.get("/:documentId/structure", (req, res) => {
  res.set("Cache-Control", "no-store").json(getQuestionStructure(String(req.params.documentId)));
});
router.get("/:documentId/source", getDocumentSource);
router.get("/:documentId/images/:page{/:key}", async (req, res) => {
  const id = String(req.params.documentId);
  const page = Number(req.params.page);
  const key = req.params.key;
  const review = await getReviewResult(id);
  if (!review) return res.status(404).json({ error: "Revisão não encontrada." });
  if (!Number.isInteger(page) || page < 1 || page > review.pages)
    throw new DocumentValidationError("Página fora do documento.");
  const document = await getStoredDocument(id);
  if (!document) return res.status(404).json({ error: "Documento original indisponível." });
  const { content, origin } = document;
  const pdf = origin.mimeType === "application/pdf";
  res.set("Cache-Control", "private, no-store");
  if (key === undefined) {
    const { images, warnings } = await documentPageImages(content, origin.mimeType, page);
    return res.json({
      images: pdf ? [...images, { key: "page", kind: "rendered" }] : images,
      warnings,
    });
  }
  if ((pdf && key !== "page" && !/^(?:[0-9]|1[01])$/.test(key)) || (!pdf && key !== "original"))
    return res.status(404).json({ error: "Imagem não encontrada." });
  const binary =
    key === "page"
      ? await renderPageImage(content, origin.mimeType, page)
      : (
          await documentPageImages(
            content,
            origin.mimeType,
            page,
            key === "original" ? 0 : Number(key),
          )
        ).binary;
  if (!binary)
    return res
      .status(404)
      .json({ error: "Imagem separada indisponível. Confira a página renderizada." });
  const extension = pdf || origin.mimeType === "image/png" ? "png" : "jpg";
  if (req.query.download === "1") res.attachment(`pagina-${page}-${key}.${extension}`);
  return res.type(extension).send(binary);
});
router.get("/:documentId/preview", async (req, res) => {
  const document = await getStoredDocument(String(req.params.documentId));
  if (!document) {
    res.status(404).json({ error: "Documento original indisponível ou expirado." });
    return;
  }
  const value = (key: string, fallback: number) =>
    req.query[key] === undefined ? fallback : Number(req.query[key]);
  const image = await renderSourcePreview(
    document.content,
    document.origin.mimeType,
    value("page", 1),
    {
      x: value("x", 0),
      y: value("y", 0),
      width: value("width", 1),
      height: value("height", 1),
    },
  );
  res.type("png").send(image);
});
router.post("/:documentId/classification", async (req, res) => {
  const id = String(req.params.documentId);
  // A classificação roda junto com a organização: questões ainda em análise ficam para o fim.
  const grade: unknown = req.body?.grade;
  // force: pedido explícito de "Classificar novamente"; sem ele, reaproveita o resultado válido.
  const job = await startClassification(id, typeof grade === "string" ? grade : undefined, req.body?.force === true);
  if (!job) {
    res.status(404).json({ error: "Revisão não encontrada." });
    return;
  }
  res.status(202).json(job);
});
router.get("/:documentId/classification", async (req, res) => {
  const job = await getClassification(String(req.params.documentId));
  if (!job) {
    res.status(404).json({ error: "Análise não encontrada." });
    return;
  }
  const staleIds = await staleQuestionIds(String(req.params.documentId), job);
  res.json({
    ...job,
    stale: await classificationIsStale(String(req.params.documentId), job),
    staleQuestionIds: staleIds,
  });
});
router.post("/:documentId/classification/cancel", async (req, res) => {
  const job = await cancelClassification(String(req.params.documentId));
  if (!job) {
    res.status(404).json({ error: "Análise não encontrada." });
    return;
  }
  res.json(job);
});
router.patch("/:documentId/review/questions/:questionId", updateDocumentReviewQuestion);

export { router as documentsRouter };
