import { useEffect, useState } from "react";
import { errorText, getJson } from "./api.js";

export type Counts = { correct: number; incorrect: number; omitted: number; total: number; percentage: number; averageDurationMs: number | null };
export type Group = Counts & { id: string; prompt?: string; distribution?: Record<string, number>; answerKey?: string; discrimination?: number | null };
export type Application = { id: string; title: string; externalId: string; schoolId: string; classId: string; appliedAt: string; summary: Counts };
export type ApplicationDetail = Omit<Application, "summary"> & {
  results: { summary: Counts; students: Group[]; questions: Group[]; skills: Group[]; descriptors: Group[] };
};
type Page = { applications: Application[]; total: number; page: number; pageSize: number };

const MAX_PAGES = 10;
const MAX_DETAILS = 40;

export const formatDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Loads every imported application (bounded) and, optionally, their per-dimension results. */
export function useAssessmentData(withDetails: boolean) {
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [details, setDetails] = useState<ApplicationDetail[] | null>(null);
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setApplications(null);
    setDetails(null);
    setError("");
    (async () => {
      const all: Application[] = [];
      let total = 0;
      for (let page = 1; page <= MAX_PAGES; page++) {
        const data = await getJson<Page>(`/assessments?page=${page}`, controller.signal);
        all.push(...data.applications);
        total = data.total;
        if (all.length >= total || !data.applications.length) break;
      }
      if (controller.signal.aborted) return;
      setApplications(all);
      setTruncated(all.length < total);
      if (!withDetails) return;
      const subset = all.slice(0, MAX_DETAILS);
      const loaded = await Promise.all(subset.map((item) => getJson<ApplicationDetail>(`/assessments/${encodeURIComponent(item.id)}`, controller.signal)));
      if (!controller.signal.aborted) {
        setDetails(loaded);
        if (all.length > MAX_DETAILS) setTruncated(true);
      }
    })().catch((e: unknown) => {
      if (!controller.signal.aborted) setError(errorText(e, "Não foi possível consultar as avaliações."));
    });
    return () => controller.abort();
  }, [withDetails, attempt]);

  return { applications, details, error, truncated, retry: () => setAttempt((n) => n + 1) };
}

/** Sums correct/incorrect/omitted across applications for the same id and recomputes %. */
export function mergeGroups(groups: Group[]): Group[] {
  const map = new Map<string, Group>();
  for (const group of groups) {
    const current = map.get(group.id);
    if (!current) {
      map.set(group.id, { ...group });
      continue;
    }
    current.correct += group.correct;
    current.incorrect += group.incorrect;
    current.omitted += group.omitted;
    current.total += group.total;
  }
  return [...map.values()].map((group) => ({
    ...group,
    percentage: group.total ? (group.correct / group.total) * 100 : 0,
  }));
}

export function aggregate(applications: Pick<Application, "summary">[]): Counts {
  const sum = applications.reduce(
    (acc, item) => ({
      correct: acc.correct + item.summary.correct,
      incorrect: acc.incorrect + item.summary.incorrect,
      omitted: acc.omitted + item.summary.omitted,
      total: acc.total + item.summary.total,
    }),
    { correct: 0, incorrect: 0, omitted: 0, total: 0 },
  );
  return { ...sum, percentage: sum.total ? (sum.correct / sum.total) * 100 : 0, averageDurationMs: null };
}

/** Threshold below which a skill or descriptor is flagged as a learning gap. */
export const GAP_THRESHOLD = 60;

export function classKey(app: Pick<Application, "schoolId" | "classId">): string {
  return `${app.schoolId}::${app.classId}`;
}
