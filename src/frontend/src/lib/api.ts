import { readApiResponse } from "../utils/api-response.js";

/**
 * Base URL of the Mentary API. Empty means same origin (Vite proxy in development,
 * Express static hosting in production). Set VITE_API_URL to point to another host.
 */
export const API_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

const apiPrefixes = ["/documents", "/questions", "/assessments", "/recovery-plans", "/schools", "/saeb", "/bncc", "/auth", "/health"];

/** Disparado quando a API recusa uma chamada por falta de login. */
export const AUTH_EVENT = "mentary:auth-required";

/**
 * Prefixes relative API calls with VITE_API_URL so every existing fetch honors the setting,
 * and avisa a tela de login quando a sessão expira.
 */
export function installApiBaseUrl(): void {
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const isApi = typeof input === "string" && apiPrefixes.some((prefix) => input.startsWith(prefix));
    const response = await original(isApi && API_URL ? `${API_URL}${input}` : input, isApi && API_URL ? { credentials: "include", ...init } : init);
    if (isApi && response.status === 401 && !(input as string).startsWith("/auth/")) window.dispatchEvent(new Event(AUTH_EVENT));
    return response;
  };
}

export async function logout(): Promise<void> {
  await fetch("/auth/logout", { method: "POST" }).catch(() => undefined);
  window.dispatchEvent(new Event(AUTH_EVENT));
  window.location.reload();
}

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  return readApiResponse<T>(await fetch(path, { signal }));
}

export function errorText(error: unknown, fallback = "Não foi possível carregar os dados."): string {
  if (error instanceof TypeError) return "Falha de conexão com o servidor. Verifique se a API está ativa.";
  return error instanceof Error ? error.message : fallback;
}
