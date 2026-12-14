import { Router } from "express";
import { DocumentValidationError } from "../services/document-validation.service.js";
import { createRecoveryPlan, listRecoveryPlans, reviewRecoveryPlan } from "../services/recovery-plan.service.js";

export const recoveryPlansRouter = Router();

recoveryPlansRouter.get("/", async (req, res, next) => {
  try {
    const filters: Record<string, string> = {};
    for (const key of ["schoolId", "classId", "status"]) {
      const value = req.query[key];
      if (value !== undefined && typeof value !== "string") throw new DocumentValidationError("Filtro inválido.");
      if (value) filters[key] = value;
    }
    res.json(await listRecoveryPlans(filters));
  } catch (error) {
    next(error);
  }
});

recoveryPlansRouter.post("/", async (req, res, next) => {
  const cancellation = new AbortController();
  res.on("close", () => !res.writableEnded && cancellation.abort());
  try {
    res.status(201).json(await createRecoveryPlan(req.body, cancellation.signal));
  } catch (error) {
    if (cancellation.signal.aborted) return;
    next(error);
  }
});

recoveryPlansRouter.patch("/:id", async (req, res, next) => {
  try {
    const plan = await reviewRecoveryPlan(String(req.params.id), req.body);
    if (!plan) {
      res.status(404).json({ error: "Plano não encontrado." });
      return;
    }
    res.json(plan);
  } catch (error) {
    next(error);
  }
});
