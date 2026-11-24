import type { AssessmentCounts, AssessmentDetail, AssessmentGroup } from "../types/assessment.js";

export function percentage(value: number, total: number): number {
  return total > 0 ? Math.round(value / total * 10000) / 100 : 0;
}
export const formatPercentage = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
export function needsAttention(row: AssessmentCounts, threshold: number): boolean {
  return row.total > 0 && row.percentage < threshold;
}
export function relatedQuestions(detail: AssessmentDetail, dimension: "skills" | "descriptors", id: string): AssessmentGroup[] {
  const ids = new Set(detail.questions?.filter(question => dimension === "skills" ? question.bnccSkills?.includes(id) : question.descriptor === id).map(question => question.id) ?? []);
  return detail.results.questions.filter(question => ids.has(question.id));
}

/** Escape spreadsheet formula prefixes as well as separators, quotes and newlines. */
function csvCell(value: string | number): string {
  const text = String(value);
  const safe = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}
export function assessmentReportCsv(detail: AssessmentDetail): string {
  const rows: Array<Array<string | number>> = [
    ["Aplicação", "Escola", "Turma", "Data", "Dimensão", "Identificação", "Acertos", "Erros", "Em branco", "Total", "Desempenho (%)", "Tempo médio (ms)"],
  ];
  for (const [dimension, groups] of [["Estudante", detail.results.students], ["Questão", detail.results.questions], ["Habilidade BNCC", detail.results.skills], ["Descritor", detail.results.descriptors]] as const) {
    for (const group of groups) rows.push([detail.title, detail.schoolId, detail.classId, detail.appliedAt, dimension, group.prompt ?? group.id, group.correct, group.incorrect, group.omitted, group.total, group.percentage.toLocaleString("pt-BR"), group.averageDurationMs ?? "Não informado"]);
  }
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
