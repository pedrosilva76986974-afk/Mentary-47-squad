import type { QuestionIllustration } from "../utils/question-illustrations.js";

export type AssessmentCounts = {
  correct: number; incorrect: number; omitted: number; total: number;
  percentage: number; averageDurationMs: number | null;
};
export type AssessmentGroup = AssessmentCounts & {
  id: string; prompt?: string; distribution?: Record<string, number>;
};
type AssessmentApplication = {
  id: string; title: string; externalId: string; schoolId: string;
  classId: string; appliedAt: string; summary: AssessmentCounts;
};
export type AssessmentDetail = Omit<AssessmentApplication, "summary"> & {
  revision?: number;
  questions?: Array<{ id: string; prompt: string; bnccSkills?: string[]; descriptor?: string }>;
  results: {
    summary: AssessmentCounts; students: AssessmentGroup[]; questions: AssessmentGroup[];
    skills: AssessmentGroup[]; descriptors: AssessmentGroup[];
  };
};
export type AssessmentPage = { applications: AssessmentApplication[]; total: number; page: number; pageSize: number };

export type AssessmentInput = {
  externalId: string; schoolId: string; classId: string; title: string; appliedAt: string;
  questions: Array<{ id: string; prompt: string; alternatives: Array<{ label: string; text: string }>; answerKey: string; bnccSkills?: string[]; descriptor?: string; illustrations?: QuestionIllustration[] }>;
  students: Array<{ id: string; answers: Record<string, { answer: string | null; durationMs?: number }> }>;
};
export type DashboardConfig = { criticalThreshold: number; attentionThreshold: number; minimumResponses: number; omissionThreshold: number; rareAlternativeThreshold: number };
export type AssessmentTimeline = { questionSet: string; limit: number; truncated: boolean; applications: Array<{ id: string; title: string; appliedAt: string; summary: AssessmentCounts; questionSet: string }> };
