import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import request from "supertest";
import { app } from "../src/app.js";
import { hostName } from "../src/middlewares/local-access.middleware.js";

const evil = "https://site-malicioso.example";
const fakeId = "00000000-0000-0000-0000-000000000000";

afterEach(() => {
  delete process.env.MENTARY_ALLOWED_HOSTS;
});

test("hostName strips ports and IPv6 brackets", () => {
  assert.equal(hostName("localhost:3000"), "localhost");
  assert.equal(hostName("127.0.0.1"), "127.0.0.1");
  assert.equal(hostName("[::1]:3000"), "::1");
  assert.equal(hostName("Site.Example:80"), "site.example");
  assert.equal(hostName(undefined), undefined);
});

test("DNS rebinding: an unknown Host cannot read anything", async () => {
  const response = await request(app).get("/openapi.json").set("Host", "site-malicioso.example");
  assert.equal(response.status, 421);
  assert.equal(response.body.openapi, undefined);
  for (const host of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000"]) {
    assert.equal((await request(app).get("/health").set("Host", host)).status, 200, host);
  }
});

test("MENTARY_ALLOWED_HOSTS opens extra names, e.g. the school network IP", async () => {
  assert.equal((await request(app).get("/health").set("Host", "192.168.0.10:3000")).status, 421);
  process.env.MENTARY_ALLOWED_HOSTS = "192.168.0.10, mentary.escola";
  assert.equal((await request(app).get("/health").set("Host", "192.168.0.10:3000")).status, 200);
  assert.equal((await request(app).get("/health").set("Host", "mentary.escola")).status, 200);
});

test("CSRF: changes sent by another site are refused before reaching the routes", async () => {
  const cancel = await request(app).post(`/documents/${fakeId}/classification/cancel`).set("Origin", evil).set("Content-Type", "text/plain").send("x");
  assert.equal(cancel.status, 403);
  const upload = await request(app).post("/documents").set("Origin", evil).attach("document", Buffer.from("%PDF-1.4"), { filename: "x.pdf", contentType: "application/pdf" });
  assert.equal(upload.status, 403);
  const sandboxed = await request(app).post(`/documents/${fakeId}/restore`).set("Origin", "null");
  assert.equal(sandboxed.status, 403);
  const fetchMetadata = await request(app).post(`/documents/${fakeId}/restore`).set("Sec-Fetch-Site", "cross-site");
  assert.equal(fetchMetadata.status, 403);
});

test("the Mentary pages themselves and clients without Origin keep working", async () => {
  for (const origin of ["http://localhost:5173", "http://127.0.0.1:3000", undefined]) {
    const call = request(app).post(`/documents/${fakeId}/classification/cancel`);
    if (origin) call.set("Origin", origin);
    const response = await call;
    assert.notEqual(response.status, 403, String(origin));
    assert.notEqual(response.status, 421, String(origin));
  }
  // Leituras de outro site passam pelo filtro, mas o navegador não deixa o site ler a resposta (sem CORS).
  const read = await request(app).get("/openapi.json").set("Origin", evil);
  assert.equal(read.status, 200);
  assert.equal(read.headers["access-control-allow-origin"], undefined);
});
