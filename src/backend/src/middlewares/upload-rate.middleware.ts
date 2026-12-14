import type { RequestHandler } from "express";

/**
 * Limita quantos documentos o servidor aceita por janela de tempo, somando todos os usuários.
 * Sem login não dá para contar por pessoa; o objetivo é proteger a máquina (OCR e IA são pesados)
 * se o Mentary for publicado e alguém começar a mandar arquivos em sequência.
 */
function createUploadRateLimiter(maxUploads: number, windowMs: number, now: () => number = Date.now): RequestHandler {
  if (!Number.isInteger(maxUploads) || maxUploads < 1) {
    throw new RangeError("O limite de envios por janela deve ser um inteiro positivo.");
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError("A janela do limite de envios deve ser positiva.");
  }

  const accepted: number[] = [];

  return (_request, response, next) => {
    const current = now();
    while (accepted.length && accepted[0]! <= current - windowMs) accepted.shift();
    if (accepted.length >= maxUploads) {
      const retryAfter = Math.max(1, Math.ceil((accepted[0]! + windowMs - current) / 1000));
      response.set("Retry-After", String(retryAfter));
      response.status(429).json({
        error: `Limite de ${maxUploads} documentos por hora atingido. Tente de novo em ${Math.ceil(retryAfter / 60)} min.`,
      });
      return;
    }
    accepted.push(current);
    next();
  };
}

function configuredLimit(): number {
  const value = Number(process.env.MENTARY_UPLOADS_PER_HOUR ?? 60);
  return Number.isInteger(value) && value >= 1 ? value : 60;
}

const limitUploadRate = createUploadRateLimiter(configuredLimit(), 60 * 60 * 1000);

export { createUploadRateLimiter, limitUploadRate };
