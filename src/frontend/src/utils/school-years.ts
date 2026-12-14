import type { PedagogicalJob } from "../types/review.js";

export const SCHOOL_YEARS = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((year) => `${year}º ano do Ensino Fundamental`),
  ...[1, 2, 3].map((year) => `${year}ª série do Ensino Médio`),
];

/** Antes de reclassificar, devolve ao valor salvo o que veio da IA; edições manuais ficam. */
export function releaseSuggestions<D extends { pedagogy: object }>(
  drafts: Record<string, D>,
  questions: Array<{ id: string; pedagogy?: object }>,
  job: PedagogicalJob | null,
): Record<string, D> {
  const next = { ...drafts };
  for (const suggestion of job?.suggestions ?? []) {
    const draft = next[suggestion.questionId];
    const question = questions.find((item) => item.id === suggestion.questionId);
    if (!draft || !question) continue;
    const pedagogy: Record<string, unknown> = { ...draft.pedagogy };
    const saved = (question.pedagogy ?? {}) as Record<string, unknown>;
    for (const [key, value] of Object.entries(suggestion)) {
      if (key in pedagogy && JSON.stringify(pedagogy[key]) === JSON.stringify(value)) pedagogy[key] = saved[key];
    }
    next[suggestion.questionId] = { ...draft, pedagogy };
  }
  return next;
}
