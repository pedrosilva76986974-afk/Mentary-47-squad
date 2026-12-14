import type { ParsedQuestion } from "./question-parser.service.js";

const answerKeyHeader = /\b(?:gabarito|respostas? corretas|chave de respostas)\b/i;
const printedAnswerKeyHeading = /^(?:gabarito|respostas? corretas|chave de respostas)\s*(?::|$)/i;
const answerKeyEntry = /(?:(?:quest(?:ão|ao)|q)\s*)?(\d{1,3})\s*(?:[-.):=]\s*|\s+)?([A-J])(?=\b|(?=\d)|$)/gi;
const numericAnswerKeyEntry = /\b(?:q\s*)?(\d{1,3})\s*[:=]\s*(\d{1,2})(?=\s*(?:[|;,]|$))/gi;
const tabularKeyHeading = /(?:^|\n|\|)[ \t]*QUEST[ÃA]O[\s|]+GABARITO\b/i;
const numberedQuestion = /^\s*QUEST[ÃA]O[ \t]+(\d{1,3})\b/i;

function officialTable(text: string) {
  if (!tabularKeyHeading.test(text)) return;
  const row = /(?<!\S)(\d{1,3})[ \t]+([A-E])(?=$|\s)(?:[ \t]+([A-E])(?=$|\s))?/gi;
  const entries = text.split(/\r?\n/).flatMap(line => {
    const normalized = line.replaceAll("|", " ").trim();
    const matches = [...normalized.matchAll(row)];
    return normalized.replace(row, "").trim() ? [] : matches;
  });
  if (entries.length < 3) return;
  const bilingual = /INGL[ÊE]S\s*\|?\s*ESPANHOL/i.test(text);
  return { entries, bilingual };
}

function languageByQuestionPosition(pageTexts: string[]) {
  const positions = new Map<string, "english" | "spanish" | null>();
  let language: "english" | "spanish" | undefined;
  for (const [index, page] of pageTexts.entries()) {
    if (officialTable(page)) continue;
    const lines = page.split(/\r?\n/);
    for (const [lineIndex, raw] of lines.entries()) {
      const heading = /quest[õo]es\s+de\s+0?1\s+a\s+0?5\s*\(\s*opç[ãa]o\s+(ingl[êe]s|espanhol)/i.exec(raw);
      if (heading) language = /^ingl/i.test(heading[1]!) ? "english" : "spanish";
      const match = numberedQuestion.exec(raw) ?? (/^\s*QUEST[ÃA]O\s*$/i.test(raw)
        ? /^\s*(\d{1,3})\b/.exec(lines[lineIndex + 1] ?? "") : null);
      const number = Number(match?.[1]);
      if (!language || number < 1 || number > 5 || !match) continue;
      const position = `${index + 1}:${number}`;
      const previous = positions.get(position);
      positions.set(position, previous !== undefined && previous !== language ? null : language);
    }
  }
  return positions;
}

function isPrintedAnswerKeyPage(text: string): boolean {
  const lines = text.trim().split(/\r?\n/);
  if (officialTable(text) && !lines.some(line => numberedQuestion.test(line))) return true;
  if (!/^(?:gabarito|respostas? corretas|chave de respostas)\s*:?$/i.test(lines[0] ?? "")) return false;
  const entries = lines.slice(1).join("\n").replace(numericAnswerKeyEntry, "").replace(answerKeyEntry, "");
  return lines.length > 1 && /^[\s\dA-J,;|()[\]{}]*$/i.test(entries);
}

function startsPrintedAnswerKey(text: string): boolean {
  return printedAnswerKeyHeading.test(text.trim());
}

function applyPrintedAnswerKey(questions: ParsedQuestion[], pageTexts: string[]): ParsedQuestion[] {
  const answerKey = new Map<number, string>();
  const tabularAnswers = new Map<number, string | null>();
  const languageKeys = new Map<number, [string, string] | null>();
  const regularPages = pageTexts.filter(page => {
    const table = officialTable(page);
    if (!table) return true;
    for (const match of table.entries) {
      const number = Number(match[1]);
      const first = match[2]!.toUpperCase();
      const second = match[3]?.toUpperCase();
      if (table.bilingual && number <= 5) {
        if (!second) continue;
        const previous = languageKeys.get(number);
        languageKeys.set(number, previous !== undefined && (previous?.[0] !== first || previous?.[1] !== second) ? null : [first, second]);
      } else if (!second) {
        const previous = tabularAnswers.get(number);
        tabularAnswers.set(number, previous !== undefined && previous !== first ? null : first);
      }
    }
    return false;
  });
  const languages = languageKeys.size ? languageByQuestionPosition(pageTexts) : undefined;
  let readingKey = false;
  let pendingQuestionNumbers: number[] | undefined;
  for (const line of regularPages.join("\n").split(/\r?\n/)) {
    const hasHeader = answerKeyHeader.test(line);
    if (hasHeader) readingKey = true;
    if (!readingKey) continue;

    const content = line.replace(answerKeyHeader, "").replace(/^\s*[:\-–]\s*/, "");
    const matches = [...content.matchAll(answerKeyEntry)];
    const numericMatches = [...content.matchAll(numericAnswerKeyEntry)];
    const remaining = content.replace(numericAnswerKeyEntry, "").replace(answerKeyEntry, "").replace(/[\s,;|()[\]{}]+/g, "");
    if (matches.length + numericMatches.length > 0 && (hasHeader || remaining.length === 0)) {
      for (const match of matches) answerKey.set(Number(match[1]), match[2]!.toUpperCase());
      for (const match of numericMatches) answerKey.set(Number(match[1]), match[2]!);
      pendingQuestionNumbers = undefined;
      continue;
    }

    const tokens = content.trim().split(/[\s,;|()[\]{}]+/).filter(Boolean);
    if (tokens.length >= 2 && tokens.every((token) => /^\d{1,3}$/.test(token))) {
      pendingQuestionNumbers = tokens.map(Number);
      continue;
    }
    if (pendingQuestionNumbers && tokens.length === pendingQuestionNumbers.length
      && tokens.every((token) => /^[A-J]$/i.test(token))) {
      pendingQuestionNumbers.forEach((number, index) => answerKey.set(number, tokens[index]!.toUpperCase()));
      pendingQuestionNumbers = undefined;
      continue;
    }
    if (content.trim()) pendingQuestionNumbers = undefined;
  }
  return questions.map((question) => {
    if (question.number === null || question.answerKey?.trim()) return question;
    const variant = languages?.get(`${question.pageStart}:${question.number}`);
    const pair = languageKeys.get(question.number);
    const label = languageKeys.has(question.number)
      ? (variant && pair ? pair[variant === "english" ? 0 : 1] : undefined)
      : tabularAnswers.has(question.number) ? tabularAnswers.get(question.number) : answerKey.get(question.number);
    if (!label || !question.alternatives?.some((alternative) => alternative.label.toUpperCase() === label)) return question;
    return { ...question, answerKey: label, missingComponents: question.missingComponents?.filter((component) => component !== "answer") };
  });
}

export { applyPrintedAnswerKey, isPrintedAnswerKeyPage, startsPrintedAnswerKey };
