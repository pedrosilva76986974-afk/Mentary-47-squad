import { createHash } from "node:crypto";
import type { PedagogicalSuggestion } from "./ollama.service.js";

export const CLASSIFICATION_VERSION = 10;

/** JSONB reorders object keys. Compare content, preserving array/alternative order. */
export function classificationSnapshotHash(value: unknown): string {
  const canonical = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(canonical);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => [key, canonical(value)]));
    return item;
  };
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

type QuestionInput = { prompt?: string; alternatives?: unknown; grade?: string; discipline?: string };
/** A classificação de uma questão continua valendo se o texto não mudou; série e disciplina
 * só contam quando foram trocadas por algo diferente do que a própria IA sugeriu. */
export function sameQuestionInput(before: QuestionInput, now: QuestionInput, suggestion?: { grade?: string; discipline?: string }): boolean {
  if (before.prompt !== now.prompt || classificationSnapshotHash(before.alternatives ?? null) !== classificationSnapshotHash(now.alternatives ?? null)) return false;
  const kept = (field: "grade" | "discipline") =>
    (before[field] || "") === (now[field] || "") || (!before[field] && now[field] === suggestion?.[field]);
  return kept("grade") && kept("discipline");
}

/** Uma série só, em formato único. Faixas ("6º ao 9º ano") e etapas sem série viram "". */
export function singleSchoolYear(value?: string): string {
  const text = (value ?? "").replace(/[º°ª]/g, " ").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const numbers = text.match(/\d+/g);
  if (numbers?.length !== 1 || !/\b(?:ano|serie)\b/.test(text) || /superior|infantil/.test(text)) return "";
  const year = Number(numbers[0]);
  const high = /medio/.test(text) || (/\bserie\b/.test(text) && !/fundamental/.test(text) && year <= 3);
  if (high) return year >= 1 && year <= 3 ? `${year}ª série do Ensino Médio` : "";
  return year >= 1 && year <= 9 ? `${year}º ano do Ensino Fundamental` : "";
}

/** Série estimada de uma faixa da BNCC: o último ano, quando a habilidade deve estar consolidada. */
export function lastSchoolYear(range?: string): string {
  const year = range?.match(/\d+/g)?.at(-1);
  if (!year) return "";
  return singleSchoolYear(/médio/i.test(range!) ? `${year}ª série do Ensino Médio` : `${year}º ano do Ensino Fundamental`);
}

/** Only use explicit ordinal school years; never infer grade from difficulty. */
export function explicitGrade(text: string): string {
  const matches = [...text.matchAll(/\b([1-9])\s*[º°ª]\s*(ano|s[eé]rie)\b/gi)];
  const grades = [...new Set(matches.map(match => `${match[1]}${match[2]!.toLowerCase() === "ano" ? "º ano" : "ª série"}`))];
  return grades.length === 1 ? grades[0]! : "";
}

export function explicitSchoolStage(text: string): string | undefined {
  return text.match(/\b(?:ensino (?:fundamental|m[eé]dio|superior)|educa[çc][ãa]o infantil)\b/i)?.[0];
}

export function uncoveredCatalogTopic(prompt: string) {
  const text = prompt.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (/\b(?:diagrama de venn|conjuntos?)\b/.test(text) && /\b(?:uniao|intersec{1,2}ao|diferenca (?:de|entre) conjuntos)\b|[∪∩]/.test(text)) {
    return { area: "Matemática", discipline: "Matemática", topic: "Operações com conjuntos", descriptor: "Determinar o resultado de uma operação entre conjuntos" };
  }
  if (/\btabela[-\s]+verdade\b/.test(text)) {
    return { area: "Matemática", discipline: "Matemática", topic: "Lógica proposicional", descriptor: "Determinar o valor lógico em uma tabela-verdade" };
  }
  if (/\barvore binaria\b/.test(text)) {
    return { area: "Computação", discipline: "Informática", topic: "Árvores binárias", descriptor: "Analisar a estrutura de uma árvore binária" };
  }
  if (/\bporta logica\b/.test(text)) {
    return { area: "Computação", discipline: "Informática", topic: "Portas lógicas", descriptor: "Interpretar o comportamento de uma porta lógica" };
  }
  if (/\bexpressao regular\b/.test(text) && /\bstring\b/.test(text)) {
    return { area: "Computação", discipline: "Informática", topic: "Expressões regulares", descriptor: "Interpretar o padrão de uma expressão regular" };
  }
}

export function groundPedagogicalSuggestion<T extends PedagogicalSuggestion>(suggestion: T, prompt: string, knownGrade?: string): T {
  const uncovered = uncoveredCatalogTopic(prompt);
  const asksForSlope = /\bcoeficiente angular\b/i.test(prompt) && /\b(?:função|gráfico)\b/i.test(prompt);
  const skills = suggestion.bnccSkills?.filter(code => !uncovered && !(asksForSlope && code === "EF08MA07"));
  const unsupportedCode = Boolean(suggestion.bnccSkills?.length && !skills?.length);
  const grade = unsupportedCode ? knownGrade || explicitGrade(prompt) || explicitSchoolStage(prompt) || "" : suggestion.grade;
  let descriptor = suggestion.descriptor;
  if (/\btriângulo\s+retângulo\b/i.test(prompt) && /\bhipotenusa\b/i.test(prompt)
    && /\bretângulos?\b/i.test(descriptor) && !/\btriângulos?\s+retângulos?\b/i.test(descriptor)) {
    descriptor = "Calcular a hipotenusa de um triângulo retângulo";
  }
  return {
    ...suggestion,
    grade: singleSchoolYear(knownGrade) || singleSchoolYear(grade),
    descriptor,
    ...uncovered,
    ...(unsupportedCode
      ? { bnccSkills: undefined, warnings: [...new Set([...(suggestion.warnings ?? []), "A habilidade sugerida não corresponde ao que a questão exige. Confira o catálogo."])] }
      : skills ? { bnccSkills: skills } : {}),
  };
}

export function isUsefulDescriptor(descriptor: string, alternatives: Array<{ text: string }> = []): boolean {
  const text = descriptor.trim();
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
  return text.split(/\s+/).length >= 2 && text.length <= 250
    && !text.includes("+")
    && (/^(?:[\p{L}]+(?:ar|er|ir|or))\s+\S/u.test(text)
      || /^(leitura|identifica[çc][ãa]o|aplica[çc][ãa]o|reconhecimento|interpreta[çc][ãa]o|compreens[ãa]o|resolu[çc][ãa]o|c[áa]lculo|conjuga[çc][ãa]o|an[áa]lise|compara[çc][ãa]o|rela[çc][ãa]o|produ[çc][ãa]o|uso|utiliza[çc][ãa]o|diferencia[çc][ãa]o|localiza[çc][ãa]o|execu[çc][ãa]o|descri[çc][ãa]o|estudo)\s+\S/i.test(text))
    && !alternatives.some(alternative => normalize(alternative.text) === normalize(text));
}
