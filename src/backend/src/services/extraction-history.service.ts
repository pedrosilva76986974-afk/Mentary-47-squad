import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getDatabasePool, initializeDatabase, isDatabaseConfigured } from "./database.service.js";
import { DocumentValidationError } from "./document-validation.service.js";

export function parseExtractionFilters(query: Record<string, unknown>) {
  const state = query.state ?? "active";
  if (state !== "active" && state !== "deleted")
    throw new DocumentValidationError("Selecione extrações ativas ou lixeira.");
  if (query.q !== undefined && (typeof query.q !== "string" || query.q.length > 200))
    throw new DocumentValidationError("A busca deve ter até 200 caracteres.");
  for (const key of ["page", "pageSize"] as const)
    if (query[key] !== undefined && typeof query[key] !== "string")
      throw new DocumentValidationError("Paginação inválida.");
  const page = query.page === undefined ? 1 : Number(query.page),
    pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 100000 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 50
  )
    throw new DocumentValidationError("Paginação inválida: use até 50 extrações por página.");
  const review = query.review ?? "all";
  if (review !== "all" && review !== "pending" && review !== "done")
    throw new DocumentValidationError("Situação inválida: use all, pending ou done.");
  return { state, q: ((query.q ?? "") as string).trim(), page, pageSize, review };
}
type ExtractionEntry = {
  id: string;
  fileName: string;
  processedAt: string;
  deletedAt: string | null;
  pages: number;
  method: string;
  questionCount: number;
  approved: number;
  pending: number;
  rejected: number;
  /** Quantas extrações (na mesma aba: ativas ou lixeira) têm este nome de arquivo, e qual é esta, da mais antiga (1) à mais recente. */
  copies?: number;
  copyNumber?: number;
};

export async function listExtractions(query: Record<string, unknown>) {
  const { state, q, page, pageSize, review: filter } = parseExtractionFilters(query);
  if (isDatabaseConfigured()) {
    await initializeDatabase();
    const client = await getDatabasePool().connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const where = `WHERE deleted_at IS ${state === "active" ? "NULL" : "NOT NULL"} AND (strpos(lower(coalesce(origin->>'fileName','')),lower($1))>0 OR strpos(document_id::text,lower($1))>0)${
        filter === "all"
          ? ""
          : ` AND ${filter === "pending" ? "" : "NOT "}EXISTS (SELECT 1 FROM extrator.review_questions pq WHERE pq.document_id=review_documents.document_id AND pq.status='pending_review')`
      }`;
      const total = Number(
        (await client.query(`SELECT count(*) FROM extrator.review_documents ${where}`, [q])).rows[0]
          .count,
      );
      const rows = await client.query(
        `WITH entries AS (SELECT * FROM extrator.review_documents ${where} ORDER BY processed_at DESC,document_id LIMIT $2 OFFSET $3)
        SELECT d.document_id AS id,coalesce(d.origin->>'fileName','Documento sem nome') AS "fileName",d.processed_at AS "processedAt",d.deleted_at AS "deletedAt",d.page_count AS pages,d.extraction_method AS method,
        counts.total AS "questionCount",counts.approved,counts.pending,counts.rejected,copies.copies,copies.copy_number AS "copyNumber" FROM entries d
        CROSS JOIN LATERAL(SELECT count(*)::int AS copies,count(*) FILTER(WHERE (s.processed_at,s.document_id)<=(d.processed_at,d.document_id))::int AS copy_number FROM extrator.review_documents s
          WHERE (s.deleted_at IS NULL)=(d.deleted_at IS NULL) AND coalesce(s.origin->>'fileName','')=coalesce(d.origin->>'fileName','')) copies
        CROSS JOIN LATERAL(SELECT count(*)::int AS total,count(*) FILTER(WHERE status='approved')::int AS approved,count(*) FILTER(WHERE status='pending_review')::int AS pending,count(*) FILTER(WHERE status='rejected')::int AS rejected FROM extrator.review_questions WHERE document_id=d.document_id) counts
        ORDER BY d.processed_at DESC,d.document_id`,
        [q, pageSize, (page - 1) * pageSize],
      );
      const pending = (
        await client.query(
          `SELECT count(*)::int AS questions,count(DISTINCT document_id)::int AS documents FROM extrator.review_questions
          WHERE status='pending_review' AND document_id IN (SELECT document_id FROM extrator.review_documents ${where})`,
          [q],
        )
      ).rows[0] as { questions: number; documents: number };
      await client.query("COMMIT");
      return {
        extractions: rows.rows.map((row) => ({
          ...row,
          processedAt: new Date(row.processedAt).toISOString(),
          deletedAt: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
        })) as ExtractionEntry[],
        total,
        page,
        pageSize,
        pages: Math.ceil(total / pageSize),
        pending,
        unavailableCount: 0,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  const directory =
    process.env.MENTARY_REVIEW_DIRECTORY ?? resolve(process.cwd(), "uploads", "reviews");
  let files: string[];
  try {
    files = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    files = [];
  }
  const entries: ExtractionEntry[] = [];
  let unavailableCount = 0;
  for (const file of files.filter((name) => /^[a-f\d-]{36}\.json$/i.test(name))) {
    try {
      const review = JSON.parse(await readFile(resolve(directory, file), "utf8"));
      if (
        !review ||
        review.documentId !== file.slice(0, -5) ||
        typeof review.origin?.fileName !== "string" ||
        !Number.isInteger(review.pages) ||
        review.pages < 1 ||
        !["pdf-text", "ocr", "hybrid"].includes(review.method) ||
        (review.deletedAt != null &&
          (typeof review.deletedAt !== "string" ||
            !Number.isFinite(Date.parse(review.deletedAt)))) ||
        !Number.isFinite(Date.parse(review.processedAt)) ||
        !Array.isArray(review.questions) ||
        review.questions.some(
          (item: unknown) =>
            !item ||
            typeof item !== "object" ||
            !("status" in item) ||
            !["approved", "pending_review", "rejected"].includes(String(item.status)),
        )
      ) {
        unavailableCount++;
        continue;
      }
      if (Boolean(review.deletedAt) !== (state === "deleted")) continue;
      if (
        q &&
        !`${review.origin.fileName} ${review.documentId}`
          .toLocaleLowerCase("pt-BR")
          .includes(q.toLocaleLowerCase("pt-BR"))
      )
        continue;
      const count = (status: string) =>
        review.questions.filter((question: { status: string }) => question.status === status)
          .length;
      if (filter !== "all" && (count("pending_review") > 0) !== (filter === "pending")) continue;
      entries.push({
        id: review.documentId,
        fileName: review.origin.fileName,
        processedAt: new Date(review.processedAt).toISOString(),
        deletedAt: review.deletedAt ?? null,
        pages: review.pages,
        method: review.method,
        questionCount: review.questions.length,
        approved: count("approved"),
        pending: count("pending_review"),
        rejected: count("rejected"),
      });
    } catch (error) {
      if (error instanceof SyntaxError) {
        unavailableCount++;
        continue;
      }
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  entries.sort((a, b) => b.processedAt.localeCompare(a.processedAt) || a.id.localeCompare(b.id));
  const sameName = new Map<string, ExtractionEntry[]>();
  for (const entry of entries) sameName.set(entry.fileName, [...(sameName.get(entry.fileName) ?? []), entry]);
  for (const group of sameName.values())
    group.forEach((entry, index) => Object.assign(entry, { copies: group.length, copyNumber: group.length - index }));
  return {
    extractions: entries.slice((page - 1) * pageSize, page * pageSize),
    total: entries.length,
    page,
    pageSize,
    pages: Math.ceil(entries.length / pageSize),
    pending: {
      questions: entries.reduce((sum, entry) => sum + entry.pending, 0),
      documents: entries.filter((entry) => entry.pending > 0).length,
    },
    unavailableCount,
  };
}
