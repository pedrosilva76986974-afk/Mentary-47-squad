import { randomUUID } from "node:crypto";
import { getDatabasePool, isDatabaseConfigured } from "./database.service.js";
import { documentTransaction } from "./document-transaction.js";
import { getReviewResult } from "./review-results.service.js";
import { classifyPedagogy, classificationTargetMs } from "./ollama.service.js";
import { DocumentValidationError } from "./document-validation.service.js";
import type { ClassificationJob } from "./pedagogical-classification.service.js";
import { classificationIsStale } from "./pedagogical-classification.service.js";
import type { ParsedQuestion } from "./question-parser.service.js";
import { CLASSIFICATION_VERSION, classificationSnapshotHash, sameQuestionInput, singleSchoolYear } from "./pedagogical-fields.service.js";
import { pendingStructureTargets } from "./question-structure-progress.service.js";
import type { ReviewResult } from "./review-results.service.js";

type Source = NonNullable<ClassificationJob["source"]>;
const snapshotOf = (review: ReviewResult): Source => review.questions.map(q => ({ id: q.id, prompt: q.prompt ?? q.text, alternatives: q.alternatives, grade: q.pedagogy?.grade, discipline: q.pedagogy?.discipline }));

/** Mantém só as sugestões cujas questões não mudaram, já na posição atual de cada uma. */
function carriedSuggestions(previous: Source, suggestions: ClassificationJob["suggestions"], current: Source) {
  const before = new Map(previous.map(question => [question.id, question]));
  return suggestions.flatMap(suggestion => {
    const index = current.findIndex(question => question.id === suggestion.questionId);
    const old = before.get(suggestion.questionId);
    return index >= 0 && old && sameQuestionInput(old, current[index]!, suggestion) ? [{ ...suggestion, questionIndex: index }] : [];
  });
}

const workerOwner = randomUUID();
let working = false;
const database = () => documentTransaction.getStore()?.client ?? getDatabasePool();

export async function getDurableClassification(id: string): Promise<ClassificationJob | undefined> {
  const result = await database().query("SELECT job, attempts FROM extrator.classification_jobs WHERE document_id=$1", [id]);
  if (!result.rows[0]) return undefined;
  return { ...result.rows[0].job, attempts: result.rows[0].attempts };
}

export async function startDurableClassification(id: string, requestedGrade?: string, force = false): Promise<ClassificationJob | undefined> {
  const review = await getReviewResult(id);
  if (!review) return undefined;
  if (!review.questions.length) throw new DocumentValidationError("Nenhuma questão identificada para analisar.");
  const existing = await getDurableClassification(id);
  if (existing && ["queued", "running"].includes(existing.status)) return existing;
  const unchanged = existing && !(await classificationIsStale(id, existing));
  const examGrade = requestedGrade ?? existing?.examGrade ?? "";
  // Mesmas configurações: aproveita as questões já classificadas que não mudaram.
  // Depois de uma falha ou cancelamento, "Classificar novamente" continua de onde parou.
  if (force && existing && ["failed", "cancelled"].includes(existing.status)) force = false;
  const sameSettings = !force && existing !== undefined && examGrade === (existing.examGrade ?? "") && existing.version === CLASSIFICATION_VERSION && existing.model === process.env.OLLAMA_MODEL;
  if (sameSettings && unchanged && existing.status === "completed") return existing;
  if (!process.env.OLLAMA_MODEL) throw new DocumentValidationError("Configure OLLAMA_MODEL para analisar as questões.");
  await database().query("SELECT pg_advisory_xact_lock(471704)");
  const count = await database().query("SELECT count(*)::int AS total FROM extrator.classification_jobs WHERE state IN ('queued','running')");
  if (count.rows[0].total >= 20) throw new DocumentValidationError("Fila de análise cheia. Tente novamente mais tarde.");
  const source = unchanged && existing.source ? existing.source : snapshotOf(review);
  const sourceHash = classificationSnapshotHash(source);
  const suggestions = sameSettings && existing.source ? carriedSuggestions(existing.source, existing.suggestions, source) : [];
  const job: ClassificationJob = { version: CLASSIFICATION_VERSION, documentId: id, source, sourceHash, model: process.env.OLLAMA_MODEL, status: "queued", updatedAt: new Date().toISOString(), owner: workerOwner, examGrade,
    suggestions, nextIndex: suggestions.length, structureSynced: !pendingStructureTargets(id) };
  await database().query(`INSERT INTO extrator.classification_jobs(document_id,job,state) VALUES($1,$2,'queued')
    ON CONFLICT(document_id) DO UPDATE SET job=EXCLUDED.job,state='queued',cancel_requested=false,owner=NULL,lease_until=NULL,updated_at=now()`, [id, JSON.stringify(job)]);
  return job;
}

export async function cancelDurableClassification(id: string): Promise<ClassificationJob | undefined> {
  await database().query(`UPDATE extrator.classification_jobs SET cancel_requested=true,state='cancelled',updated_at=now(),
    job=job || jsonb_build_object('status','cancelled','error','Análise cancelada pelo usuário.','updatedAt',now())
    WHERE document_id=$1 AND state IN ('queued','running')`, [id]);
  return getDurableClassification(id);
}

export async function durableClassificationIsActive(id: string): Promise<boolean> {
  const result = await database().query("SELECT 1 FROM extrator.classification_jobs WHERE document_id=$1 AND (state IN ('queued','running') OR lease_until > now())", [id]);
  return Boolean(result.rowCount);
}

export async function removeDurableClassification(id: string): Promise<void> {
  await database().query("DELETE FROM extrator.classification_jobs WHERE document_id=$1 AND state NOT IN ('queued','running') AND (lease_until IS NULL OR lease_until <= now())", [id]);
}

/** One PostgreSQL session lock limits the entire cluster to one model request. */
export async function runDurableClassificationWorker(): Promise<void> {
  if (working || !isDatabaseConfigured()) return;
  working = true;
  const client = await getDatabasePool().connect().catch(error => { working = false; throw error; });
  let acquired = false;
  try {
    acquired = (await client.query("SELECT pg_try_advisory_lock(471703) AS acquired")).rows[0].acquired;
    if (!acquired) return;
    const claimed = await client.query(`UPDATE extrator.classification_jobs SET state='running', owner=$1,
      lease_until=now()+interval '60 seconds', attempts=attempts+1,updated_at=now(),
      job=job || jsonb_build_object('status','running','owner',$1::text,'updatedAt',now())
      WHERE document_id=(SELECT document_id FROM extrator.classification_jobs
        WHERE NOT cancel_requested AND (state='queued' OR (state='running' AND lease_until < now()))
        ORDER BY updated_at LIMIT 1) RETURNING job`, [workerOwner]);
    const job = claimed.rows[0]?.job as ClassificationJob | undefined;
    if (!job) return;
    const cancellation = new AbortController();
    let checking = false;
    const heartbeat = setInterval(() => {
      if (checking) return;
      checking = true;
      void client.query(`UPDATE extrator.classification_jobs SET lease_until=now()+interval '60 seconds'
        WHERE document_id=$1 AND owner=$2 AND NOT cancel_requested AND state='running' RETURNING document_id`, [job.documentId, workerOwner])
        .then(result => { if (!result.rowCount) cancellation.abort(); })
        .catch(() => cancellation.abort()).finally(() => { checking = false; });
    }, 1000);
    heartbeat.unref();
    const persist = async () => {
      job.updatedAt = new Date().toISOString();
      const updated = await client.query(`UPDATE extrator.classification_jobs SET job=$3,state=$4,updated_at=now()
        WHERE document_id=$1 AND owner=$2 AND NOT cancel_requested RETURNING document_id`, [job.documentId, workerOwner, JSON.stringify(job), job.status]);
      if (!updated.rowCount) cancellation.abort();
    };
    try {
      // Use the recorded input, preserving confirmed partial results after a crash.
      if (!job.source?.length) throw new Error("Entrada da classificação ausente. Inicie uma nova análise.");
      for (;;) {
        cancellation.signal.throwIfAborted();
        // Enquanto a organização roda, segue o texto atual e deixa por último o que ela ainda vai analisar.
        const targets = pendingStructureTargets(job.documentId);
        let waiting = new Set<string>();
        if (targets || job.structureSynced === false) {
          const review = await getReviewResult(job.documentId);
          if (!review) throw new Error("Revisão não encontrada.");
          const current = snapshotOf(review);
          if (classificationSnapshotHash(current) !== job.sourceHash) {
            job.suggestions = carriedSuggestions(job.source, job.suggestions, current);
            job.source = current;
            job.sourceHash = classificationSnapshotHash(current);
          }
          job.structureSynced = !targets;
          waiting = new Set(targets ? review.questions.filter(question => targets.questionIds.has(question.id)
            || (question.pageStart !== null && targets.pages.has(question.pageStart))).map(question => question.id) : []);
        }
        const classified = new Set(job.suggestions.map(suggestion => suggestion.questionId));
        const offset = job.source.findIndex(question => !classified.has(question.id) && !waiting.has(question.id));
        if (offset < 0) {
          if (!targets) break;
          await persist();
          // Só restam questões em organização: dá a vez a outra prova na fila, ou espera um pouco.
          const others = await client.query("SELECT 1 FROM extrator.classification_jobs WHERE state='queued' AND document_id<>$1 LIMIT 1", [job.documentId]);
          if (others.rowCount) { job.status = "queued"; await persist(); return; }
          await new Promise(resolve => setTimeout(resolve, 1500));
          continue;
        }
        const question = job.source[offset]!;
        const started = performance.now();
        const input = [{ ...question, alternatives: question.alternatives as ParsedQuestion["alternatives"], text: question.prompt, number: null, pageStart: null, pageEnd: null, confidence: "high" as const, pedagogy: { grade: singleSchoolYear(question.grade) || job.examGrade, discipline: question.discipline } }];
        let suggestions;
        try {
          suggestions = await classifyPedagogy(input, cancellation.signal);
        } catch (error) {
          // Tempo esgotado (Ollama carregando o modelo, computador saindo da suspensão): tenta mais uma vez.
          if (cancellation.signal.aborted || !(error instanceof Error) || error.name !== "TimeoutError") throw error;
          suggestions = await classifyPedagogy(input, cancellation.signal);
        }
        cancellation.signal.throwIfAborted();
        const processingMs = Math.round(performance.now() - started);
        for (const suggestion of suggestions) job.suggestions.push({ ...suggestion, questionIndex: offset, questionId: question.id, processingMs, targetMs: classificationTargetMs(), targetMet: processingMs <= classificationTargetMs() });
        job.nextIndex = job.suggestions.length;
        await persist();
        cancellation.signal.throwIfAborted();
      }
      job.status = "completed";
      delete job.error;
      await persist();
    } catch (error) {
      if (!cancellation.signal.aborted) {
        job.status = "failed";
        job.error = error instanceof Error ? error.message : "Falha na classificação pedagógica.";
        await persist();
      }
    } finally {
      clearInterval(heartbeat);
      await client.query("UPDATE extrator.classification_jobs SET lease_until=NULL WHERE document_id=$1 AND owner=$2", [job.documentId, workerOwner]);
    }
  } finally {
    try { if (acquired) await client.query("SELECT pg_advisory_unlock(471703)"); }
    finally { client.release(); working = false; }
  }
}
