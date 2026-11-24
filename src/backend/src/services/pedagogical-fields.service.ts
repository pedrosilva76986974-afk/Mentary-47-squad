import { createHash } from "node:crypto";

export const CLASSIFICATION_VERSION = 8;

/** JSONB reorders object keys. Compare content, preserving array/alternative order. */
export function classificationSnapshotHash(value: unknown): string {
  const canonical = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(canonical);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => [key, canonical(value)]));
    return item;
  };
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

/** Only use explicit ordinal school years; never infer grade from difficulty. */
export function explicitGrade(text: string): string {
  const matches = [...text.matchAll(/\b([1-9])\s*[º°ª]\s*(ano|s[eé]rie)\b/gi)];
  const grades = [...new Set(matches.map(match => `${match[1]}${match[2]!.toLowerCase() === "ano" ? "º ano" : "ª série"}`))];
  return grades.length === 1 ? grades[0]! : "";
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
