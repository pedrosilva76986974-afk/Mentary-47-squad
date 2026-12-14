import type { Question } from "../types/review.js";
import type { SourceRegion } from "./source-editing.js";

export type QuestionIllustration = {
  documentId: string;
  page: number;
  region: SourceRegion;
};

export type IllustrationSource = {
  documentId: string;
  visualReferences?: Question["visualReferences"];
};

export function questionIllustrations(sources: readonly IllustrationSource[]): QuestionIllustration[] {
  for (const { documentId, visualReferences } of sources) {
    const figures = visualReferences?.flatMap(({ page, region, association, extractionWarning }) =>
      region && association !== "unconfirmed" && !extractionWarning
        ? [{ documentId, page, region: { ...region } }]
        : [],
    );
    if (figures?.length) return figures;
  }
  return [];
}

export function illustrationUrl({ documentId, page, region }: QuestionIllustration): string {
  const { x, y, width, height } = region;
  const params = new URLSearchParams({
    page: String(page), x: String(x), y: String(y), width: String(width), height: String(height),
  });
  return `/documents/${encodeURIComponent(documentId)}/preview?${params}`;
}
