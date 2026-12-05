import { applyPrintedAnswerKey, isPrintedAnswerKeyPage, startsPrintedAnswerKey } from "./answer-key.service.js";
import { abortable } from "./cancellation.js";
import { classifyWhenReady } from "./auto-classification.service.js";
import { withDocumentLock } from "./document-lock.service.js";
import type { VisualPageReference } from "./document-extraction.service.js";
import { isPageQuestionStart, suggestPageStructure, type PageStructureCandidate } from "./ollama-page-structure.service.js";
import { configuredStructureModel, suggestQuestionStructure } from "./ollama-question-structure.service.js";
import { assistQuestionStructure, maxStructureCandidateCharacters } from "./question-identification.service.js";
import { findStructureEvidence } from "./question-structure-assistance.service.js";
import { ReviewConflictError } from "./review-conflict.js";
import { getReviewResult, mergePageStructure, updateReviewQuestion, type ReviewQuestion } from "./review-results.service.js";

type Outcome = {
  questionId?: string;
  page?: number;
  status: "applied" | "uncertain" | "timed_out" | "reviewed" | "unavailable";
  message: string;
};

type StructureProgress = {
  status: "queued" | "running" | "completed" | "cancelled" | "failed";
  total: number;
  processed: number;
  applied: number;
  changes: Array<{ beforeRevision?: string; question: ReviewQuestion }>;
  outcomes: Outcome[];
  currentQuestionId?: string;
  reason?: string;
};

type QuestionTask = {
  kind: "question";
  questionId: string;
  revision: string;
  evidence: NonNullable<ReturnType<typeof findStructureEvidence>>;
};
type Task = QuestionTask | { kind: "page"; candidate: PageStructureCandidate };

type StructureJob = {
  documentId: string;
  tasks: Task[];
  pageTexts: string[];
  originalRevisions: Map<string, string | undefined>;
  visuals: VisualPageReference[];
  controller: AbortController;
  progress: StructureProgress;
  expiresAt?: number;
};

const maxActiveJobs = 8;
const maxCachedJobs = 32;
const cacheDurationMs = 30 * 60 * 1_000;
const jobs = new Map<string, StructureJob>();
const queue: StructureJob[] = [];
let draining = false;

function sweepExpired() {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (job.expiresAt !== undefined && job.expiresAt <= now) jobs.delete(id);
  }
}

function snapshot(job: StructureJob): StructureProgress {
  return { ...job.progress, changes: [...job.progress.changes], outcomes: [...job.progress.outcomes] };
}

function finish(job: StructureJob, status: "completed" | "cancelled" | "failed", reason?: string) {
  job.progress.status = status;
  job.progress.reason = reason;
  job.progress.currentQuestionId = undefined;
  job.tasks = [];
  job.pageTexts = [];
  job.originalRevisions.clear();
  job.visuals = [];
  job.expiresAt = Date.now() + cacheDurationMs;
  // A classificação espera a organização; cancelada, o documento foi descartado.
  if (status !== "cancelled") classifyWhenReady(job.documentId);
}

function outcomeForTask(task: Task, status: Outcome["status"], message: string): Outcome {
  return task.kind === "question"
    ? { questionId: task.questionId, page: task.evidence.question.pageStart ?? undefined, status, message }
    : { page: task.candidate.page, status, message };
}

async function attemptPage(job: StructureJob, task: Extract<Task, { kind: "page" }>) {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 2_900);
  const signal = AbortSignal.any([job.controller.signal, deadline.signal]);
  try {
    const proposals = await abortable(suggestPageStructure(task.candidate, signal), signal);
    signal.throwIfAborted();
    clearTimeout(timer);
    const structured = applyPrintedAnswerKey(proposals, job.pageTexts);
    const changes = await mergePageStructure(job.documentId, task.candidate.page, structured, job.originalRevisions, job.visuals, job.controller.signal);
    job.controller.signal.throwIfAborted();
    job.progress.changes.push(...changes);
    job.progress.applied += changes.length;
    job.progress.outcomes.push(...changes.map(({ question }): Outcome => ({
      questionId: question.id,
      page: task.candidate.page,
      status: "applied",
      message: question.answerKey ? "Enunciado e alternativas recuperados da página." : "Enunciado e alternativas recuperados. Confira o gabarito.",
    })));
    if (!changes.length) job.progress.outcomes.push(outcomeForTask(task, "uncertain", "A página ainda precisa de conferência. O Ollama não encontrou limites verificáveis para aplicar um ajuste."));
  } catch (error) {
    job.controller.signal.throwIfAborted();
    if (!deadline.signal.aborted) throw error;
    job.progress.outcomes.push(outcomeForTask(task, "timed_out", "A organização da página atingiu o prazo. Confira o documento original."));
  } finally {
    clearTimeout(timer);
  }
}

async function attemptQuestion(job: StructureJob, task: QuestionTask) {
  const { questionId, revision, evidence } = task;
  const { documentId, controller: { signal }, progress } = job;
  progress.currentQuestionId = questionId;
    const review = await getReviewResult(documentId);
    signal.throwIfAborted();
    if (!review) return finish(job, "cancelled");

    const original = review.questions.find(question => question.id === questionId);
    if (original?.revision !== revision || original.status !== "pending_review") {
      progress.outcomes.push(outcomeForTask(task, "reviewed", "A edição do revisor foi preservada."));
      return;
    }

    const result = await assistQuestionStructure(evidence, suggestQuestionStructure, { signal });
    if (result.status === "unavailable") {
      throw new Error("Ollama indisponível");
    }
    if (result.question) {
      const [structured] = applyPrintedAnswerKey([result.question], job.pageTexts);
      if (structured?.prompt && structured.alternatives) {
        const updated = await withDocumentLock(documentId, async () => {
          signal.throwIfAborted();
          return updateReviewQuestion(documentId, questionId, {
            expectedRevision: revision,
            prompt: structured.prompt,
            alternatives: structured.alternatives,
            ...(structured.answerKey ? { answerKey: structured.answerKey } : {}),
          });
        });
        signal.throwIfAborted();
        if (!updated) return finish(job, "cancelled");
        const question = updated.questions.find(item => item.id === questionId);
        if (question) {
          progress.changes.push({ beforeRevision: revision, question });
          progress.applied += 1;
          progress.outcomes.push(outcomeForTask(task, "applied", question.answerKey
            ? "Enunciado e alternativas conferidos no texto."
            : "Enunciado e alternativas conferidos. Confira o gabarito."));
        }
        return;
      }
    }
    const timedOut = result.status === "timed_out";
    progress.outcomes.push(outcomeForTask(task, timedOut ? "timed_out" : "uncertain", timedOut
      ? "Ollama atingiu o prazo. Confira as alternativas no PDF."
      : "A sugestão não pôde ser confirmada no texto original. Confira as alternativas."));
}

async function attemptNext(job: StructureJob) {
  const task = job.tasks[job.progress.processed];
  if (!task) return finish(job, "completed");
  const { progress, controller: { signal } } = job;
  progress.status = "running";
  try {
    if (task.kind === "page") await attemptPage(job, task);
    else await attemptQuestion(job, task);
    progress.processed += 1;
  } catch (error) {
    if (signal.aborted) return finish(job, "cancelled");
    if (error instanceof ReviewConflictError) {
      progress.outcomes.push(outcomeForTask(task, "reviewed", "A edição do revisor foi preservada."));
      progress.processed += 1;
    } else {
      progress.outcomes.push(...job.tasks.slice(progress.processed).map(pending =>
        outcomeForTask(pending, "unavailable", "Assistência interrompida. Confira esta parte na revisão."),
      ));
      finish(job, "failed", "Não foi possível concluir a assistência. As questões extraídas continuam disponíveis.");
    }
  } finally {
    progress.currentQuestionId = undefined;
  }
}

async function drain() {
  try {
    for (let job = queue.shift(); job; job = queue.shift()) {
      if (jobs.get(job.documentId) !== job || job.controller.signal.aborted) continue;
      await attemptNext(job);
      if (jobs.get(job.documentId) !== job || job.progress.status !== "running") continue;
      if (job.progress.processed === job.progress.total) {
        finish(job, "completed");
      } else {
        queue.push(job);
      }
    }
  } finally {
    draining = false;
  }
}

function pageWindows(lines: string[]): string[][] {
  if (lines.join("\n").length <= maxStructureCandidateCharacters) return [lines];
  const explicit = lines.flatMap((line, i) => /^QUEST[ÃA]O(?:\s+\d|\s*$)/i.test(line) ? [i] : []);
  const starts = explicit.length ? explicit : lines.flatMap((_, i) => isPageQuestionStart(lines, i) ? [i] : []);
  return starts.map((start, i) => lines.slice(start, starts[i + 1]))
    .filter(window => window.join("\n").length <= maxStructureCandidateCharacters);
}

export function startQuestionStructure(
  documentId: string,
  questions: ReviewQuestion[],
  pageTexts: string[],
  visuals: VisualPageReference[] = [],
): StructureProgress | null {
  sweepExpired();
  const existing = jobs.get(documentId);
  if (existing) return snapshot(existing);
  const active = [...jobs.values()].filter(job => job.expiresAt === undefined).length;
  const directTasks: QuestionTask[] = questions.flatMap((question, index) => {
    if (!question.revision || question.status !== "pending_review") return [];
    const evidence = findStructureEvidence(question, index);
    if (!evidence || evidence.lines.join("\n").length > maxStructureCandidateCharacters) return [];
    return [{ kind: "question", questionId: question.id, revision: question.revision, evidence }];
  });
  const directIds = new Set(directTasks.map(task => task.questionId));
  const outcomes: Outcome[] = [];
  const tasks: Task[] = [...directTasks];
  const isEnem = pageTexts.some(text => /EXAME NACIONAL DO ENSINO M[ÉE]DIO/i.test(text));
  for (const [index, text] of pageTexts.entries()) {
    if (isPrintedAnswerKeyPage(text) || /^PROPOSTA DE REDA[ÇC][ÃA]O\s*$/im.test(text)) continue;
    const page = index + 1;
    const present = questions.filter(question => question.pageStart === page);
    const incomplete = present.filter(question => question.status === "pending_review"
      && !directIds.has(question.id)
      && (question.missingComponents?.includes("prompt") || question.missingComponents?.includes("alternatives")
        || (isEnem && question.alternatives?.length !== 5)));
    for (const question of present) {
      if (question.status !== "pending_review" || directIds.has(question.id) || incomplete.includes(question)) continue;
      if (!question.answerKey && question.missingComponents?.includes("answer")) {
        outcomes.push({ questionId: question.id, page, status: "uncertain", message: "Gabarito não localizado no documento." });
      }
    }
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!lines.length) continue;
    const visibleNumbers = lines.flatMap((line, i) => {
      const match = /^QUEST[ÃA]O\s+(\d{1,3})\b/i.exec(line)
        ?? (/^QUEST[ÃA]O$/i.test(line) ? /^(\d{1,3})\b/.exec(lines[i + 1] ?? "") : null);
      return match ? [Number(match[1])] : [];
    });
    const missing = visibleNumbers.some(number => !present.some(question => question.number === number));
    const hasObjectiveClues = !present.length && lines.some(line => /^A[).:\s]/.test(line))
      && lines.some(line => /^B[).:\s]/.test(line)) && lines.some((_, i) => isPageQuestionStart(lines, i));
    if (!incomplete.length && !missing && !hasObjectiveClues) continue;

    const keyStart = lines.findIndex(startsPrintedAnswerKey);
    const body = keyStart >= 0 ? lines.slice(0, keyStart) : lines;
    const windows = pageWindows(body).filter(window => window.some((_, i) => isPageQuestionStart(window, i)));
    for (const window of windows) tasks.push({ kind: "page", candidate: { page, lines: window } });
    if (!windows.length) outcomes.push({ page, status: "uncertain", message: "O texto da página não ofereceu limites suficientes. Confira as questões no documento original." });
    for (const question of incomplete) {
      outcomes.push({ questionId: question.id, page, status: "uncertain", message: "Enunciado ou alternativas precisam ser conferidos no documento original." });
    }
  }
  if (!tasks.length && !outcomes.length) return null;
  tasks.sort((a, b) => (outcomeForTask(a, "reviewed", "").page ?? Infinity) - (outcomeForTask(b, "reviewed", "").page ?? Infinity));

  if (jobs.size >= maxCachedJobs) {
    const oldest = [...jobs.values()].find(job => job.expiresAt !== undefined);
    if (oldest) jobs.delete(oldest.documentId);
  }

  const job: StructureJob = {
    documentId, tasks, pageTexts, visuals, controller: new AbortController(),
    originalRevisions: new Map(questions.map(question => [question.id, question.revision])),
    progress: { status: "queued", total: tasks.length, processed: 0, applied: 0, changes: [], outcomes },
  };
  jobs.set(documentId, job);
  if (!tasks.length) {
    finish(job, "completed");
    return snapshot(job);
  }
  if (!configuredStructureModel() || active >= maxActiveJobs) {
    const reason = active >= maxActiveJobs
      ? "A fila de revisão automática está ocupada."
      : "Ollama não está configurado para organizar questões.";
    job.progress.outcomes.push(...tasks.map(task => outcomeForTask(task, "unavailable", reason)));
    finish(job, "failed", reason);
    return snapshot(job);
  }
  queue.push(job);
  if (!draining) {
    draining = true;
    setImmediate(() => void drain());
  }
  return snapshot(job);
}

/** Questões e páginas que a organização ainda pode alterar; null quando ela não está em andamento. */
export function pendingStructureTargets(documentId: string): { questionIds: Set<string>; pages: Set<number> } | null {
  const job = jobs.get(documentId);
  if (!job || !["queued", "running"].includes(job.progress.status)) return null;
  const pending = job.tasks.slice(job.progress.processed);
  return {
    questionIds: new Set(pending.flatMap(task => task.kind === "question" ? [task.questionId] : [])),
    pages: new Set(pending.flatMap(task => task.kind === "page" ? [task.candidate.page] : [])),
  };
}

export function getQuestionStructure(documentId: string): StructureProgress | null {
  sweepExpired();
  const job = jobs.get(documentId);
  return job ? snapshot(job) : null;
}

export function cancelQuestionStructure(documentId: string) {
  const job = jobs.get(documentId);
  if (!job) return;
  jobs.delete(documentId);
  const queuedIndex = queue.indexOf(job);
  if (queuedIndex !== -1) queue.splice(queuedIndex, 1);
  job.controller.abort();
  finish(job, "cancelled");
}
