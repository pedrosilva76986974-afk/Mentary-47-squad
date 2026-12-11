import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { withDocumentLock } from "./document-lock.service.js";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { classifyPedagogy, classificationTargetMs, type PedagogicalSuggestion } from "./ollama.service.js";
import { getReviewResult } from "./review-results.service.js";
import { DocumentValidationError } from "./document-validation.service.js";
import { isDatabaseConfigured } from "./database.service.js";
import { CLASSIFICATION_VERSION, classificationSnapshotHash, groundPedagogicalSuggestion, sameQuestionInput, singleSchoolYear } from "./pedagogical-fields.service.js";
import { getDurableClassification, startDurableClassification, cancelDurableClassification, durableClassificationIsActive, removeDurableClassification } from "./durable-classification.service.js";
export type ClassificationJob = {
  nextIndex?: number;
  attempts?: number;
  version?: number;
  source?: ReturnType<typeof questionSnapshot>;
  documentId: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  model: string;
  updatedAt: string;
  sourceHash: string;
  /** Série informada pelo usuário para a prova inteira. */
  examGrade?: string;
  /** false enquanto a organização das questões ainda pode mudar o texto. */
  structureSynced?: boolean;
  suggestions: Array<PedagogicalSuggestion & { questionId: string }>;
  error?: string;
  owner: string;
};
const owner = randomUUID();
const activeJobs = new Map<string, ClassificationJob>();
function runningJob(id: string): ClassificationJob | undefined {
  const job = activeJobs.get(id);
  return job && ["queued", "running"].includes(job.status) ? job : undefined;
}
const cancellationControllers = new Map<string, AbortController>();
let classificationQueue = Promise.resolve();
function classificationFilePath(id: string) {
  if (!/^[\da-f-]{36}$/i.test(id)) throw new DocumentValidationError("Documento inválido.");
  return resolve(
    process.env.MENTARY_CLASSIFICATION_DIRECTORY ?? resolve(process.cwd(), "uploads", "classifications"),
    `${id}.json`,
  );
}
export function hashSnapshot(questions: unknown) {
  return classificationSnapshotHash(questions);
}
function questionSnapshot(
  questions: Array<{
    id: string;
    prompt?: string;
    text: string;
    alternatives?: unknown;
    pedagogy?: { grade?: string; discipline?: string };
  }>,
) {
  return questions.map((q) => ({
    id: q.id,
    prompt: q.prompt ?? q.text,
    alternatives: q.alternatives,
    grade: q.pedagogy?.grade,
    discipline: q.pedagogy?.discipline,
  }));
}
const pendingWrites = new Map<string, Promise<void>>();
async function save(job: ClassificationJob): Promise<void> {
  const file = classificationFilePath(job.documentId);
  const content = JSON.stringify(job);
  const write = (pendingWrites.get(file) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      await mkdir(resolve(file, ".."), { recursive: true });
      const tmp = file + "." + randomUUID() + ".tmp";
      await writeFile(tmp, content);
      for (let attempt = 0; ; attempt++) {
        try {
          await rename(tmp, file);
          break;
        } catch (error) {
          if (
            attempt >= 3 ||
            !["EPERM", "EBUSY", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")
          )
            throw error;
          await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
        }
      }
    });
  pendingWrites.set(file, write);
  try {
    await write;
  } finally {
    if (pendingWrites.get(file) === write) pendingWrites.delete(file);
  }
}
export async function getClassification(id: string): Promise<ClassificationJob | undefined> {
  classificationFilePath(id);
  const job = await withDocumentLock(id, () => getClassificationUnlocked(id));
  return job && groundClassificationJob(job);
}

function groundClassificationJob(job: ClassificationJob): ClassificationJob {
  if (!job.source?.length) return job;
  const questions = new Map(job.source.map(question => [question.id, question]));
  const suggestions = job.suggestions.map(suggestion => {
    const question = questions.get(suggestion.questionId);
    return question ? groundPedagogicalSuggestion(suggestion, question.prompt, singleSchoolYear(question.grade) || job.examGrade) : suggestion;
  });
  return { ...job, suggestions };
}

async function getClassificationUnlocked(id: string): Promise<ClassificationJob | undefined> {
  if (isDatabaseConfigured()) return getDurableClassification(id);
  if (activeJobs.has(id)) return structuredClone(activeJobs.get(id)!);
  try {
    const job = JSON.parse(await readFile(classificationFilePath(id), "utf8")) as ClassificationJob;
    if (["queued", "running"].includes(job.status) && job.owner !== owner) {
      job.status = "failed";
      job.error = "Análise interrompida pelo reinício do servidor. Tente novamente.";
      await save(job);
    }
    return job;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}
export async function startClassification(id: string, examGrade?: string, force = false): Promise<ClassificationJob | undefined> {
  if (examGrade && !singleSchoolYear(examGrade)) throw new DocumentValidationError("Informe uma única série.");
  const grade = examGrade === undefined ? undefined : singleSchoolYear(examGrade);
  const job = await withDocumentLock(id, () => startClassificationUnlocked(id, grade, force));
  return job && groundClassificationJob(job);
}

async function startClassificationUnlocked(id: string, requestedGrade?: string, force = false): Promise<ClassificationJob | undefined> {
  classificationFilePath(id);
  if (isDatabaseConfigured()) return startDurableClassification(id, requestedGrade, force);
  const review = await getReviewResult(id);
  if (!review) return undefined;
  if (review.questions.length === 0)
    throw new DocumentValidationError("Nenhuma questão identificada para analisar.");
  const existing = await getClassificationUnlocked(id);
  const unchanged = existing && !(await classificationIsStale(id, existing));
  const sourceHash = unchanged ? existing.sourceHash : hashSnapshot(questionSnapshot(review.questions));
  const running = runningJob(id);
  if (running) return structuredClone(running);
  const examGrade = requestedGrade ?? existing?.examGrade ?? "";
  const sameGrade = !force && examGrade === (existing?.examGrade ?? "");
  if (
    sameGrade &&
    existing?.version === CLASSIFICATION_VERSION &&
    existing?.status === "completed" &&
    existing.sourceHash === sourceHash &&
    existing.model === process.env.OLLAMA_MODEL
  )
    return existing;
  if (!process.env.OLLAMA_MODEL)
    throw new DocumentValidationError("Configure OLLAMA_MODEL para analisar as questões.");
  if (activeJobs.size >= 20)
    throw new DocumentValidationError("Fila de análise cheia. Tente novamente mais tarde.");
  // Check again after asynchronous reads to deduplicate simultaneous starts.
  const concurrent = runningJob(id);
  if (concurrent) return structuredClone(concurrent);
  const job: ClassificationJob = {
    version: CLASSIFICATION_VERSION,
    source: unchanged
      ? (existing.source ?? questionSnapshot(review.questions))
      : questionSnapshot(review.questions),
    documentId: id,
    status: "queued",
    model: process.env.OLLAMA_MODEL,
    updatedAt: new Date().toISOString(),
    sourceHash,
    examGrade,
    suggestions:
      sameGrade && existing?.version === CLASSIFICATION_VERSION &&
      existing.sourceHash === sourceHash &&
      existing.model === process.env.OLLAMA_MODEL
        ? existing.suggestions
        : [],
    owner,
  };
  const cancellation = new AbortController();
  cancellationControllers.set(id, cancellation);
  activeJobs.set(id, job);
  try {
    await save(job);
  } catch (e) {
    activeJobs.delete(id);
    cancellationControllers.delete(id);
    throw e;
  }
  const run = async () => {
    if (cancellation.signal.aborted) return;
    try {
      job.status = "running";
      await save(job);
      for (let offset = job.suggestions.length; offset < review.questions.length; offset += 1) {
        const questions = review.questions.slice(offset, offset + 1);
        cancellation.signal.throwIfAborted();
        // Save each question immediately so a slow item cannot discard prior results.
        const graded = questions.map(q => ({ ...q, pedagogy: { ...q.pedagogy, grade: singleSchoolYear(q.pedagogy?.grade) || examGrade || undefined } }));
        const started = performance.now();
        let suggestions;
        try {
          suggestions = await classifyPedagogy(graded, cancellation.signal);
        } catch (error) {
          if (cancellation.signal.aborted || !(error instanceof Error) || error.name !== "TimeoutError")
            throw error;
          suggestions = await classifyPedagogy(graded, cancellation.signal);
        }
        cancellation.signal.throwIfAborted();
        const processingMs = Math.round(performance.now() - started);
        const targetMs = classificationTargetMs();
        job.suggestions.push(
          ...suggestions.map((s) => ({
            ...s,
            processingMs,
            targetMs,
            targetMet: processingMs <= targetMs,
            questionIndex: s.questionIndex + offset,
            questionId: questions[s.questionIndex]!.id,
          })),
        );
        job.updatedAt = new Date().toISOString();
        await save(job);
      }
      cancellation.signal.throwIfAborted();
      job.status = "completed";
    } catch (e) {
      job.status = cancellation.signal.aborted ? "cancelled" : "failed";
      job.error = cancellation.signal.aborted
        ? "Análise cancelada pelo usuário."
        : e instanceof Error && e.name === "TimeoutError"
          ? "O modelo local demorou para responder. As questões já classificadas foram preservadas. Tente novamente."
          : e instanceof Error
            ? e.message
            : "Falha na classificação pedagógica.";
    } finally {
      job.updatedAt = new Date().toISOString();
      try {
        await save(job);
      } finally {
        if (activeJobs.get(id) === job) {
          activeJobs.delete(id);
          cancellationControllers.delete(id);
        }
      }
    }
  };
  classificationQueue = classificationQueue
    .then(run, run)
    .catch((e) => console.error("Falha ao persistir análise pedagógica.", e));
  return structuredClone(job);
}

/** Includes terminal jobs still completing their final disk write. */
export function classificationIsActive(id: string): boolean {
  return activeJobs.has(id);
}

export async function classificationIsActiveAcrossServers(id: string): Promise<boolean> {
  return classificationIsActive(id) || (isDatabaseConfigured() && await durableClassificationIsActive(id));
}

/** Call while holding the document lock, after excluding active jobs. */
export async function removeClassification(id: string): Promise<void> {
  if (await classificationIsActiveAcrossServers(id)) throw new Error("A classificação ainda está em processamento.");
  if (isDatabaseConfigured()) await removeDurableClassification(id);
  if (classificationIsActive(id)) throw new Error("A classificação ainda está em processamento.");
  const file = classificationFilePath(id);
  await pendingWrites.get(file);
  await rm(file, { force: true });
}
export async function classificationIsStale(id: string, job: ClassificationJob): Promise<boolean> {
  const review = await getReviewResult(id);
  if (!review) return true;
  const current = questionSnapshot(review.questions);
  if (!job.source) return hashSnapshot(current) !== job.sourceHash;
  // Accepting an AI-filled field must not invalidate remaining questions.
  const suggestions = groundClassificationJob(job).suggestions;
  const normalized = current.map((question, index) => {
    const original = job.source![index];
    const suggestion = suggestions.find((s) => s.questionId === question.id);
    if (!original || original.id !== question.id || !suggestion) return question;
    return {
      ...question,
      grade: !original.grade && question.grade === suggestion.grade ? original.grade : question.grade,
      discipline:
        !original.discipline && question.discipline === suggestion.discipline
          ? original.discipline
          : question.discipline,
    };
  });
  return hashSnapshot(normalized) !== hashSnapshot(job.source);
}

/** Questões cujo texto mudou depois de classificadas: só elas deixam de ter a sugestão aplicada. */
export async function staleQuestionIds(id: string, job: ClassificationJob): Promise<string[]> {
  const review = await getReviewResult(id);
  if (!review || !job.source) return job.suggestions.map(suggestion => suggestion.questionId);
  const before = new Map(job.source.map(question => [question.id, question]));
  const current = new Map(questionSnapshot(review.questions).map(question => [question.id, question]));
  return job.suggestions.flatMap(suggestion => {
    const old = before.get(suggestion.questionId);
    const now = current.get(suggestion.questionId);
    return old && now && sameQuestionInput(old, now, suggestion) ? [] : [suggestion.questionId];
  });
}

export async function cancelClassification(id: string): Promise<ClassificationJob | undefined> {
  classificationFilePath(id);
  if (isDatabaseConfigured()) return withDocumentLock(id, () => cancelDurableClassification(id));
  const current = activeJobs.get(id);
  if (!current) return getClassification(id);
  if (!["queued", "running"].includes(current.status)) return structuredClone(current);
  const queued = current.status === "queued";
  current.status = "cancelled";
  current.error = "Análise cancelada pelo usuário.";
  current.updatedAt = new Date().toISOString();
  cancellationControllers.get(id)?.abort();
  await save(current);
  if (queued && activeJobs.get(id) === current) {
    activeJobs.delete(id);
    cancellationControllers.delete(id);
  }
  return structuredClone(current);
}
