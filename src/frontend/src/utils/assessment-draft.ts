import type { AssessmentInput } from "../types/assessment.js";

/** Carries the bank selection to the assessments screen across route changes. */
let pending: AssessmentInput | null = null;
export function setAssessmentDraft(input: AssessmentInput) {
  pending = input;
}
export function takeAssessmentDraft() {
  const draft = pending;
  pending = null;
  return draft;
}
