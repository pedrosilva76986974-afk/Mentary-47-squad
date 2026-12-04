import { useEffect, useState } from "react";
import type { Question, UploadResult } from "../types/review.js";

/**
 * The API has no endpoint to list documents, so this browser keeps a small index of the
 * documents it sent. Questions and review status always come from GET /documents/:id/review.
 */
export type DocumentEntry = {
  id: string;
  fileName: string;
  pages: number;
  method: UploadResult["method"];
  questionCount: number;
  approved: number;
  pending: number;
  rejected: number;
  importedAt: string;
  updatedAt: string;
};

const KEY = "mentary:documents:v1";
const EVENT = "mentary:documents";
const LIMIT = 50;

function read(): DocumentEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as DocumentEntry[]).filter((item) => item && typeof item.id === "string") : [];
  } catch {
    return [];
  }
}

function write(entries: DocumentEntry[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(0, LIMIT)));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // Storage may be blocked; the history is a convenience, not a source of truth.
  }
}

function counts(questions: Question[]) {
  return {
    approved: questions.filter((q) => q.status === "approved").length,
    pending: questions.filter((q) => q.status === "pending_review").length,
    rejected: questions.filter((q) => q.status === "rejected").length,
  };
}

export function recordDocument(result: UploadResult): void {
  const id = result.origin.id;
  if (!id) return;
  const entries = read();
  const now = new Date().toISOString();
  const previous = entries.find((entry) => entry.id === id);
  const entry: DocumentEntry = {
    id,
    fileName: result.origin.fileName,
    pages: result.pages,
    method: result.method,
    questionCount: result.questions.length,
    ...counts(result.questions),
    importedAt: previous?.importedAt ?? now,
    updatedAt: now,
  };
  write([entry, ...entries.filter((item) => item.id !== id)]);
}

export function forgetDocument(id: string): void {
  write(read().filter((entry) => entry.id !== id));
}

export function useDocumentHistory(): DocumentEntry[] {
  const [entries, setEntries] = useState(read);
  useEffect(() => {
    const update = () => setEntries(read());
    window.addEventListener(EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return entries;
}

export function methodLabel(method: UploadResult["method"]): string {
  if (method === "pdf-text") return "Texto do PDF";
  if (method === "hybrid") return "PDF + OCR";
  return "OCR";
}
