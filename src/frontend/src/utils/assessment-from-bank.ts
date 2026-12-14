import type { AssessmentInput } from "../types/assessment.js";
import { newAssessmentInput } from "./assessment-input.js";
import { questionIllustrations, type IllustrationSource } from "./question-illustrations.js";

type BankSeed = {
  id: string;
  prompt: string;
  alternatives: Array<{ label: string; text: string }>;
  answerKey: string;
  pedagogy?: { bnccSkills?: string[]; descriptor?: string };
  sources?: IllustrationSource[];
};
export function assessmentFromBank(questions: BankSeed[]): AssessmentInput {
  if (
    !questions.length ||
    questions.length > 100 ||
    new Set(questions.map((question) => question.id)).size !== questions.length
  )
    throw new Error("Selecione entre 1 e 100 questões diferentes.");
  for (const question of questions) {
    const skills = question.pedagogy?.bnccSkills;
    const descriptor = question.pedagogy?.descriptor;
    if (
      (skills != null &&
        (!Array.isArray(skills) ||
          skills.length > 20 ||
          skills.some(
            (skill) => typeof skill !== "string" || !skill.trim() || skill.length > 100,
          ) ||
          new Set(skills.map((skill) => skill.trim())).size !== skills.length)) ||
      (descriptor != null && (typeof descriptor !== "string" || descriptor.length > 250))
    )
      throw new Error(
        "Confira as habilidades BNCC e o descritor da questão antes de criar a avaliação.",
      );
    if (
      !question.id ||
      question.id.length > 200 ||
      !question.prompt.trim() ||
      question.prompt.length > 20000 ||
      question.alternatives.length < 2 ||
      question.alternatives.length > 20 ||
      question.alternatives.some(
        (option) =>
          !option.text.trim() ||
          option.text.length > 10000 ||
          !option.label.trim() ||
          option.label.length > 10,
      ) ||
      new Set(question.alternatives.map((option) => option.label.trim().toLocaleUpperCase("pt-BR")))
        .size !== question.alternatives.length ||
      !question.alternatives.some(
        (option) =>
          option.label.trim().toLocaleUpperCase("pt-BR") ===
          question.answerKey.trim().toLocaleUpperCase("pt-BR"),
      )
    )
      throw new Error(
        "Uma questão não está pronta para avaliação. Confira as alternativas e o gabarito no banco.",
      );
  }
  return {
    ...newAssessmentInput(),
    questions: questions.map((question) => {
      const illustrations = questionIllustrations(question.sources ?? []).slice(0, 20);
      return {
        id: question.id,
        prompt: question.prompt,
        alternatives: question.alternatives.map((option) => ({
          ...option,
          label: option.label.trim().toLocaleUpperCase("pt-BR"),
        })),
        answerKey: question.answerKey.trim().toLocaleUpperCase("pt-BR"),
        ...(question.pedagogy?.bnccSkills?.length
          ? { bnccSkills: [...question.pedagogy.bnccSkills] }
          : {}),
        ...(question.pedagogy?.descriptor?.trim()
          ? { descriptor: question.pedagogy.descriptor.trim() }
          : {}),
        ...(illustrations.length ? { illustrations } : {}),
      };
    }),
  };
}
