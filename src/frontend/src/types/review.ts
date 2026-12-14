export type Question = {
  revision?: string;
  id: string;
  number: number | null;
  text: string;
  prompt?: string;
  answerKey?: string | null;
  responseType?: "multiple_choice";
  alternatives?: Array<{ label: string; text: string }>;
  pedagogy?: {
    discipline?: string;
    area?: string;
    questionType?: string;
    grade?: string;
    topic?: string;
    bnccSkills?: string[];
    descriptor?: string;
    difficulty?: "easy" | "medium" | "hard" | "unknown";
    saebLevel?: string;
  };
  missingComponents?: Array<"prompt" | "alternatives" | "answer">;
  pageStart: number | null;
  pageEnd: number | null;
  status: "pending_review" | "approved" | "rejected";
  reviewedBy?: string | null;
  visualReferences?: Array<{
    page: number;
    kind: "image" | "graphic";
    region?: { x: number; y: number; width: number; height: number };
    association?: "automatic" | "manual" | "unconfirmed";
    extractionWarning?: string;
  }>;
};

export type ReviewUpdate = {
  expectedRevision?: string;
  pageStart: number | null;
  pageEnd: number | null;
  visualReferences?: Question["visualReferences"];
  prompt: string;
  alternatives: Array<{ label: string; text: string }>;
  answerKey: string | null;
  pedagogy: NonNullable<Question["pedagogy"]>;
  reviewedBy: string;
  status?: Question["status"];
};

type StructureChange = {
  beforeRevision?: string;
  question: Question;
};

export type StructureOutcome = {
  questionId?: string;
  page?: number;
  status: "applied" | "uncertain" | "timed_out" | "reviewed" | "unavailable";
  message: string;
};

export type StructureProgress = {
  status: "queued" | "running" | "completed" | "cancelled" | "failed";
  total: number;
  processed: number;
  applied: number;
  changes: StructureChange[];
  outcomes?: StructureOutcome[];
  currentQuestionId?: string;
  reason?: string;
};

export type UploadResult = {
  publishedQuestionIds?: string[];
  status: "pending_review" | "no_questions";
  message: string;
  origin: { fileName: string; id?: string; mimeType?: string };
  pages: number;
  method: "pdf-text" | "ocr" | "hybrid";
  text: string;
  questionCount: number;
  questions: Question[];
  reviewUrl: string;
  structureProgress?: StructureProgress | null;

  identification?: {
    method: "ollama" | "ollama+rules" | "rules";
    model?: string;
    reason?: string;
    durationMs: number;
    localParserMs: number;
    extractionDurationMs?: number;
    ollama?: {
      durationMs: number;
      loadDurationMs?: number;
      promptTokens?: number;
      outputTokens?: number;
    };
  };
};

export type Feedback = {
  message: string;
  kind: "success" | "warning" | "error";
};
export type PedagogicalJob = {
  version?: number;
  examGrade?: string;
  sourceHash?: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  stale?: boolean;
  /** Questões alteradas depois de classificadas; as demais sugestões continuam valendo. */
  staleQuestionIds?: string[];
  error?: string;
  suggestions: Array<{
    questionId: string;
    area: string;
    discipline: string;
    questionType: string;
    grade: string;
    bnccSkills?: string[];
    topic: string;
    descriptor: string;
    difficulty: "easy" | "medium" | "hard" | "unknown";
    saebLevel?: string;
    processingMs?: number;
    targetMs?: number;
    targetMet?: boolean;
    warnings?: string[];
  }>;
};
