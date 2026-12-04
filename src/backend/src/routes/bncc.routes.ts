import { Router } from "express";
import { getDatabasePool, initializeDatabase } from "../services/database.service.js";
import { DocumentValidationError } from "../services/document-validation.service.js";

export const bnccRouter = Router();
bnccRouter.get("/", async (req, res) => {
  if (req.query.codes !== undefined) {
    if (typeof req.query.codes !== "string") throw new DocumentValidationError("Informe os códigos separados por vírgula.");
    const codes = [...new Set(req.query.codes.split(",").map(code => code.trim().toUpperCase()).filter(Boolean))];
    if (codes.length > 20 || codes.some(code => code.length > 100)) {
      throw new DocumentValidationError("Informe até 20 códigos de até 100 caracteres.");
    }
    await initializeDatabase();
    const { rows: skills } = await getDatabasePool().query(`
      SELECT code, description, stage, years, component, sheet, row_number AS "row"
      FROM extrator.bncc_skills WHERE code = ANY($1::text[])
      ORDER BY array_position($1::text[], code)
    `, [codes]);
    res.json({ skills });
    return;
  }
  const query = req.query.q;
  if (typeof query !== "string" || query.trim().length > 120) {
    throw new DocumentValidationError("Informe uma busca de até 120 caracteres.");
  }
  const term = query.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
  if (term.length < 2) {
    res.json({ skills: [] });
    return;
  }
  await initializeDatabase();
  const { rows: skills } = await getDatabasePool().query(`
    SELECT code, description, stage, years, component, sheet, row_number AS "row"
    FROM extrator.bncc_skills
    WHERE strpos(translate(lower(code || ' ' || description || ' ' || component),
      'áàãâäéèêëíìîïóòõôöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), $1) > 0
    ORDER BY (lower(code) = $1) DESC, (strpos(lower(code), $1) = 1) DESC, code
    LIMIT 20
  `, [term]);
  res.json({ skills });
});
