import { createHash } from "node:crypto";
import { getDatabasePool, isDatabaseConfigured } from "./database.service.js";
import {
  AssessmentConflictError,
  getAssessment,
  validateAssessment,
  processAssessment,
  type AssessmentInput,
} from "./assessment.service.js";
import { DocumentValidationError } from "./document-validation.service.js";

function requireDatabase() {
  if (!isDatabaseConfigured())
    throw new DocumentValidationError("Configure o PostgreSQL para armazenar avaliações.");
}
function validSchool(schoolId: string) {
  if (!schoolId.trim() || schoolId.length > 200)
    throw new DocumentValidationError("Informe a escola com até 200 caracteres.");
}

export type DashboardConfig = {
  criticalThreshold: number;
  attentionThreshold: number;
  minimumResponses: number;
  omissionThreshold: number;
  rareAlternativeThreshold: number;
};
export const defaultDashboardConfig: DashboardConfig = {
  criticalThreshold: 40,
  attentionThreshold: 60,
  minimumResponses: 5,
  omissionThreshold: 30,
  rareAlternativeThreshold: 5,
};
export function validateDashboardConfig(value: unknown): DashboardConfig {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new DocumentValidationError("Configuração inválida.");
  const config = value as Record<string, unknown>;
  for (const key of Object.keys(defaultDashboardConfig))
    if (
      !Number.isInteger(config[key]) ||
      Number(config[key]) < 0 ||
      Number(config[key]) > (key === "minimumResponses" ? 10000 : 100)
    )
      throw new DocumentValidationError(
        "Use valores inteiros entre 0 e 100 para percentuais e até 10.000 para observações.",
      );
  if (
    Number(config.minimumResponses) < 1 ||
    Number(config.criticalThreshold) > Number(config.attentionThreshold)
  )
    throw new DocumentValidationError(
      "O mínimo de observações deve ser positivo e o limite crítico não pode superar o limite de atenção.",
    );
  return Object.fromEntries(
    Object.keys(defaultDashboardConfig).map((key) => [key, config[key]]),
  ) as DashboardConfig;
}
export async function getDashboardConfig(schoolId: string) {
  requireDatabase();
  validSchool(schoolId);
  const row = (
    await getDatabasePool().query(
      "SELECT config,revision FROM avaliacoes.configuracoes_dashboard WHERE school_id=$1",
      [schoolId],
    )
  ).rows[0];
  return row ?? { config: defaultDashboardConfig, revision: 0 };
}
export async function saveDashboardConfig(
  schoolId: string,
  value: unknown,
  expectedRevision: unknown,
) {
  requireDatabase();
  validSchool(schoolId);
  const config = validateDashboardConfig(value);
  if (!Number.isInteger(expectedRevision) || Number(expectedRevision) < 0)
    throw new DocumentValidationError("Informe a versão da configuração.");
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,471705))", [schoolId]);
    const old = (
      await client.query(
        "SELECT revision FROM avaliacoes.configuracoes_dashboard WHERE school_id=$1",
        [schoolId],
      )
    ).rows[0];
    if (Number(expectedRevision) !== (old?.revision ?? 0))
      throw new AssessmentConflictError(
        "As configurações foram alteradas em outra sessão. Recarregue antes de conciliar.",
      );
    const revision = Number(expectedRevision) + 1;
    await client.query(
      `INSERT INTO avaliacoes.configuracoes_dashboard(school_id,config,revision) VALUES($1,$2,$3)
      ON CONFLICT(school_id) DO UPDATE SET config=EXCLUDED.config,revision=EXCLUDED.revision,updated_at=now()`,
      [schoolId, JSON.stringify(config), revision],
    );
    await client.query("COMMIT");
    return { config, revision };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getEditableAssessment(id: string) {
  if (!(await getAssessment(id))) return undefined;
  const row = (
    await getDatabasePool().query(
      "SELECT payload,revision FROM avaliacoes.aplicacoes WHERE id=$1",
      [id],
    )
  ).rows[0];
  return row;
}
export async function editAssessment(
  id: string,
  value: unknown,
  expectedRevision: unknown,
  reason: unknown,
) {
  if (!(await getAssessment(id))) return undefined;
  const input = validateAssessment(value);
  if (!Number.isInteger(expectedRevision) || Number(expectedRevision) < 1)
    throw new DocumentValidationError("Informe a versão da avaliação.");
  if (typeof reason !== "string" || !reason.trim() || reason.length > 500)
    throw new DocumentValidationError("Informe o motivo da edição, com até 500 caracteres.");
  const results = processAssessment(input);
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const old = (
      await client.query("SELECT * FROM avaliacoes.aplicacoes WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (!old) {
      await client.query("COMMIT");
      return undefined;
    }
    if (old.revision !== expectedRevision)
      throw new AssessmentConflictError(
        "Esta avaliação mudou em outra sessão. Suas edições foram mantidas; recarregue a versão atual antes de conciliá-las.",
      );
    if (old.external_id !== input.externalId)
      throw new DocumentValidationError("O identificador da aplicação não pode ser alterado.");
    await client.query(
      `INSERT INTO avaliacoes.revisoes(application_id,revision,payload,results,reason,created_at)
      VALUES($1,$2,$3,$4,'Versão anterior preservada',$5) ON CONFLICT DO NOTHING`,
      [id, old.revision, JSON.stringify(old.payload), JSON.stringify(old.results), old.updated_at],
    );
    const revision = old.revision + 1;
    await client.query(
      `UPDATE avaliacoes.aplicacoes SET school_id=$2,class_id=$3,applied_at=$4,title=$5,payload=$6,results=$7,revision=$8,updated_at=now() WHERE id=$1`,
      [
        id,
        input.schoolId,
        input.classId,
        input.appliedAt,
        input.title,
        JSON.stringify(input),
        JSON.stringify(results),
        revision,
      ],
    );
    await client.query(
      "INSERT INTO avaliacoes.revisoes(application_id,revision,payload,results,reason) VALUES($1,$2,$3,$4,$5)",
      [id, revision, JSON.stringify(input), JSON.stringify(results), reason.trim()],
    );
    await client.query("COMMIT");
    return { id, revision, results };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export async function getAssessmentRevisions(id: string) {
  if (!(await getAssessment(id))) return undefined;
  const rows = await getDatabasePool().query(
    `SELECT revision,reason,created_at AS "createdAt",results->'summary' AS summary FROM avaliacoes.revisoes WHERE application_id=$1
    UNION ALL SELECT revision,'Cadastro inicial',created_at,results->'summary' FROM avaliacoes.aplicacoes a WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM avaliacoes.revisoes r WHERE r.application_id=a.id AND r.revision=a.revision)
    ORDER BY revision DESC LIMIT 100`,
    [id],
  );
  return { revisions: rows.rows };
}
export function assessmentQuestionSet(input: AssessmentInput): string {
  const content = input.questions
    .map((q) => ({
      id: q.id,
      prompt: q.prompt.trim(),
      answerKey: q.answerKey,
      alternatives: q.alternatives
        .map((a) => ({ label: a.label, text: a.text.trim() }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}
export async function getAssessmentTimeline(id: string) {
  const current = await getAssessment(id);
  if (!current) return undefined;
  const rows = (
    await getDatabasePool().query(
      `SELECT id,title,applied_at::text AS "appliedAt",results->'summary' AS summary,payload FROM avaliacoes.aplicacoes WHERE school_id=$1 AND class_id=$2 ORDER BY applied_at DESC,created_at DESC,id DESC LIMIT 201`,
      [current.schoolId, current.classId],
    )
  ).rows;
  const anchor = (
    await getDatabasePool().query("SELECT payload FROM avaliacoes.aplicacoes WHERE id=$1", [id])
  ).rows[0];
  return {
    questionSet: assessmentQuestionSet(anchor.payload),
    limit: 200,
    truncated: rows.length > 200,
    applications: rows
      .slice(0, 200)
      .reverse()
      .map((row) => ({
        id: row.id,
        title: row.title,
        appliedAt: row.appliedAt,
        summary: row.summary,
        questionSet: assessmentQuestionSet(row.payload),
      })),
  };
}
