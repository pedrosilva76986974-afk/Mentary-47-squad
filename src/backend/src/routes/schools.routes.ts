import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { getDatabasePool, initializeDatabase, isDatabaseConfigured } from "../services/database.service.js";
import { DocumentValidationError } from "../services/document-validation.service.js";

export const schoolsRouter = Router();

// Nomes de tabela e coluna vêm somente desta lista, nunca da requisição.
const levels = {
  schools: { table: "cadastro.escolas", parent: null, label: "Escola" },
  classes: { table: "cadastro.turmas", parent: "school_id", label: "Turma" },
  students: { table: "cadastro.alunos", parent: "class_id", label: "Aluno" },
} as const;

async function database() {
  if (!isDatabaseConfigured()) throw new DocumentValidationError("Configure DATABASE_URL para usar o cadastro de escolas.");
  await initializeDatabase();
  return getDatabasePool();
}
function uuid(value: unknown): string {
  if (typeof value !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value))
    throw new DocumentValidationError("Identificador inválido.");
  return value;
}
function name(req: Request): string {
  const value = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!value || value.length > 200) throw new DocumentValidationError("Informe um nome com até 200 caracteres.");
  return value;
}
async function write(res: Response, label: string, query: () => Promise<void>) {
  try {
    await query();
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "23505") throw new DocumentValidationError(`${label} já cadastrada com esse nome.`);
    if (code === "23503") {
      res.status(404).json({ error: "O cadastro superior não existe mais. Atualize a página." });
      return;
    }
    throw error;
  }
}

schoolsRouter.get("/", async (_req, res) => {
  const db = await database();
  const { rows: schools } = await db.query(`
    SELECT e.id, e.name, COALESCE((
      SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'students', COALESCE((
        SELECT json_agg(json_build_object('id', a.id, 'name', a.name) ORDER BY lower(a.name), a.id)
        FROM cadastro.alunos a WHERE a.class_id = t.id), '[]'::json)) ORDER BY lower(t.name))
      FROM cadastro.turmas t WHERE t.school_id = e.id), '[]'::json) AS classes
    FROM cadastro.escolas e ORDER BY lower(e.name)
  `);
  res.json({ schools });
});

for (const [path, level] of Object.entries(levels)) {
  schoolsRouter.post(level.parent ? `/${path}/:parentId` : "/", async (req, res) => {
    const values = [randomUUID(), name(req), ...(level.parent ? [uuid((req.params as Record<string, string>).parentId)] : [])];
    const db = await database();
    await write(res, level.label, async () => {
      await db.query(
        `INSERT INTO ${level.table} (id, name${level.parent ? `, ${level.parent}` : ""}) VALUES ($1, $2${level.parent ? ", $3" : ""})`,
        values,
      );
      res.status(201).json({ id: values[0], name: values[1] });
    });
  });
  schoolsRouter.patch(`/${path}/item/:id`, async (req, res) => {
    const values = [uuid(req.params.id), name(req)];
    const db = await database();
    await write(res, level.label, async () => {
      const result = await db.query(`UPDATE ${level.table} SET name = $2 WHERE id = $1`, values);
      if (!result.rowCount) res.status(404).json({ error: "Cadastro não encontrado." });
      else res.json({ id: values[0], name: values[1] });
    });
  });
  schoolsRouter.delete(`/${path}/item/:id`, async (req, res) => {
    const id = uuid(req.params.id);
    const result = await (await database()).query(`DELETE FROM ${level.table} WHERE id = $1`, [id]);
    if (!result.rowCount) res.status(404).json({ error: "Cadastro não encontrado." });
    else res.status(204).end();
  });
}
