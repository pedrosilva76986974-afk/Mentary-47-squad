import { Router } from "express";
import {
  receiveAssessment,
  listAssessments,
  getAssessment,
} from "../services/assessment.service.js";
import { DocumentValidationError } from "../services/document-validation.service.js";
import { getStudentAssessment, submitStudentAssessment } from "../services/student-assessment.service.js";
import {
  getDashboardConfig,
  saveDashboardConfig,
  getEditableAssessment,
  editAssessment,
  getAssessmentRevisions,
  getAssessmentTimeline,
} from "../services/assessment-management.service.js";
export const assessmentsRouter = Router();
assessmentsRouter.get("/settings/:schoolId", async (req, res, next) => {
  try {
    res.json(await getDashboardConfig(String(req.params.schoolId)));
  } catch (error) {
    next(error);
  }
});
assessmentsRouter.put("/settings/:schoolId", async (req, res, next) => {
  try {
    res.json(
      await saveDashboardConfig(
        String(req.params.schoolId),
        req.body?.config,
        req.body?.expectedRevision,
      ),
    );
  } catch (error) {
    next(error);
  }
});
assessmentsRouter.get("/:id/edit", async (req, res, next) => {
  try {
    const value = await getEditableAssessment(String(req.params.id));
    if (!value) {
      res.status(404).json({ error: "Aplicação não encontrada." });
      return;
    }
    res.json(value);
  } catch (error) {
    next(error);
  }
});
assessmentsRouter.put("/:id", async (req, res, next) => {
  try {
    const value = await editAssessment(
      String(req.params.id),
      req.body?.payload,
      req.body?.expectedRevision,
      req.body?.reason,
    );
    if (!value) {
      res.status(404).json({ error: "Aplicação não encontrada." });
      return;
    }
    res.json(value);
  } catch (error) {
    next(error);
  }
});
assessmentsRouter.get("/:id/revisions", async (req, res, next) => {
  try {
    const value = await getAssessmentRevisions(String(req.params.id));
    if (!value) {
      res.status(404).json({ error: "Aplicação não encontrada." });
      return;
    }
    res.json(value);
  } catch (error) {
    next(error);
  }
});
assessmentsRouter.get("/:id/history", async (req, res, next) => {
  try {
    const value = await getAssessmentTimeline(String(req.params.id));
    if (!value) {
      res.status(404).json({ error: "Aplicação não encontrada." });
      return;
    }
    res.json(value);
  } catch (error) {
    next(error);
  }
});
assessmentsRouter.post("/", async (req, res, next) => {
  try {
    const result = await receiveAssessment(req.body);
    res.status(result.created ? 201 : 200).json(result);
  } catch (error) {
    next(error);
  }
});
assessmentsRouter.get("/:id/student", async (req, res, next) => {
  try {
    const result = await getStudentAssessment(String(req.params.id), req.query.studentId);
    if (!result) {
      res.status(404).json({ error: "Avaliação ou estudante não encontrado." });
      return;
    }
    res.json(result);
  } catch (error) { next(error); }
});
assessmentsRouter.post("/:id/student", async (req, res, next) => {
  try {
    const result = await submitStudentAssessment(String(req.params.id), req.body?.studentId, req.body?.answers);
    if (!result) {
      res.status(404).json({ error: "Avaliação ou estudante não encontrado." });
      return;
    }
    res.json(result);
  } catch (error) { next(error); }
});
assessmentsRouter.get("/", async (req, res, next) => {
  try {
    const filters: Record<string, string> = {};
    for (const key of ["schoolId", "classId", "from", "to", "page"]) {
      const value = req.query[key];
      if (value !== undefined && (typeof value !== "string" || value.length > 200))
        throw new DocumentValidationError("Filtro de avaliação inválido.");
      if (typeof value === "string") filters[key] = value;
    }
    res.json(await listAssessments(filters));
  } catch (error) {
    next(error);
  }
});
assessmentsRouter.get("/:id", async (req, res, next) => {
  try {
    const result = await getAssessment(String(req.params.id));
    if (!result) {
      res.status(404).json({ error: "Aplicação não encontrada." });
      return;
    }
    res.json(result);
  } catch (error) {
    next(error);
  }
});
