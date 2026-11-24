import { useEffect, useState } from "react";
import type { StructureProgress } from "../types/review.js";
import { readApiResponse } from "../utils/api-response.js";

type Status = StructureProgress | null | undefined;

export function isStructuring(progress: Status): boolean {
  return progress?.status === "queued" || progress?.status === "running";
}

export function useQuestionStructure(documentId: string | undefined, initial: Status) {
  const [snapshot, setSnapshot] = useState<{
    documentId: string;
    progress: Status;
    disconnected: boolean;
  }>();
  const current = documentId && snapshot?.documentId === documentId ? snapshot : undefined;

  useEffect(() => {
    if (!documentId || (initial !== undefined && !isStructuring(initial))) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const url = `/documents/${encodeURIComponent(documentId)}/structure`;
    const poll = async () => {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        if (!response.ok && response.status !== 404) await readApiResponse(response);
        const progress = response.status === 404 ? null : await response.json() as StructureProgress | null;
        if (controller.signal.aborted) return;
        setSnapshot({ documentId, progress, disconnected: false });
        if (isStructuring(progress)) {
          const interval = progress?.currentQuestionId && progress.processed === 0 ? 200 : 400;
          timer = setTimeout(() => void poll(), interval);
        }
      } catch {
        if (controller.signal.aborted) return;
        setSnapshot(previous => ({
          documentId,
          progress: previous?.documentId === documentId ? previous.progress : initial,
          disconnected: true,
        }));
        timer = setTimeout(() => void poll(), 2000);
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [documentId, initial]);

  return {
    structure: current ? current.progress : initial,
    structureDisconnected: current?.disconnected ?? false,
  };
}
