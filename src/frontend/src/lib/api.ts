import { readApiResponse } from "../utils/api-response.js";

/**
 * Base URL of the Mentary API. Empty means same origin (Vite proxy in development,
 * Express static hosting in production). Set VITE_API_URL to point to another host.
 */
export const API_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

const apiPrefixes = ["/documents", "/questions", "/assessments", "/recovery-plans", "/schools", "/saeb", "/bncc", "/health"];

/** Prefixes relative API calls with VITE_API_URL so every existing fetch honors the setting. */
export function installApiBaseUrl(): void {
  if (!API_URL) return;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && apiPrefixes.some((prefix) => input.startsWith(prefix))) {
      return original(`${API_URL}${input}`, init);
    }
    return original(input, init);
  };
}

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  return readApiResponse<T>(await fetch(path, { signal }));
}

export function errorText(error: unknown, fallback = "Não foi possível carregar os dados."): string {
  if (error instanceof TypeError) return "Falha de conexão com o servidor. Verifique se a API está ativa.";
  return error instanceof Error ? error.message : fallback;
}
