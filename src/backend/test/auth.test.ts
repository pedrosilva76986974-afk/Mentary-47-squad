import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import request from "supertest";
import { app } from "../src/app.js";
import { readSession, resetLoginAttempts } from "../src/services/auth.service.js";

const saved = { ...process.env };

beforeEach(() => {
  process.env.MENTARY_ADMIN_USER = "coordenacao";
  process.env.MENTARY_ADMIN_PASSWORD = "senha-de-teste-123";
  process.env.MENTARY_SESSION_SECRET = "segredo-de-teste";
  resetLoginAttempts();
});

afterEach(() => {
  for (const key of ["MENTARY_ADMIN_USER", "MENTARY_ADMIN_PASSWORD", "MENTARY_SESSION_SECRET"]) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  resetLoginAttempts();
});

test("data routes require a session when a password is configured, health stays public", async () => {
  const blocked = await request(app).get("/schools");
  assert.equal(blocked.status, 401);
  assert.equal(blocked.body.code, "AUTH_REQUIRED");
  assert.equal((await request(app).get("/health")).status, 200);
  const session = await request(app).get("/auth/session");
  assert.deepEqual(session.body, { enabled: true, authenticated: false });
});

test("login sets an HttpOnly SameSite cookie that opens the data routes, logout clears it", async () => {
  const agent = request.agent(app);
  const wrong = await agent.post("/auth/login").send({ user: "coordenacao", password: "errada" });
  assert.equal(wrong.status, 401);

  const ok = await agent.post("/auth/login").send({ user: "coordenacao", password: "senha-de-teste-123" });
  assert.equal(ok.status, 200);
  const cookie = String(ok.headers["set-cookie"]);
  assert.match(cookie, /mentary_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);

  const session = await agent.get("/auth/session");
  assert.deepEqual(session.body, { enabled: true, authenticated: true, user: "coordenacao" });
  assert.notEqual((await agent.get("/recovery-plans")).status, 401);

  await agent.post("/auth/logout");
  assert.equal((await agent.get("/recovery-plans")).status, 401);
});

test("tampered or expired tokens are rejected", async () => {
  const agent = request.agent(app);
  const ok = await agent.post("/auth/login").send({ user: "coordenacao", password: "senha-de-teste-123" });
  const token = decodeURIComponent(/mentary_session=([^;]+)/.exec(String(ok.headers["set-cookie"]))?.[1] ?? "");
  assert.ok(readSession(token));
  const [payload, signature] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ u: "coordenacao", exp: Date.now() + 10 ** 10 })).toString("base64url");
  assert.equal(readSession(`${forged}.${signature}`), null);
  assert.equal(readSession(`${payload}.${signature}`, Date.now() + 13 * 3600 * 1000), null);
  process.env.MENTARY_SESSION_SECRET = "outro-segredo";
  assert.equal(readSession(token), null);
});

test("repeated wrong passwords are locked out", async () => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal((await request(app).post("/auth/login").send({ user: "coordenacao", password: "x" })).status, 401);
  }
  const locked = await request(app).post("/auth/login").send({ user: "coordenacao", password: "senha-de-teste-123" });
  assert.equal(locked.status, 429);
});

test("security headers are sent and Express is not advertised", async () => {
  const response = await request(app).get("/health");
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  assert.equal(response.headers["x-frame-options"], "DENY");
  assert.equal(response.headers["x-powered-by"], undefined);
});

test("without a configured password the API stays open (local tests and old setups)", async () => {
  delete process.env.MENTARY_ADMIN_PASSWORD;
  const session = await request(app).get("/auth/session");
  assert.deepEqual(session.body, { enabled: false, authenticated: true });
});
