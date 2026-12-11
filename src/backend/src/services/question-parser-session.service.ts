import { classifyQuestionLine } from "./question-line-classifier.service.js";
import {
  appendQuestionLine,
  createQuestionDraft,
  finalizeQuestionDraft,
  mergeQuestionFragments,
  type ParsedQuestion,
  type QuestionDraft,
} from "./question-assembly.service.js";

const questionIntent = /\?|\b(assinale|marque|indique|explique|calcule|resolva|resolve|complete|identifique|responda|observe|leia|considere|analise|determine|escreva|cite|compare|descreva|classifique|escolha|implemente|implementar|desenvolva|construa|crie|projete|elabore|desenhe|faca|faça|qual|quais|quem|onde|quando|como|por que|o que|quanto|quantos|então|soma|seria de)\b/i;
const directQuestionStart = /^(qual|quais|quem|onde|quando|como|por que|o que|quanto|quantos)\b/i;
const supplementaryListHeader = /^\s*(observa(?:ções|coes)|instru(?:ções|coes)|orienta(?:ções|coes)|recomenda(?:ções|coes)|notas)\s*:?$/i;
const questionSupportHeader = /^\s*(?:texto(?:\s+de\s+apoio)?|texto-base)\s+(?:para|da)\s+(?:a\s+)?quest(?:ão|ao)\s*(?:n[º°o.]?\s*)?(\d{1,3})\s*:?\s*$/i;

function normalizeSequentialNumber(candidate: number, previous: number | null | undefined): number {
  if (previous !== null && previous !== undefined && candidate >= 100 && candidate % 100 === previous + 1) {
    return candidate % 100;
  }
  return candidate;
}

class QuestionParsingSession {
  private readonly questions: ParsedQuestion[] = [];
  private active: QuestionDraft | undefined;
  private insideSupplementaryList = false;
  private insideAdministrativeInstructions = false;
  /** Acabaram as orientações e nenhuma questão começou ainda. */
  private afterInstructions = false;
  /** A questão ativa é a 1 deduzida (o OCR perdeu o "1."); descartada se o "1" real aparecer. */
  private inferredFirst = false;

  addLine(line: string, page: number): void {
    if (/\bleia\s+atentamente\s+as\s+instru(?:ções|coes)\b/i.test(line)) {
      this.finishActive();
      this.insideAdministrativeInstructions = true;
      this.insideSupplementaryList = false;
      return;
    }

    const supportHeader = line.match(questionSupportHeader);
    if (supportHeader) {
      this.finishActive();
      this.insideAdministrativeInstructions = false;
      this.insideSupplementaryList = false;
      this.active = createQuestionDraft(Number(supportHeader[1]), line, page, false, true);
      return;
    }

    const classifiedLine = classifyQuestionLine(line);
    if (classifiedLine.kind === "explicit-label") {
      this.dropInferredFirst(classifiedLine.number);
      this.finishActive();
      this.insideAdministrativeInstructions = false;
      this.insideSupplementaryList = false;
      this.active = createQuestionDraft(classifiedLine.number, classifiedLine.text, page, true);
      return;
    }

    if (this.insideAdministrativeInstructions) return;

    if (supplementaryListHeader.test(line)) {
      this.insideSupplementaryList = true;
      if (this.active) appendQuestionLine(this.active, line, page);
      return;
    }

    if (this.insideSupplementaryList) {
      // Orientações da prova antes da primeira questão: a lista termina na linha em branco.
      // Sem isso, uma prova sem "Questão N" tinha todas as questões engolidas pela lista.
      if (!this.active && !line.trim()) {
        this.insideSupplementaryList = false;
        this.afterInstructions = this.questions.length === 0;
        return;
      }
      if (this.active) appendQuestionLine(this.active, line, page);
      return;
    }

    if (classifiedLine.kind === "standalone-number") {
      this.dropInferredFirst(classifiedLine.number);
      const previousNumber = this.active?.number ?? this.questions.at(-1)?.number;
      const candidateNumber = normalizeSequentialNumber(classifiedLine.number, previousNumber);
      // Ignore a numbered code/prose fragment unless it advances the question sequence.
      if (previousNumber !== null && previousNumber !== undefined && candidateNumber !== previousNumber + 1) {
        if (this.active) appendQuestionLine(this.active, line, page);
        return;
      }
      this.finishActive();
      const numberedLabel = previousNumber !== null && previousNumber !== undefined && candidateNumber === previousNumber + 1
        && (Boolean(this.active && (this.active.explicitLabel || this.active.numberedLabel || questionIntent.test(this.active.text)))
          || this.questions.at(-1)?.number === previousNumber);
      this.active = createQuestionDraft(candidateNumber, "", page, false, numberedLabel);
      return;
    }

    if (classifiedLine.kind === "numbered-prompt") {
      // A label must be followed by a word, not an equation fragment such as "2) 22x...".
      if (classifiedLine.startsWithWords) this.dropInferredFirst(classifiedLine.number);
      if (!classifiedLine.startsWithWords) {
        if (this.active) appendQuestionLine(this.active, line, page);
        return;
      }
      const previousNumber = this.active?.number ?? this.questions.at(-1)?.number;
      const candidateNumber = normalizeSequentialNumber(classifiedLine.number, previousNumber);
      if (previousNumber !== null && previousNumber !== undefined && candidateNumber !== previousNumber + 1) {
        if (this.active) appendQuestionLine(this.active, line, page);
        return;
      }
      this.finishActive();
      const numberedLabel = previousNumber !== null && previousNumber !== undefined && candidateNumber === previousNumber + 1
        && (Boolean(this.active && (this.active.explicitLabel || this.active.numberedLabel || questionIntent.test(this.active.text)))
          || this.questions.at(-1)?.number === previousNumber);
      this.active = createQuestionDraft(candidateNumber, classifiedLine.text, page, false, numberedLabel);
      return;
    }

    if (
      classifiedLine.kind === "direct-prompt"
      && (!this.active || (this.active.number === null && this.active.text.includes("?") && directQuestionStart.test(classifiedLine.text)))
    ) {
      this.finishActive();
      this.active = createQuestionDraft(null, classifiedLine.text, page, false);
      return;
    }

    if (!this.active && this.afterInstructions && line.trim() && questionIntent.test(line)) {
      // O OCR às vezes perde o "1." da primeira questão. O primeiro parágrafo com cara de enunciado
      // logo depois das orientações vira a questão 1; se a próxima for a 2, a sequência confirma.
      this.afterInstructions = false;
      this.active = createQuestionDraft(1, line.trim(), page, false);
      this.inferredFirst = true;
      return;
    }

    if (this.active) appendQuestionLine(this.active, line, page);
  }

  finish(): ParsedQuestion[] {
    this.finishActive();
    return mergeQuestionFragments(this.questions);
  }

  closeSection(): void {
    this.finishActive();
    this.insideSupplementaryList = false;
    this.insideAdministrativeInstructions = false;
  }

  private dropInferredFirst(number: number): void {
    if (this.inferredFirst && number === 1) this.active = undefined;
  }

  private finishActive(): void {
    this.afterInstructions = false;
    this.inferredFirst = false;
    if (!this.active) return;
    const question = finalizeQuestionDraft(this.active);
    if (question) this.questions.push(question);
    this.active = undefined;
  }
}

export { QuestionParsingSession };
