import type { AssessmentCounts, AssessmentDetail, AssessmentGroup } from "../types/assessment.js";
import { percentage } from "./assessment-dashboard.js";

function counts([correct, incorrect, omitted]: number[]): AssessmentCounts {
  const total = correct! + incorrect! + omitted!;
  return { correct: correct!, incorrect: incorrect!, omitted: omitted!, total, percentage: percentage(correct!, total), averageDurationMs: 60000 };
}
function combine(rows: AssessmentGroup[]): AssessmentCounts {
  return counts(rows.reduce((sum, row) => [sum[0]! + row.correct, sum[1]! + row.incorrect, sum[2]! + row.omitted], [0, 0, 0]));
}

/** Entirely local fixture. Never sent to the import API or included with real results. */
export function demoAssessments(): AssessmentDetail[] {
  const metadata = [
    { id: "demo-q1", prompt: "Resolver uma adição com números naturais", bnccSkills: ["EF05MA07"], descriptor: "Operações com números naturais" },
    { id: "demo-q2", prompt: "Interpretar um problema de subtração", bnccSkills: ["EF05MA07"], descriptor: "Operações com números naturais" },
    { id: "demo-q3", prompt: "Resolver um problema de multiplicação", bnccSkills: ["EF05MA08"], descriptor: "Multiplicação e divisão" },
    { id: "demo-q4", prompt: "Relacionar divisão e distribuição em grupos", bnccSkills: ["EF05MA08"], descriptor: "Multiplicação e divisão" },
    { id: "demo-q5", prompt: "Identificar uma unidade de medida", bnccSkills: ["EF05MA19"], descriptor: "Grandezas e medidas" },
    { id: "demo-q6", prompt: "Interpretar medidas em uma situação cotidiana", bnccSkills: ["EF05MA19"], descriptor: "Grandezas e medidas" },
  ];
  return [false, true].map(second => {
    const questionCounts = second ? [[5, 1, 0], [4, 1, 1], [3, 2, 1], [5, 1, 0], [6, 0, 0], [5, 1, 0]] : [[5, 1, 0], [4, 1, 1], [2, 3, 1], [5, 1, 0], [6, 0, 0], [3, 2, 1]];
    const studentCounts = second ? [[6, 0, 0], [5, 1, 0], [5, 0, 1], [4, 2, 0], [4, 1, 1], [4, 2, 0]] : [[6, 0, 0], [5, 1, 0], [4, 1, 1], [4, 2, 0], [3, 2, 1], [3, 2, 1]];
    const questions = metadata.map((question, index) => ({ id: question.id, prompt: question.prompt, ...counts(questionCounts[index]!), distribution: { A: questionCounts[index]![1]!, B: questionCounts[index]![0]!, C: 0 } }));
    const skills = ["EF05MA07", "EF05MA08", "EF05MA19"].map((id, index) => ({ id, ...combine(questions.slice(index * 2, index * 2 + 2)) }));
    const descriptors = ["Operações com números naturais", "Multiplicação e divisão", "Grandezas e medidas"].map((id, index) => ({ ...skills[index]!, id }));
    return {
      id: second ? "demo-aplicacao-2" : "demo-aplicacao-1", externalId: second ? "demo-2" : "demo-1",
      title: second ? "Matemática · 2ª aplicação" : "Matemática · 1ª aplicação", schoolId: "Escola demonstração", classId: "5º ano A",
      appliedAt: second ? "2026-11-12" : "2026-10-15", questions: metadata,
      results: { summary: combine(questions), questions, students: studentCounts.map((row, index) => ({ id: `Estudante ${String(index + 1).padStart(2, "0")}`, ...counts(row) })), skills, descriptors },
    };
  });
}
