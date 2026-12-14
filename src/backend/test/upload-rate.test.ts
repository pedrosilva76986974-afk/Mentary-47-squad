import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, Response } from "express";
import { createUploadRateLimiter } from "../src/middlewares/upload-rate.middleware.js";

function createResponse() {
  const state: { statusCode?: number; headers: Record<string, string> } = { headers: {} };
  const response = {
    set(name: string, value: string) { state.headers[name] = value; return this; },
    status(code: number) { state.statusCode = code; return this; },
    json() { return this; },
  } as unknown as Response;
  return { response, state };
}

test("aceita até o limite por janela e volta a aceitar quando a janela passa", () => {
  let clock = 0;
  const limit = createUploadRateLimiter(2, 1000, () => clock);
  let nextCalls = 0;
  const next = () => { nextCalls += 1; };

  limit({} as Request, createResponse().response, next);
  clock = 400;
  limit({} as Request, createResponse().response, next);
  assert.equal(nextCalls, 2);

  const blocked = createResponse();
  clock = 900;
  limit({} as Request, blocked.response, next);
  assert.equal(nextCalls, 2);
  assert.equal(blocked.state.statusCode, 429);
  assert.equal(blocked.state.headers["Retry-After"], "1");

  clock = 1000; // o primeiro envio saiu da janela
  limit({} as Request, createResponse().response, next);
  assert.equal(nextCalls, 3);
});

test("recusa configurações inválidas", () => {
  assert.throws(() => createUploadRateLimiter(0, 1000), RangeError);
  assert.throws(() => createUploadRateLimiter(1, 0), RangeError);
});
