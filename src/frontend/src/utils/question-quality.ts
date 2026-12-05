export type QuestionResult = {
  id: string;
  prompt?: string;
  correct: number;
  omitted: number;
  total: number;
  percentage: number;
  answerKey?: string;
  distribution?: Record<string, number>;
  discrimination?: number | null;
};

export type QualityFlag = { kind: "easy" | "hard" | "distractor" | "discrimination" | "inverted" | "omitted"; message: string };

/** Abaixo disso a amostra é pequena demais para julgar a questão. */
export const MIN_RESPONSES = 5;

/** Comportamentos que pedem revisão da questão: acerto extremo, distrator forte, baixa discriminação. */
export function questionQuality(question: QuestionResult): QualityFlag[] {
  if (question.total < MIN_RESPONSES) return [];
  const flags: QualityFlag[] = [];
  if (question.percentage >= 90) flags.push({ kind: "easy", message: "Muito fácil: quase todos acertaram." });
  if (question.percentage < 20) flags.push({ kind: "hard", message: "Muito difícil: poucos acertaram. Confira o gabarito e o enunciado." });
  const key = question.answerKey;
  if (key && question.distribution) {
    const keyCount = question.distribution[key] ?? 0;
    const [label, count] = Object.entries(question.distribution)
      .filter(([option]) => option !== key)
      .sort((a, b) => b[1] - a[1])[0] ?? [];
    if (label && count! > keyCount) {
      flags.push({ kind: "distractor", message: `A alternativa ${label} foi mais marcada que o gabarito (${key}).` });
    }
  }
  const index = question.discrimination;
  if (index !== null && index !== undefined) {
    if (index < 0) flags.push({ kind: "inverted", message: "Quem foi melhor na prova errou mais esta questão. Confira o gabarito." });
    else if (index < 0.2) flags.push({ kind: "discrimination", message: "Não diferencia quem domina o conteúdo de quem não domina." });
  }
  if (question.omitted / question.total >= 0.3) flags.push({ kind: "omitted", message: "Muitas respostas em branco." });
  return flags;
}
