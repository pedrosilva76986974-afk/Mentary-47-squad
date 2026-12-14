import type { AssessmentDetail, DashboardConfig } from "../types/assessment.js";
export const defaultDashboardConfig: DashboardConfig = {
  criticalThreshold: 40,
  attentionThreshold: 60,
  minimumResponses: 5,
  omissionThreshold: 30,
  rareAlternativeThreshold: 5,
};
export type AssessmentAlert = {
  id: string;
  level: "priority" | "attention" | "sample";
  dimension: "questions" | "skills" | "descriptors";
  targetId: string;
  title: string;
  message: string;
};
export function validDashboardConfig(config: DashboardConfig): boolean {
  return (
    Object.entries(config).every(
      ([key, value]) =>
        Number.isInteger(value) &&
        value >= 0 &&
        value <= (key === "minimumResponses" ? 10000 : 100),
    ) &&
    config.minimumResponses > 0 &&
    config.criticalThreshold <= config.attentionThreshold
  );
}
export function assessmentAlerts(
  detail: AssessmentDetail,
  config: DashboardConfig,
): AssessmentAlert[] {
  if (!validDashboardConfig(config)) return [];
  const alerts: AssessmentAlert[] = [];
  for (const dimension of ["skills", "descriptors"] as const)
    for (const row of detail.results[dimension]) {
      if (row.total < config.minimumResponses) continue;
      const score = row.total ? (row.correct / row.total) * 100 : 0;
      if (score < config.attentionThreshold)
        alerts.push({
          id: `${dimension}:${row.id}`,
          level: score < config.criticalThreshold ? "priority" : "attention",
          dimension,
          targetId: row.id,
          title: row.id,
          message: `${row.correct} acertos em ${row.total} oportunidades (${score.toFixed(1).replace(".", ",")}%).`,
        });
    }
  for (const row of detail.results.questions) {
    if (row.total < config.minimumResponses) {
      alerts.push({
        id: `sample:${row.id}`,
        level: "sample",
        dimension: "questions",
        targetId: row.id,
        title: row.prompt ?? row.id,
        message: `Somente ${row.total} observações; mínimo configurado: ${config.minimumResponses}.`,
      });
      continue;
    }
    if ((row.omitted / row.total) * 100 >= config.omissionThreshold)
      alerts.push({
        id: `omission:${row.id}`,
        level: "attention",
        dimension: "questions",
        targetId: row.id,
        title: row.prompt ?? row.id,
        message: `${row.omitted} respostas em branco em ${row.total} oportunidades.`,
      });
    const answered = row.total - row.omitted;
    const rare = answered
      ? Object.entries(row.distribution ?? {})
          .filter(([, count]) => (count / answered) * 100 < config.rareAlternativeThreshold)
          .map(([label]) => label)
      : [];
    if (rare.length)
      alerts.push({
        id: `alternative:${row.id}`,
        level: "attention",
        dimension: "questions",
        targetId: row.id,
        title: row.prompt ?? row.id,
        message: `Alternativas pouco escolhidas: ${rare.join(", ")}. Base: ${answered} respostas marcadas. Confira a distribuição; o alerta não invalida a questão.`,
      });
  }
  return alerts.sort(
    (a, b) =>
      ({ priority: 0, attention: 1, sample: 2 })[a.level] -
      { priority: 0, attention: 1, sample: 2 }[b.level],
  );
}
