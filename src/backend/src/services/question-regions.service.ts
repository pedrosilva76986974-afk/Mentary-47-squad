import type { Region } from "./source-preview.service.js";
import { classifyQuestionLine } from "./question-line-classifier.service.js";
export type PositionedText = { text: string; x: number; y: number; width: number; height: number };
export type QuestionRegion = { page: number; number: number; text: string; region: Region };
export function locateQuestionRegions(lines: PositionedText[], page: number, columnSplit?: number): QuestionRegion[] {
  const anchors = lines.flatMap(line => {
    const match = line.text.trim().match(/^(?:Quest(?:ão|ao)\s*(?:n[º°o.]?\s*)?)?(\d{1,3})\s*[).:-]\s*(.*)/i);
    if (match && Number(match[1]) > 0 && match[2]?.trim()) {
      return [{ ...line, number: Number(match[1]), text: match[2].trim() }];
    }
    const heading = classifyQuestionLine(line.text);
    return heading.kind === "explicit-label" && heading.number > 0
      ? [{ ...line, number: heading.number, text: heading.text.trim() }]
      : [];
  });
  const columns = columnSplit !== undefined || (anchors.some(a => a.x >= .48) && anchors.some(a => a.x < .3));
  const split = columnSplit ?? .5;
  const rightStart = columnSplit ?? .48;
  return anchors.flatMap(anchor => {
    const right = columns && anchor.x >= rightStart;
    const next = anchors.filter(other => other.y > anchor.y + .005 && (!columns || (other.x >= rightStart) === right)).sort((a,b) => a.y-b.y)[0];
    const y = Math.max(0, anchor.y - .012);
    const below = (limit: number) => lines.filter(line =>
      line.y > anchor.y + .003 && line.y < Math.min(limit, next?.y ?? 1)
      && (!columns || (line.x >= rightStart) === right) && line.x >= anchor.x - .025
      && Math.abs(line.x - anchor.x) <= .12,
    ).sort((a, b) => a.y - b.y || a.x - b.x)[0]?.text.trim();
    // Questões que começam por uma imagem têm o primeiro texto mais abaixo do título.
    const text = anchor.text || below(anchor.y + .045) || below(1);
    if (!text) return [];
    return [{ page, number: anchor.number, text,
      region: { x: right ? split : 0, y, width: columns ? (right ? 1 - split : split) : 1, height: Math.max(.01, (next ? next.y - .012 : 1) - y) } }];
  });
}
export function regionMatchesQuestion(region: QuestionRegion, question: { number: number | null; prompt?: string; text?: string }): boolean {
  const normalize = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const head = normalize(region.text).slice(0, 30);
  return question.number === region.number && head.length >= 5 && normalize(question.prompt ?? question.text ?? "").includes(head);
}
