import { randomId } from "./random-id.js";
import type { AssessmentInput } from "../types/assessment.js";
export function newAssessmentInput(): AssessmentInput {
  const today = new Date();
  const appliedAt = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return {
    externalId: `manual-${randomId()}`,
    title: "",
    schoolId: "",
    classId: "",
    appliedAt,
    questions: [newQuestion()],
    students: [{ id: "estudante-1", answers: {} }],
  };
}
export function newQuestion(): AssessmentInput["questions"][number] {
  return {
    id: randomId(),
    prompt: "",
    answerKey: "",
    alternatives: [
      { label: "A", text: "" },
      { label: "B", text: "" },
    ],
  };
}
