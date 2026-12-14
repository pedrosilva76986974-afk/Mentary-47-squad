import type { Question, ReviewUpdate } from "../types/review.js";
import { createQuestionDraft } from "./review-draft.js";

export function reviewIssues(question: Question, draft = createQuestionDraft(question)): string[] {
  if ((draft.status ?? question.status) === "rejected") return [];
  const issues: string[] = [];
  if (!draft.prompt.trim()) issues.push("Enunciado");
  const labels = draft.alternatives.map((option) => option.label.trim().toUpperCase());
  if (
    labels.length < 2 ||
    new Set(labels).size !== labels.length ||
    draft.alternatives.some((option) => !option.text.trim() || !option.label.trim())
  )
    issues.push("Alternativas");
  if (!draft.answerKey || !labels.includes(draft.answerKey.toUpperCase())) issues.push("Gabarito");
  if (!draft.reviewedBy.trim()) issues.push("Responsável");
  if (
    draft.visualReferences?.some(
      (reference) => reference.association === "unconfirmed" || reference.extractionWarning,
    )
  )
    issues.push("Conferência visual");
  return issues;
}

export const reviewMergeGroups = [
  "Enunciado",
  "Alternativas e gabarito",
  "Classificação",
  "Responsável",
  "Páginas e imagens",
] as const;
export type ReviewMergeGroup = (typeof reviewMergeGroups)[number];
export function reconcileReview(
  remote: Question,
  local: ReviewUpdate,
  keep: readonly ReviewMergeGroup[],
): ReviewUpdate {
  const draft = createQuestionDraft(remote);
  if (keep.includes("Enunciado")) draft.prompt = local.prompt;
  if (keep.includes("Alternativas e gabarito")) {
    draft.alternatives = structuredClone(local.alternatives);
    draft.answerKey = local.answerKey;
  }
  if (keep.includes("Classificação")) draft.pedagogy = structuredClone(local.pedagogy);
  if (keep.includes("Responsável")) draft.reviewedBy = local.reviewedBy;
  if (keep.includes("Páginas e imagens")) {
    draft.pageStart = local.pageStart;
    draft.pageEnd = local.pageEnd;
    draft.visualReferences = structuredClone(local.visualReferences);
  }
  if (!draft.alternatives.some((option) => option.label === draft.answerKey))
    draft.answerKey = null;
  return { ...draft, expectedRevision: remote.revision, status: "pending_review" };
}
