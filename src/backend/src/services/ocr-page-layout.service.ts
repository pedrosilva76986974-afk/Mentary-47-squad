import { classifyQuestionLine } from "./question-line-classifier.service.js";
import type { PositionedText } from "./question-regions.service.js";
import type { Region } from "./source-preview.service.js";

const figureMention = /\b(?:gr[aá]fico|tabela|figura|imagem|mapa|ilustra[çc][ãa]o|diagrama)\b/iu;
const readOrder = (a: PositionedText, b: PositionedText) => a.y - b.y || a.x - b.x;

export function mergedQuestionNumbers(lines: PositionedText[]): number[] {
  for (const line of lines) {
    if (line.width < .55) continue;
    const numbers = [...line.text.matchAll(/\bQuest[ãa]o\s+(\d{1,3})\s*[:.)-]/giu)].map(match => Number(match[1]));
    if (numbers.length === 2 && numbers[0] !== numbers[1]) return numbers;
  }
  return [];
}

function questionAnchors(lines: PositionedText[]) {
  return lines.filter(line => {
    const heading = classifyQuestionLine(line.text);
    return heading.kind === "explicit-label" && heading.number > 0 && Boolean(heading.text.trim());
  });
}

function columnSplit(anchors: PositionedText[]): number | undefined {
  for (const left of anchors) {
    const right = anchors.find(line => line.x - left.x > .28 && Math.abs(line.y - left.y) < .045
      && line.x - (left.x + left.width) > .018);
    if (right) return (left.x + left.width + right.x) / 2;
  }
}

function collectIllustrations(lines: PositionedText[], columnEnd: number, excluded: Set<PositionedText>): Region[] {
  const anchors = questionAnchors(lines);
  return anchors.flatMap((anchor, index) => {
    const end = anchors[index + 1]?.y ?? 1;
    const following = lines.filter(line => line.y >= anchor.y && line.y < end);
    const firstOption = following.findIndex(line => /^\s*(?:\(?A\s*[).:\]]|AJ\s*(?=\d))/i.test(line.text)
      && Math.abs(line.x - anchor.x) < .065);
    if (firstOption < 1 || !following.slice(firstOption + 1).some(line => /^\s*\(?B\s*[).:\]]/i.test(line.text)
      && Math.abs(line.x - anchor.x) < .065)) return [];
    const beforeOptions = following.slice(0, firstOption);
    const promptEnd = beforeOptions.map(line => /\?\s*$/u.test(line.text)).lastIndexOf(true);
    if (promptEnd < 0 || !beforeOptions.slice(0, promptEnd + 1).some(line => figureMention.test(line.text))) return [];
    const lastPrompt = beforeOptions[promptEnd]!;
    const y = lastPrompt.y + lastPrompt.height + .004;
    const bottom = following[firstOption]!.y - .005;
    if (bottom - y < .06) return [];
    for (let option = firstOption + 2; option < following.length - 1; option += 1) {
      const previous = following[option - 1]!;
      const current = following[option]!;
      const next = following[option + 1]!;
      if (/^B\s*[).:]/i.test(previous.text) && /^D\s*[).:]/i.test(next.text)
        && Math.abs(current.x - anchor.x) < .065) {
        current.text = current.text.replace(/^Cc\s*\)\s*(?=\d)/i, "C) ");
      }
    }
    for (const line of beforeOptions.slice(promptEnd + 1)) {
      if (line.y >= y && line.y + line.height <= bottom + .005) excluded.add(line);
    }
    const x = Math.max(0, anchor.x - .012);
    return [{ x, y, width: columnEnd - x, height: bottom - y }];
  });
}

export function organizeOcrPage(recognition: { text: string; lines: PositionedText[] }) {
  const lines = recognition.lines.map(line => ({ ...line })).sort(readOrder);
  const anchors = questionAnchors(lines);
  const split = columnSplit(anchors);
  const excluded = new Set<PositionedText>();
  if (split === undefined) {
    if (mergedQuestionNumbers(lines).length) return { text: recognition.text, split, illustrations: [] };
    const illustrations = collectIllustrations(lines, 1, excluded);
    return {
      text: excluded.size ? lines.filter(line => !excluded.has(line)).map(line => line.text).join("\n") : recognition.text,
      split, illustrations,
    };
  }

  const start = Math.min(...anchors.map(line => line.y)) - .005;
  const header = lines.filter(line => line.y < start);
  const body = lines.filter(line => line.y >= start);
  const left = body.filter(line => line.x < split && line.x + line.width <= split + .005);
  const right = body.filter(line => line.x >= split);
  const spanning = body.filter(line => !left.includes(line) && !right.includes(line));
  const illustrations = [...collectIllustrations(left, split, excluded), ...collectIllustrations(right, 1, excluded)];
  const text = [...header, ...left, ...right, ...spanning].filter(line => !excluded.has(line)).map(line => line.text).join("\n");
  return { text, split, illustrations };
}
