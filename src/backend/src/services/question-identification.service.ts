import { applyPrintedAnswerKey } from "./answer-key.service.js";
import { abortable } from "./cancellation.js";
import type { StructureCandidate, StructureSuggestion } from "./ollama-question-structure.service.js";
import { parseQuestions, type ParsedQuestion } from "./question-parser.service.js";
import { isObjectiveQuestion, structureQuestion } from "./question-structure.service.js";
import {
  applyStructureSuggestion,
  findStructureEvidence,
  recoverIsolatedAlternatives,
} from "./question-structure-assistance.service.js";

const structureBudgetMs = 3_000;
export const maxStructureCandidateCharacters = 2_400;
type StructureAssistant = (candidates: StructureCandidate[], signal: AbortSignal) => Promise<StructureSuggestion[]>;
type IdentificationOptions = {
  signal?: AbortSignal;
  assist?: StructureAssistant;
  model?: string;
  budgetMs?: number;
};
type IdentificationDiagnostics = {
  method: "rules" | "ollama" | "ollama+rules";
  reason?: string;
  model?: string;
  durationMs: number;
  localParserMs: number;
  extractionDurationMs?: number;
  ollama?: { durationMs: number };
};

type StructureAttempt = {
  status: "applied" | "unchanged" | "timed_out" | "unavailable";
  question?: ParsedQuestion;
  durationMs: number;
};

export async function assistQuestionStructure(
  evidence: NonNullable<ReturnType<typeof findStructureEvidence>>,
  assist: StructureAssistant,
  options: { signal?: AbortSignal; budgetMs?: number; started?: number } = {},
): Promise<StructureAttempt> {
  options.signal?.throwIfAborted();
  const started = options.started ?? performance.now();
  const budgetMs = Math.min(options.budgetMs ?? structureBudgetMs, structureBudgetMs);
  const remainingMs = Math.floor(budgetMs - Math.min(100, budgetMs / 10) - (performance.now() - started));
  if (remainingMs <= 0) return { status: "timed_out", durationMs: 0 };

  const modelStarted = performance.now();
  const deadline = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, deadline.signal]) : deadline.signal;
  const timer = setTimeout(() => deadline.abort(new DOMException("Prazo de estruturação atingido", "TimeoutError")), remainingMs);
  const duration = () => Math.round(performance.now() - modelStarted);
  try {
    const { id, lines } = evidence;
    const suggestions = await abortable(Promise.resolve().then(() => assist([{ id, lines }], signal)), signal);
    options.signal?.throwIfAborted();
    if (performance.now() - started >= budgetMs) return { status: "timed_out", durationMs: duration() };
    const [suggestion] = suggestions;
    const question = suggestions.length === 1 && suggestion ? applyStructureSuggestion(evidence, suggestion) : undefined;
    return { status: question ? "applied" : "unchanged", question, durationMs: duration() };
  } catch {
    options.signal?.throwIfAborted();
    return { status: deadline.signal.aborted ? "timed_out" : "unavailable", durationMs: duration() };
  } finally {
    clearTimeout(timer);
  }
}

async function identifyQuestionsDetailed(pageTexts: string[], options: IdentificationOptions = {}) {
  const started = performance.now();
  options.signal?.throwIfAborted();
  const questions = parseQuestions(pageTexts).map(question => structureQuestion(question));
  let candidate: ReturnType<typeof findStructureEvidence>;
  for (const [id, question] of questions.entries()) {
    const evidence = findStructureEvidence(question, id);
    if (!evidence) continue;
    const recovered = recoverIsolatedAlternatives(evidence);
    if (recovered) {
      questions[id] = recovered;
      continue;
    }
    if (options.assist && !candidate && evidence.lines.join("\n").length <= maxStructureCandidateCharacters) {
      candidate = evidence;
    }
  }

  const localParserMs = Math.round(performance.now() - started);
  const diagnostics: IdentificationDiagnostics = {
    method: "rules",
    reason: "Questões organizadas pelas regras locais.",
    durationMs: localParserMs,
    localParserMs,
  };
  if (options.assist && candidate) {
    const result = await assistQuestionStructure(candidate, options.assist, { ...options, started });
    diagnostics.model = options.model;
    diagnostics.ollama = { durationMs: result.durationMs };
    if (result.question) {
      questions[candidate.id] = result.question;
      diagnostics.method = "ollama+rules";
      diagnostics.reason = "Ollama reorganizou uma questão a partir do texto extraído.";
    } else if (result.status === "timed_out") {
      diagnostics.reason = "Ollama atingiu o prazo. Resultado disponível pelas regras locais.";
    } else if (result.status === "unavailable") {
      diagnostics.reason = "Ollama indisponível. Resultado disponível pelas regras locais.";
    } else {
      diagnostics.reason = "As regras locais forneceram o resultado de revisão.";
    }
  }
  options.signal?.throwIfAborted();
  const withAnswerKey = applyPrintedAnswerKey(questions.filter(isObjectiveQuestion), pageTexts);
  diagnostics.durationMs = Math.round(performance.now() - started);
  return { questions: withAnswerKey, diagnostics };
}
async function identifyQuestions(pageTexts: string[]): Promise<ParsedQuestion[]> { return (await identifyQuestionsDetailed(pageTexts)).questions; }
export { identifyQuestionsDetailed, identifyQuestions };
export type { IdentificationDiagnostics };
