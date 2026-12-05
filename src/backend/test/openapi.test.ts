import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import request from "supertest";
import { app } from "../src/app.js";
import { openApiDocument } from "../src/docs/openapi.js";

const mounts: Record<string, string> = {
  "documents.routes.ts": "/documents", "question-bank.routes.ts": "/questions", "assessments.routes.ts": "/assessments",
  "bncc.routes.ts": "/bncc", "saeb.routes.ts": "/saeb", "recovery-plans.routes.ts": "/recovery-plans",
};

/** Converte "/:id" do Express em "/{id}" do OpenAPI. */
const toOpenApi = (path: string) => path.replace(/\{\/:(\w+)\}/g, "/:$1").replace(/:(\w+)/g, "{$1}").replace(/\/$/, "") || "/";

test("every Express route is documented in the OpenAPI file", () => {
  const documented = new Set(Object.entries(openApiDocument.paths).flatMap(([path, item]) => Object.keys(item).filter((key) => key !== "parameters").map((method) => `${method} ${path}`)));
  const dir = new URL("../src/routes/", import.meta.url);
  const missing: string[] = [];
  for (const file of readdirSync(dir)) {
    const base = mounts[file];
    if (!base) continue;
    for (const [, method, route] of readFileSync(new URL(file, dir), "utf8").matchAll(/\w+\.(get|post|put|patch|delete)\("([^"]+)"/g)) {
      const paths = route.includes("{/:") ? [route.replace(/\{\/:\w+\}/, ""), route.replace(/\{\/:(\w+)\}/, "/:$1")] : [route];
      for (const p of paths) {
        const key = `${method} ${toOpenApi(base + p)}`;
        if (!documented.has(key)) missing.push(key);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("serves the spec and the Swagger UI locally", async () => {
  const spec = await request(app).get("/openapi.json");
  assert.equal(spec.status, 200);
  assert.equal(spec.body.openapi, "3.1.0");
  const page = await request(app).get("/docs");
  assert.equal(page.status, 200);
  assert.match(page.text, /swagger-ui-bundle\.js/);
  assert.equal((await request(app).get("/docs/swagger-ui-bundle.js")).status, 200);
  assert.equal((await request(app).get("/docs/init.js")).status, 200);
});
