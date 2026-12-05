import { initializeDatabase, isDatabaseConfigured } from "./database.service.js";
import { listExtractions } from "./extraction-history.service.js";
import { excludeExtraction } from "./extraction-trash.service.js";
import { isDocumentProtected, removeStoredExtraction } from "./document-retention.service.js";
import { getReviewResult } from "./review-results.service.js";

type State = "active" | "deleted";
type Entry = Awaited<ReturnType<typeof listExtractions>>["extractions"][number];

/** Limite configurável; 0 desliga. */
function limitFrom(name: string, fallback: number): number {
  const value = process.env[name]?.trim() ? Number(process.env[name]) : fallback;
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} deve ser um inteiro maior ou igual a zero.`);
  return value;
}

async function allEntries(state: State): Promise<Entry[]> {
  const entries: Entry[] = [];
  for (let page = 1; ; page += 1) {
    const result = await listExtractions({ state, page: String(page), pageSize: "50" });
    entries.push(...result.extractions);
    if (page >= result.pages) return entries;
  }
}

/** Com o limite ultrapassado, tira o item mais antigo que não esteja protegido. */
async function rotate(
  state: State,
  limit: number,
  keepId: string,
  remove: (id: string) => Promise<boolean>,
): Promise<string | undefined> {
  if (!limit) return;
  const entries = await allEntries(state);
  if (entries.length <= limit) return;
  const age = (entry: Entry) => (state === "deleted" ? entry.deletedAt ?? "" : entry.processedAt);
  for (const entry of entries.sort((a, b) => age(a).localeCompare(age(b)))) {
    if (entry.id !== keepId && !(await isDocumentProtected(entry.id)) && (await remove(entry.id))) return entry.id;
  }
}

async function moveToTrash(id: string): Promise<boolean> {
  const review = await getReviewResult(id);
  if (!review) return false;
  const revisions = review.questions.map(({ id, revision }) => ({ id, revision }));
  return Boolean(await excludeExtraction(id, revisions));
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Chamada quando uma extração entra (ativa ou na lixeira): a mais antiga cede o lugar.
 * Questões publicadas no banco ou usadas em avaliações nunca são retiradas.
 */
export function enforceExtractionLimits(newId: string): Promise<{ trashed?: string; purged?: string }> {
  const run = queue.then(async () => {
    const activeLimit = limitFrom("MENTARY_MAX_EXTRACTIONS", 150);
    const trashLimit = limitFrom("MENTARY_MAX_TRASH", 30);
    if (isDatabaseConfigured()) await initializeDatabase();
    const trashed = await rotate("active", activeLimit, newId, moveToTrash);
    const purged = await rotate("deleted", trashLimit, trashed ?? newId, removeStoredExtraction);
    return { ...(trashed ? { trashed } : {}), ...(purged ? { purged } : {}) };
  });
  queue = run.catch(() => undefined);
  return run;
}
