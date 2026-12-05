import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/**
 * Acesso por um usuário configurado no .env (MENTARY_ADMIN_USER / MENTARY_ADMIN_PASSWORD).
 * Sem senha configurada o login fica desligado, como nos testes automatizados.
 */
const COOKIE = "mentary_session";
const SESSION_HOURS = 12;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

let fallbackSecret: string | undefined;
function secret(): string {
  const configured = process.env.MENTARY_SESSION_SECRET?.trim();
  if (configured) return configured;
  // Sem segredo no .env as sessões valem só até a API reiniciar.
  fallbackSecret ??= randomBytes(32).toString("hex");
  return fallbackSecret;
}

export function authEnabled(): boolean {
  return Boolean(process.env.MENTARY_ADMIN_PASSWORD);
}

function adminUser(): string {
  return process.env.MENTARY_ADMIN_USER?.trim() || "admin";
}

/** Compara pelo hash para que o tempo da resposta não revele o tamanho nem o conteúdo da senha. */
function sameSecret(given: string, expected: string): boolean {
  const salt = "mentary-login";
  return timingSafeEqual(scryptSync(given, salt, 32), scryptSync(expected, salt, 32));
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function createToken(user: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: now + SESSION_HOURS * 3600 * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function readSession(token: string | undefined, now = Date.now()): { user: string } | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; exp?: unknown };
    if (typeof data.u !== "string" || typeof data.exp !== "number" || data.exp <= now || data.u !== adminUser()) return null;
    return { user: data.u };
  } catch {
    return null;
  }
}

function cookieValue(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

function setCookie(req: Request, res: Response, value: string, maxAgeSeconds: number) {
  const secure = req.secure ? "; Secure" : "";
  res.append("Set-Cookie", `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`);
}

const failures = new Map<string, { count: number; until: number }>();

export function resetLoginAttempts() {
  failures.clear();
}

export function login(req: Request, res: Response) {
  if (!authEnabled()) {
    res.json({ enabled: false, authenticated: true });
    return;
  }
  const key = req.ip ?? "local";
  const now = Date.now();
  const record = failures.get(key);
  if (record && record.count >= MAX_FAILURES && record.until > now) {
    res.status(429).json({ error: "Muitas tentativas. Aguarde 15 minutos e tente de novo." });
    return;
  }
  const user = typeof req.body?.user === "string" ? req.body.user.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const valid = sameSecret(user, adminUser()) && sameSecret(password, process.env.MENTARY_ADMIN_PASSWORD ?? "");
  if (!valid) {
    const count = record && record.until > now ? record.count + 1 : 1;
    failures.set(key, { count, until: now + LOCK_MS });
    res.status(401).json({ error: "Usuário ou senha incorretos." });
    return;
  }
  failures.delete(key);
  setCookie(req, res, createToken(adminUser(), now), SESSION_HOURS * 3600);
  res.json({ enabled: true, authenticated: true, user: adminUser() });
}

export function logout(req: Request, res: Response) {
  setCookie(req, res, "", 0);
  res.json({ authenticated: false });
}

export function session(req: Request, res: Response) {
  if (!authEnabled()) {
    res.json({ enabled: false, authenticated: true });
    return;
  }
  const current = readSession(cookieValue(req));
  res.json({ enabled: true, authenticated: Boolean(current), ...(current ? { user: current.user } : {}) });
}

/** Bloqueia as rotas de dados sem sessão válida. */
export function requireSession(req: Request, res: Response, next: NextFunction) {
  if (!authEnabled() || readSession(cookieValue(req))) {
    next();
    return;
  }
  res.status(401).json({ error: "Entre com seu usuário e senha para continuar.", code: "AUTH_REQUIRED" });
}

/** Cabeçalhos básicos contra uso da página em iframes e interpretação errada de arquivos. */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
  });
  next();
}
