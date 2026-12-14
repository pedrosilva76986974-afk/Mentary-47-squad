import type { PedagogicalJob } from "../types/review.js";

export function classificationProgress(job: PedagogicalJob | null, total: number) {
  const count = job?.suggestions.length ?? 0;
  const partial = count > 0 ? ` ${count} de ${total} questões já classificadas foram mantidas.` : "";
  switch (job?.status) {
    case "cancelled":
      return { label: "Cancelada", message: `Classificação cancelada.${partial}` };
    case "failed":
      return { label: "Precisa de atenção", message: `Não foi possível concluir a classificação. Clique em Classificar novamente.${partial}` };
    case "completed":
      return { label: "Concluída", message: "Classificação concluída." };
    default:
      return { label: "Em andamento", message: `Classificando questões (${count} de ${total}). Você já pode revisar.` };
  }
}
export const CLASSIFICATION_VERSION = 10;

export function shouldRestartClassification(job: PedagogicalJob): boolean {
  if (job.status === "completed") return Boolean(job.stale) || job.version !== CLASSIFICATION_VERSION;
  return job.status === "failed" && job.version !== CLASSIFICATION_VERSION;
}
