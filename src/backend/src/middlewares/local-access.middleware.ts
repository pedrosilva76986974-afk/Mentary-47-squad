import type { NextFunction, Request, Response } from "express";

/**
 * A API não tem login: ela confia em escutar só neste computador. Isso não basta sozinho,
 * porque um site aberto no navegador da pessoa também roda "neste computador". Este
 * middleware fecha os dois caminhos que um site malicioso teria:
 *
 * 1. DNS rebinding: o site faz o próprio domínio apontar para 127.0.0.1 e lê as respostas.
 *    Bloqueado aceitando só nomes de host conhecidos no cabeçalho Host.
 * 2. Pedidos de outro site (CSRF): formulários e uploads que o navegador envia sem
 *    pedir permissão. Bloqueado recusando alterações cujo Origin não é um host conhecido.
 *
 * MENTARY_ALLOWED_HOSTS (separados por vírgula) libera outros nomes, por exemplo o IP do
 * computador na rede da escola.
 */
const DEFAULT_HOSTS = ["localhost", "127.0.0.1", "::1"];
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function allowedHosts(): Set<string> {
  const extra = (process.env.MENTARY_ALLOWED_HOSTS ?? "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean);
  return new Set([...DEFAULT_HOSTS, ...extra]);
}

/** Tira a porta e os colchetes do IPv6: "localhost:3000" → "localhost", "[::1]:3000" → "::1". */
export function hostName(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith("[")) return trimmed.slice(1, trimmed.indexOf("]") > 0 ? trimmed.indexOf("]") : undefined);
  return trimmed.replace(/:\d+$/, "");
}

function originHost(origin: string): string | undefined {
  if (origin === "null") return undefined;
  try {
    return hostName(new URL(origin).host);
  } catch {
    return undefined;
  }
}

export function localAccessOnly(req: Request, res: Response, next: NextFunction) {
  const hosts = allowedHosts();
  const host = hostName(req.headers.host);
  if (!host || !hosts.has(host)) {
    res.status(421).json({ error: "Endereço não reconhecido. Abra o Mentary por http://localhost." });
    return;
  }
  if (!SAFE_METHODS.has(req.method)) {
    const origin = req.headers.origin;
    const crossSite = req.headers["sec-fetch-site"] === "cross-site";
    // Sem Origin é um cliente fora do navegador (curl, o sistema principal enviando avaliações).
    if (crossSite || (origin !== undefined && !hosts.has(originHost(origin) ?? ""))) {
      res.status(403).json({ error: "Pedido recusado: ele veio de outro site." });
      return;
    }
  }
  next();
}
