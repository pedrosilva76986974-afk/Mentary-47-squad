import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { SAEB_SCALES } from "./saeb-scales.data.js";

let pool: Pool | undefined;
let initialization: Promise<void> | undefined;

function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function getDatabasePool(): Pool {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL não foi configurada.");
  pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    connectionTimeoutMillis: Number(process.env.DATABASE_CONNECTION_TIMEOUT_MS ?? 5_000),
    idleTimeoutMillis: 30_000,
    application_name: "mentary-backend",
  });
  if (!pool.listenerCount("error")) {
    // Sem isto, um reinício do PostgreSQL derruba a API inteira; o pool reconecta na próxima consulta.
    pool.on("error", (error) => console.error("Conexão com o PostgreSQL perdida; tentando de novo na próxima consulta.", error.message));
  }
  return pool;
}

async function initializeDatabase(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  initialization ??= (async () => {
    const connection = await getDatabasePool().connect();
    try {
      await connection.query("SELECT pg_advisory_lock(471701)");
      await connection.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      const migrationVersions = [
        "001_initial_postgres",
        "002_allow_duplicate_alternative_labels",
        "003_extrator_schema_and_mentary_export",
        "004_export_readiness",
        "005_local_question_bank",
        "006_unknown_source_page",
        "007_bank_integrity",
        "008_durable_jobs_and_assessments",
        "009_assessment_editing_and_settings",
        "010_extraction_trash",
        "011_bncc_mec_catalog",
        "012_school_registry",
        "013_saeb_scales",
        "014_recovery_plans",
        "015_student_assessment_submissions",
      ];
      for (const migrationVersion of migrationVersions) {
        const applied = await connection.query("SELECT version FROM schema_migrations WHERE version = $1", [migrationVersion]);
        if (applied.rowCount) continue;

        const migrationPath = resolve(dirname(fileURLToPath(import.meta.url)), `../../../../database/migrations/${migrationVersion}.sql`);
        const migration = await readFile(migrationPath, "utf8");
        await connection.query("BEGIN");
        try {
          await connection.query(migration);
          if (migrationVersion === "011_bncc_mec_catalog") {
            const data = await readFile(resolve(dirname(migrationPath), "../bncc-mec.json"), "utf8");
            await connection.query(`
              INSERT INTO extrator.bncc_skills (code, description, stage, years, component, sheet, row_number)
              SELECT code, description, stage, years, component, sheet, "row"
              FROM jsonb_to_recordset($1::jsonb) AS item(
                code text, description text, stage text, years text, component text, sheet text, "row" integer
              )
            `, [data]);
          }
          if (migrationVersion === "013_saeb_scales") {
            const rows = SAEB_SCALES.flatMap(({ id, levels }) => levels.flatMap(({ level, range, skills }) =>
              skills.map((description, position) => ({ scale: id, level, level_range: range, position, description }))));
            await connection.query(`
              INSERT INTO extrator.saeb_skills (scale, level, level_range, position, description)
              SELECT scale, level, level_range, position, description
              FROM jsonb_to_recordset($1::jsonb) AS item(scale text, level integer, level_range text, position integer, description text)
              ON CONFLICT DO NOTHING
            `, [JSON.stringify(rows)]);
          }
          await connection.query("INSERT INTO schema_migrations (version) VALUES ($1)", [migrationVersion]);
          await connection.query("COMMIT");
        } catch (error) {
          await connection.query("ROLLBACK");
          throw error;
        }
      }
    } finally {
      try {
        await connection.query("SELECT pg_advisory_unlock(471701)");
      } finally {
        connection.release();
      }
    }
  })();
  try {
    await initialization;
  } catch (error) {
    initialization = undefined;
    throw error;
  }
}

async function closeDatabase(): Promise<void> {
  if (!pool) return;
  const currentPool = pool;
  pool = undefined;
  initialization = undefined;
  await currentPool.end();
}

export { closeDatabase, getDatabasePool, initializeDatabase, isDatabaseConfigured };
