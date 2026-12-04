import { startsPrintedAnswerKey } from "./answer-key.service.js";
import type { StructureCandidate, StructureSuggestion } from "./ollama-question-structure.service.js";
import { classifyQuestionLine } from "./question-line-classifier.service.js";
import type { ParsedQuestion } from "./question-parser.service.js";

const optionLabels = "ABCDE";
const optionMarker = /^([A-E])(?:$|[ \t]*[)\].:][ \t]*|[ \t]+)/;

type Evidence = StructureCandidate & {
  labels: string[];
  question: ParsedQuestion;
};

function findStructureEvidence(question: ParsedQuestion, id: number): Evidence | undefined {
  const current = question.alternatives ?? [];
  if (current.length >= optionLabels.length || current.some(({ label }) => !optionLabels.includes(label))) return;

  const lines = question.text.split(/\r?\n/).map(line => line.trim());
  const keyStart = lines.findIndex(startsPrintedAnswerKey);
  if (keyStart >= 0) lines.length = keyStart;

  const markers = new Set(lines.slice(1).flatMap(line => optionMarker.exec(line)?.[1] ?? []));
  const labels = [...optionLabels.slice(0, markers.size)];
  if (labels.length < 3 || labels.length <= current.length || labels.some(label => !markers.has(label))) return;

  return { id, lines, labels, question };
}

function applyStructureSuggestion(evidence: Evidence, suggestion: StructureSuggestion): ParsedQuestion | undefined {
  const { lines, labels, question } = evidence;
  const { firstOption, optionStarts } = suggestion;
  if (
    suggestion.id !== evidence.id ||
    firstOption !== optionStarts[0] ||
    firstOption < 1 ||
    optionStarts.length !== labels.length ||
    suggestion.labels.length !== labels.length ||
    suggestion.labels.some((label, i) => label !== labels[i]) ||
    optionStarts.some((start, i) => !Number.isInteger(start) || start >= lines.length || (i > 0 && start <= optionStarts[i - 1]!))
  ) return;

  const prompt = lines.slice(0, firstOption).join("\n").trim();
  if (!prompt || lines.slice(firstOption).some(line => classifyQuestionLine(line).kind === "explicit-label")) return;

  const alternatives: NonNullable<ParsedQuestion["alternatives"]> = [];
  for (const [i, start] of optionStarts.entries()) {
    const marker = optionMarker.exec(lines[start]!);
    if (marker?.[1] !== labels[i]) return;
    const text = [lines[start]!.slice(marker[0].length), ...lines.slice(start + 1, optionStarts[i + 1])].join("\n").trim();
    if (!text) return;
    alternatives.push({ label: labels[i]!, text });
  }

  const compact = (text: string) => text.replace(/\s+/g, " ").trim();
  if (new Set(alternatives.map(({ text }) => compact(text))).size !== alternatives.length) return;
  const previous = question.alternatives ?? [];
  for (const [index, current] of previous.entries()) {
    const position = labels.indexOf(current.label);
    const updated = alternatives[position];
    if (!updated) return;
    if (compact(current.text) === compact(updated.text)) continue;

    const next = previous[index + 1];
    const nextPosition = next ? labels.indexOf(next.label) : labels.length;
    if (nextPosition <= position + 1) return;
    // A missing delimiter can make the local parser include whole choices
    // in the preceding one. Split only when those original lines account
    // for every word of the existing choice.
    const extraLines = lines.slice(optionStarts[position + 1], optionStarts[nextPosition]);
    if (compact(current.text) !== compact([updated.text, ...extraLines].join("\n"))) return;
  }

  return {
    ...question, prompt, alternatives,
    missingComponents: question.missingComponents?.filter(component => component !== "prompt" && component !== "alternatives"),
  };
}

function recoverIsolatedAlternatives(evidence: Evidence): ParsedQuestion | undefined {
  const { id, labels, lines } = evidence;
  if (labels.length !== optionLabels.length) return;
  const indices = lines.flatMap((line, index) => /^[A-E]$/.test(line) ? [index] : []);
  if (indices.length !== labels.length || indices.some((start, i) => lines[start] !== labels[i])) return;
  return applyStructureSuggestion(evidence, { id, labels, firstOption: indices[0]!, optionStarts: indices });
}

export { applyStructureSuggestion, findStructureEvidence, recoverIsolatedAlternatives };
