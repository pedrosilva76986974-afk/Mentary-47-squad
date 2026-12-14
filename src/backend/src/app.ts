import { questionBankRouter } from "./routes/question-bank.routes.js";
import express from "express";
import { saebRouter } from "./routes/saeb.routes.js";
import { ReviewConflictError } from "./services/review-conflict.js";
import { AssessmentConflictError } from "./services/assessment.service.js";
import { assessmentsRouter } from "./routes/assessments.routes.js";
import multer from "multer";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { documentsRouter } from "./routes/documents.routes.js";
import { bnccRouter } from "./routes/bncc.routes.js";
import { schoolsRouter } from "./routes/schools.routes.js";
import { recoveryPlansRouter } from "./routes/recovery-plans.routes.js";
import { AiServiceError } from "./services/recovery-plan.service.js";
import { docsRouter } from "./docs/docs.routes.js";
import { localAccessOnly } from "./middlewares/local-access.middleware.js";
import { DocumentValidationError } from "./services/document-validation.service.js";
import { DocumentProcessingError } from "./services/document-processing-error.js";

const app = express();
const frontendPath = resolve(dirname(fileURLToPath(import.meta.url)), "../public");

// Política de conteúdo: tudo do próprio Mentary (fontes inclusive, em /assets/fonts); nada de plugins ou iframes.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

app.disable("x-powered-by");
// Sem login, a API só atende este computador: recusa outros nomes de host e pedidos de outros sites.
app.use(localAccessOnly);
// Cabeçalhos básicos: o site não abre dentro de outro site e o navegador não adivinha tipos de arquivo.
app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": contentSecurityPolicy,
  });
  // Publicado atrás de HTTPS (Tailscale Serve ou Cloudflare Tunnel): o navegador passa a recusar HTTP.
  if (process.env.MENTARY_HTTPS === "true") res.set("Strict-Transport-Security", "max-age=31536000");
  next();
});
app.use("/assessments", express.json({ limit: "2mb" }), assessmentsRouter);
app.use(express.json({ limit: "100kb" }));
app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.use(docsRouter);
app.use("/documents", documentsRouter);
app.use("/questions", questionBankRouter);
app.use("/bncc", bnccRouter);
app.use("/saeb", saebRouter);
app.use("/schools", schoolsRouter);
app.use("/recovery-plans", recoveryPlansRouter);
app.use(express.static(frontendPath));
// SPA fallback: client-side routes (/banco, /revisao, ...) serve the frontend entry point.
app.get(/^\/(?!documents|questions|assessments|schools|saeb|recovery-plans|docs|health)[^.]*$/, (req, res, next) => {
  if (!req.accepts("html")) return next();
  res.sendFile("index.html", { root: frontendPath }, (error) => error && next());
});
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const bodyError = error as { type?: string } | null;
  if (error instanceof ReviewConflictError || error instanceof AssessmentConflictError) {
    res.status(409).json({ error: error.message, code: error instanceof ReviewConflictError ? "REVIEW_CONFLICT" : "ASSESSMENT_CONFLICT" });
    return;
  }
  if (bodyError?.type === "entity.parse.failed") {
    res.status(400).json({ error: "O corpo da requisição deve conter JSON válido." });
    return;
  }
  if (bodyError?.type === "entity.too.large") {
    res.status(413).json({ error: "O corpo JSON excede o limite permitido (100 KB; avaliações: 2 MB)." });
    return;
  }
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
    res.status(413).json({ error: "O arquivo excede o limite de 20 MB." });
    return;
  }

  if (error instanceof DocumentValidationError || error instanceof multer.MulterError) {
    res.status(400).json({ error: error.message });
    return;
  }

  if (error instanceof AiServiceError) {
    res.status(error.status).json({ error: error.message, code: "AI_SERVICE" });
    return;
  }

  if (error instanceof DocumentProcessingError) {
    res.status(422).json({ error: error.message });
    return;
  }

  res.status(500).json({ error: "Falha ao registrar ou processar o documento. Tente novamente." });
});

export { app };
