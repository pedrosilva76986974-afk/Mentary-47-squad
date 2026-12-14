import { createRequire } from "node:module";
import { dirname } from "node:path";
import express, { Router } from "express";
import { openApiDocument } from "./openapi.js";

const require = createRequire(import.meta.url);
const swaggerUiPath = dirname(require.resolve("swagger-ui-dist/package.json"));

const page = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Mentary API | Documentação</title>
  <link rel="stylesheet" href="/docs/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/docs/swagger-ui-bundle.js"></script>
  <script src="/docs/init.js"></script>
</body>
</html>`;

/** Documentação da API: /openapi.json (especificação) e /docs (Swagger UI, sem depender de CDN). */
export const docsRouter = Router();
docsRouter.get("/openapi.json", (_req, res) => res.json(openApiDocument));
docsRouter.get(["/docs", "/docs/"], (_req, res) => res.type("html").send(page));
docsRouter.get("/docs/init.js", (_req, res) =>
  res.type("js").send('window.ui = SwaggerUIBundle({ url: "/openapi.json", dom_id: "#swagger-ui", deepLinking: true, tryItOutEnabled: false });'),
);
docsRouter.use("/docs", express.static(swaggerUiPath, { index: false }));
