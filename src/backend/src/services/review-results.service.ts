import { findSaebLevel, saebScaleId } from "./saeb.service.js";
import { regionMatchesQuestion } from "./question-regions.service.js";
import { createHash } from "node:crypto";
import { ReviewConflictError } from "./review-conflict.js";
import { hasAlternativeLabelGaps } from "./question-alternatives.service.js";
import { withDocumentLock } from "./document-lock.service.js";
import { validateRegion } from "./source-preview.service.js";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { DocumentOrigin } from "./document-origin.service.js";
import type { ExtractionResult, VisualPageReference } from "./document-extraction.service.js";
import type { ParsedQuestion } from "./question-parser.service.js";
import { DocumentProcessingError } from "./document-processing-error.js";
import { DocumentValidationError } from "./document-validation.service.js";
import type { IdentificationDiagnostics } from "./question-identification.service.js";
import { initializeDatabase, isDatabaseConfigured } from "./database.service.js";
import {
  deleteReviewResultFromDatabase,
  getReviewResultFromDatabase,
  importLegacyReviewResult,
  saveReviewResultToDatabase,
} from "./postgres-review.service.js";

type ReviewQuestion = ParsedQuestion & {
  revision?: string;
  id: string;
  status: "pending_review" | "approved" | "rejected";
  answerKey?: string | null;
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
    userId?: string;
    institutionId?: string;
  };
  reviewedBy?: string | null;
  visualReferences?: VisualPageReference[];
};

type ReviewQuestionUpdate = Partial<Pick<ReviewQuestion,
  "prompt" | "answerKey" | "alternatives" | "status" | "pedagogy" | "reviewedBy" | "pageStart" | "pageEnd" | "visualReferences"
>> & { expectedRevision?: string };

type PedagogyMetadata = NonNullable<ReviewQuestion["pedagogy"]>;

type ReviewResult = {
  deletedAt?: string | null;
  documentId: string;
  status: "pending_review" | "no_questions";
  message: string;
  origin: DocumentOrigin;
  processedAt: string;
  pages: number;
  method: ExtractionResult["method"];
  sourceText: string;
  identification?: IdentificationDiagnostics;
  questions: ReviewQuestion[];
};

function findQuestionVisualReferences(
  question: Pick<ReviewQuestion, "pageStart" | "pageEnd">,
  visualPages: VisualPageReference[] = [],
): VisualPageReference[] {
  if (question.pageStart === null || question.pageEnd === null) return [];
  return visualPages.filter(({ page }) => page >= question.pageStart! && page <= question.pageEnd!);
}

function reviewDirectory(): string {
  return process.env.MENTARY_REVIEW_DIRECTORY ?? resolve(process.cwd(), "uploads", "reviews");
}

function canonicalContent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalContent);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([key, item]) => key !== "revision" && item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonicalContent(item)]));
  return value;
}

function normalizeReviewResult(review: ReviewResult): ReviewResult {
  review.questions = review.questions.map((question) => {
    delete (question as ReviewQuestion & { answer?: unknown }).answer;
    question.responseType = "multiple_choice";
    if (question.pageStart == null || question.pageEnd == null) { question.pageStart = null; question.pageEnd = null; }
    const missingComponents = new Set(question.missingComponents ?? []);
    if (question.prompt?.trim()) missingComponents.delete("prompt");
    else missingComponents.add("prompt");
    if ((question.alternatives?.length ?? 0) >= 2 && question.alternatives!.every(a=>a.label.trim()&&a.text.trim()) && new Set(question.alternatives!.map(a=>a.label.trim().toUpperCase())).size===question.alternatives!.length
      && (question.status === "approved" || !hasAlternativeLabelGaps(question.alternatives!))) missingComponents.delete("alternatives");
    else missingComponents.add("alternatives");
    const answerKey = question.answerKey?.trim().toLocaleUpperCase("pt-BR");
    if (answerKey && question.alternatives?.some((alternative) => alternative.label.trim().toLocaleUpperCase("pt-BR") === answerKey)) {
      missingComponents.delete("answer");
    } else {
      missingComponents.add("answer");
    }
    question.missingComponents = [...missingComponents];
    question.revision = createHash("sha256").update(JSON.stringify(canonicalContent({ id: question.id, prompt: question.prompt ?? question.text, alternatives: question.alternatives ?? [], answerKey: question.answerKey ?? null, pedagogy: question.pedagogy ?? {}, reviewedBy: question.reviewedBy ?? "", status: question.status, pageStart: question.pageStart, pageEnd: question.pageEnd, visualReferences: question.visualReferences ?? [] }))).digest("hex");
    return question;
  });
  return review;
}

/** Saves each processed document and its question candidates as a retrievable review record. */
async function saveReviewResult(
  origin: DocumentOrigin,
  extraction: ExtractionResult,
  parsedQuestions: ParsedQuestion[],
  identification?: IdentificationDiagnostics,
): Promise<ReviewResult> {
  if (!extraction.text.trim()) {
    throw new DocumentProcessingError("Não foi possível reconhecer texto no documento. Verifique a qualidade do arquivo e tente novamente.");
  }

  const matchedRegions = (extraction.questionRegions ?? []).filter(region => parsedQuestions.some(question =>
    question.pageStart !== null && question.pageEnd !== null && region.page >= question.pageStart && region.page <= question.pageEnd && regionMatchesQuestion(region,question)));
  const questions: ReviewQuestion[] = parsedQuestions.map((question, index) => {
    const visualReferences = findQuestionVisualReferences(question, extraction.visualPages).flatMap<VisualPageReference>(reference => {
      const pageRegions = matchedRegions.filter(region => region.page === reference.page);
      const regions = pageRegions.filter(region => regionMatchesQuestion(region, question));
      if (reference.region) {
        const visual = reference.region;
        const owners = pageRegions.filter(({ region }) =>
          visual.x >= region.x && visual.y >= region.y
          && visual.x + visual.width <= region.x + region.width + 0.000001
          && visual.y + visual.height <= region.y + region.height + 0.000001);
        if (owners.length === 1 && regions.length === 1) {
          return owners[0] === regions[0] ? [{ ...reference, association: "automatic" as const }] : [];
        }
        if (owners.length === 1 && regions.length === 0) return [];
        // Enfeite pequeno no cabeçalho ou rodapé (código de barras, logotipo) fora de toda questão.
        if (!owners.length && pageRegions.length > 0 && visual.height < .06 && (visual.y < .06 || visual.y + visual.height > .94)) return [];
        return [{ ...reference, association: "unconfirmed" as const }];
      }
      if (regions.length !== 1 || reference.extractionWarning) return { ...reference, association: "unconfirmed" as const };
      const current = regions[0]!;
      const next = pageRegions.filter(candidate => candidate.region.x === current.region.x && candidate.region.y > current.region.y + .005).sort((a,b)=>a.region.y-b.region.y)[0];
      return { ...reference, region: { ...current.region, height: (next?.region.y ?? 1) - current.region.y }, association: "automatic" as const };
    }).sort((first, second) => Number(second.association === "automatic") - Number(first.association === "automatic"));
    return {
      ...question,
      id: `${origin.id}-q${index + 1}`,
      status: "pending_review",
      ...(visualReferences?.length ? { visualReferences } : {}),
    };
  });
  const hasQuestions = questions.length > 0;
  const result: ReviewResult = {
    documentId: origin.id,
    status: hasQuestions ? "pending_review" : "no_questions",
    message: hasQuestions
      ? `${questions.length === 1 ? "1 questão foi identificada e aguarda" : `${questions.length} questões foram identificadas e aguardam`} revisão.`
      : "Documento processado, mas nenhuma questão identificável foi encontrada.",
    origin,
    processedAt: new Date().toISOString(),
    pages: extraction.pages,
    method: extraction.method,
    sourceText: extraction.text,
    ...(identification ? { identification } : {}),
    questions,
  };

  normalizeReviewResult(result);
  if (isDatabaseConfigured()) {
    await initializeDatabase();
    await saveReviewResultToDatabase(result);
    return result;
  }

  const directory = reviewDirectory();
  await mkdir(directory, { recursive: true });
  const path = resolve(directory, `${origin.id}.json`);
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  await rename(temporaryPath, path);
  return result;
}

async function getReviewResult(documentId: string, includeDeleted = false): Promise<ReviewResult | undefined> {
  if (!/^[\da-f-]{36}$/i.test(documentId)) return undefined;
  if (isDatabaseConfigured()) {
    await initializeDatabase();
    const storedReview = await getReviewResultFromDatabase(documentId);
    if (storedReview) return storedReview.deletedAt && !includeDeleted ? undefined : normalizeReviewResult(storedReview);
  }
  try {
    const content = await readFile(resolve(reviewDirectory(), `${documentId}.json`), "utf8");
    const review = normalizeReviewResult(JSON.parse(content) as ReviewResult);
    if (review.deletedAt && !includeDeleted) return undefined;
    if (isDatabaseConfigured()) await importLegacyReviewResult(review);
    return review;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Validates and atomically persists reviewer changes for one question. */
async function updateReviewQuestion(
  documentId: string,
  questionId: string,
  update: ReviewQuestionUpdate,
): Promise<ReviewResult | undefined> {
  return withDocumentLock(documentId, () => updateReviewQuestionUnlocked(documentId, questionId, update));
}

async function updateReviewQuestionUnlocked(
  documentId: string,
  questionId: string,
  update: ReviewQuestionUpdate,
): Promise<ReviewResult | undefined> {
  const review = await getReviewResult(documentId);
  if (!review) return undefined;
  const questionIndex = review.questions.findIndex((question) => question.id === questionId);
  if (questionIndex < 0) return undefined;
  if (!update || typeof update !== "object" || Array.isArray(update)) {
    throw new DocumentValidationError("Envie os campos da questão em formato válido.");
  }

  const question = { ...review.questions[questionIndex]! };
  if (update.expectedRevision !== undefined && update.expectedRevision !== question.revision) throw new ReviewConflictError();
  if ("pageStart" in update || "pageEnd" in update) {
    const start = update.pageStart, end = update.pageEnd;
    if (!(start === null && end === null) && (!Number.isInteger(start) || !Number.isInteger(end) || Number(start) < 1 || Number(end) < Number(start) || Number(end) > review.pages)) throw new DocumentValidationError("Informe as duas páginas válidas ou marque a página como desconhecida.");
    question.pageStart = start!; question.pageEnd = end!;
  }
  if ("visualReferences" in update) {
    if (!Array.isArray(update.visualReferences) || update.visualReferences.length > 20) throw new DocumentValidationError("Referências visuais inválidas.");
    question.visualReferences = update.visualReferences.map(value => {
      if (!value || !Number.isInteger(value.page) || value.page < 1 || value.page > review.pages || !["image","graphic"].includes(value.kind)) throw new DocumentValidationError("Página do elemento visual inválida.");
      if (value.region) validateRegion(value.region);
      const original = question.visualReferences?.find(reference => reference.page === value.page
        && reference.kind === value.kind && JSON.stringify(reference.region ?? null) === JSON.stringify(value.region ?? null));
      const confirmed = value.association === "manual" && Boolean(value.region);
      return {
        page: value.page, kind: value.kind, ...(value.region ? { region: value.region } : {}),
        association: confirmed || !original ? "manual" as const : original.association ?? "unconfirmed" as const,
        ...(!confirmed && original?.extractionWarning ? { extractionWarning: original.extractionWarning } : {}),
      };
    });
  }

  if ("prompt" in update) {
    if (typeof update.prompt !== "string" || !update.prompt.trim()) throw new DocumentValidationError("O enunciado não pode ficar vazio.");
    question.prompt = update.prompt.trim();
  }
  if ("answerKey" in update) {
    if (update.answerKey !== null && typeof update.answerKey !== "string") throw new DocumentValidationError("O gabarito deve ser um texto ou nulo.");
    question.answerKey = typeof update.answerKey === "string" ? update.answerKey.trim() || null : null;
  }
  question.responseType = "multiple_choice";
  if ("alternatives" in update) {
    if (!Array.isArray(update.alternatives) || update.alternatives.some((item) => !item || typeof item.label !== "string" || typeof item.text !== "string")) {
      throw new DocumentValidationError("As alternativas devem conter rótulo e texto.");
    }
    question.alternatives = update.alternatives.map((item) => ({ label: item.label.trim(), text: item.text.trim() }));
  }
  if ("reviewedBy" in update) {
    if (update.reviewedBy !== null && (typeof update.reviewedBy !== "string" || update.reviewedBy.trim().length > 120)) {
      throw new DocumentValidationError("O nome do revisor deve ter até 120 caracteres.");
    }
    question.reviewedBy = typeof update.reviewedBy === "string" ? update.reviewedBy.trim() || null : null;
  }
  if ("status" in update) {
    if (!["pending_review", "approved", "rejected"].includes(String(update.status))) throw new DocumentValidationError("Status de revisão inválido.");
    question.status = update.status!;
  }
  if (question.status === "approved") {
    if (!question.prompt?.trim()) {
      throw new DocumentValidationError("Defina o enunciado antes de aprovar a questão.");
    }
    if (!question.alternatives || question.alternatives.length < 2) {
      throw new DocumentValidationError("Uma questão objetiva precisa ter pelo menos duas alternativas antes de ser aprovada.");
    }
    const labels = question.alternatives.map((alternative) => alternative.label.trim().toLocaleUpperCase("pt-BR"));
    if (question.alternatives.some((alternative) => !alternative.label.trim() || !alternative.text.trim())
      || new Set(labels).size !== labels.length) {
      throw new DocumentValidationError("Preencha as alternativas e use rótulos únicos antes de aprovar a questão.");
    }
    if (!question.answerKey?.trim()) {
      throw new DocumentValidationError("Defina o gabarito antes de aprovar uma questão de múltipla escolha.");
    }
    const answerKey = question.answerKey.trim().toLocaleUpperCase("pt-BR");
    if (!question.alternatives?.some((alternative) => alternative.label.trim().toLocaleUpperCase("pt-BR") === answerKey)) {
      throw new DocumentValidationError("O gabarito deve corresponder a uma alternativa existente.");
    }
  }
  if (question.status === "approved" && !question.reviewedBy?.trim()) {
    throw new DocumentValidationError("Informe o responsável pela revisão antes de aprovar a questão.");
  }
  if ("pedagogy" in update) {
    if (!update.pedagogy || typeof update.pedagogy !== "object" || Array.isArray(update.pedagogy)) {
      throw new DocumentValidationError("As informações pedagógicas devem ser um objeto válido.");
    }
    const changes = update.pedagogy as Record<string, unknown>;
    const pedagogy: PedagogyMetadata = { ...question.pedagogy };
    for (const field of ["discipline", "area", "questionType", "grade", "topic", "descriptor"] as const) {
      if (field in changes) {
        const value = changes[field];
        if (typeof value !== "string" || value.length > 250) throw new DocumentValidationError(`O campo pedagógico ${field} deve ter até 250 caracteres.`);
        pedagogy[field] = value.trim() || undefined;
      }
    }
    for (const field of ["userId", "institutionId"] as const) {
      if (field in changes) {
        const value = changes[field];
        if (typeof value !== "string" || !/^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value.trim())) {
          throw new DocumentValidationError(`O campo pedagógico ${field} deve ser um UUID válido.`);
        }
        pedagogy[field] = value.trim();
      }
    }
    if ("bnccSkills" in changes) {
      const value = changes.bnccSkills;
      if (!Array.isArray(value) || value.length > 20 || value.some((skill) => typeof skill !== "string" || skill.length > 100)) {
        throw new DocumentValidationError("Informe até 20 habilidades BNCC, com no máximo 100 caracteres cada.");
      }
      pedagogy.bnccSkills = value.map((skill) => skill.trim()).filter(Boolean);
    }
    if ("difficulty" in changes) {
      if (!["easy", "medium", "hard", "unknown"].includes(String(changes.difficulty))) throw new DocumentValidationError("Nível de dificuldade inválido.");
      pedagogy.difficulty = changes.difficulty as PedagogyMetadata["difficulty"];
    }
    if ("saebLevel" in changes) {
      const value = changes.saebLevel;
      if (value !== undefined && value !== "" && !(await findSaebLevel(value))) throw new DocumentValidationError("Nível SAEB inválido.");
      pedagogy.saebLevel = (value as string) || undefined;
    }
    // Trocar disciplina ou série invalida o nível escolhido em outra escala.
    if (pedagogy.saebLevel && (await findSaebLevel(pedagogy.saebLevel))?.scale !== saebScaleId(pedagogy.discipline, pedagogy.grade)) {
      delete pedagogy.saebLevel;
    }
    question.pedagogy = pedagogy;
  }

  review.questions[questionIndex] = question;
  normalizeReviewResult(review);
  if (isDatabaseConfigured()) {
    await saveReviewResultToDatabase(review);
  } else {
    const filePath = resolve(reviewDirectory(), `${documentId}.json`);
    const temporaryPath = `${filePath}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(review, null, 2)}\n`, "utf8");
    await rename(temporaryPath, filePath);
  }
  return review;
}

export async function mergePageStructure(
  documentId: string,
  page: number,
  proposals: ParsedQuestion[],
  originalRevisions: ReadonlyMap<string, string | undefined>,
  visuals: VisualPageReference[],
  signal: AbortSignal,
): Promise<{ beforeRevision?: string; question: ReviewQuestion }[]> {
  return withDocumentLock(documentId, async () => {
    signal.throwIfAborted();
    const review = await getReviewResult(documentId);
    if (!review || page < 1 || page > review.pages) return [];

    let nextId = Math.max(0, ...review.questions.map(question => Number(/-q(\d+)$/.exec(question.id)?.[1]) || 0));
    const changes: { beforeRevision?: string; question: ReviewQuestion }[] = [];
    for (const proposal of proposals) {
      const sameNumber = review.questions.filter(question => question.number === proposal.number);
      const onPage = sameNumber.filter(question => question.pageStart === page);
      const current = onPage[0];
      if (onPage.length > 1 || (current && current.pageEnd !== page)) continue;
      if (current) {
        if (current.status !== "pending_review" || !current.revision || originalRevisions.get(current.id) !== current.revision) continue;
        const before = current.alternatives ?? [];
        const after = proposal.alternatives ?? [];
        if (before.length >= after.length && new Set(before.map(option => option.label)).size === before.length) continue;
        const updated = {
          ...current,
          prompt: proposal.prompt,
          alternatives: proposal.alternatives,
          answerKey: current.answerKey ?? proposal.answerKey,
        };
        review.questions[review.questions.indexOf(current)] = updated;
        changes.push({ beforeRevision: current.revision, question: updated });
        continue;
      }

      // A numbered item may be the continuation of one saved on another page.
      if (proposal.number !== null && sameNumber.length > 0) continue;
      const created: ReviewQuestion = {
        ...proposal,
        id: `${documentId}-q${++nextId}`,
        status: "pending_review",
        visualReferences: findQuestionVisualReferences(proposal, visuals).map(reference => ({
          ...reference, association: "unconfirmed",
        })),
      };
      review.questions.push(created);
      changes.push({ question: created });
    }
    if (!changes.length) return changes;
    review.questions.sort((left, right) => (left.pageStart ?? Infinity) - (right.pageStart ?? Infinity)
      || (left.number ?? Infinity) - (right.number ?? Infinity));
    review.status = "pending_review";
    review.message = `${review.questions.length === 1 ? "1 questão foi identificada e aguarda" : `${review.questions.length} questões foram identificadas e aguardam`} revisão.`;
    signal.throwIfAborted();
    normalizeReviewResult(review);
    if (isDatabaseConfigured()) {
      await saveReviewResultToDatabase(review);
    } else {
      const path = resolve(reviewDirectory(), `${documentId}.json`);
      const temporaryPath = `${path}.tmp`;
      await writeFile(temporaryPath, JSON.stringify(review, null, 2), "utf8");
      await rename(temporaryPath, path);
    }
    return changes;
  });
}

async function migrateLegacyReviewFiles(): Promise<number> {
  if (!isDatabaseConfigured()) return 0;
  await initializeDatabase();
  let fileNames: string[];
  try {
    fileNames = await readdir(reviewDirectory());
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return 0;
    throw error;
  }
  let importedCount = 0;
  for (const fileName of fileNames.filter((name) => /^[\da-f-]{36}\.json$/i.test(name))) {
    const content = await readFile(resolve(reviewDirectory(), fileName), "utf8");
    const review = normalizeReviewResult(JSON.parse(content) as ReviewResult);
    if (!review.deletedAt && await importLegacyReviewResult(review)) importedCount += 1;
  }
  return importedCount;
}

async function removeReviewResult(documentId: string): Promise<void> {
  if (isDatabaseConfigured()) {
    await deleteReviewResultFromDatabase(documentId);
  }
  await rm(resolve(reviewDirectory(), `${documentId}.json`), { force: true });
}

export { findQuestionVisualReferences, getReviewResult, migrateLegacyReviewFiles, removeReviewResult, saveReviewResult, updateReviewQuestion };
export type { ReviewQuestion, ReviewResult };
