import { Router } from "express";
import { saebLevels, saebScaleId } from "../services/saeb.service.js";

const router = Router();
router.get("/", async (req, res) => {
  const { discipline, grade } = req.query;
  if (typeof discipline !== "string" && typeof grade !== "string") {
    res.json({ levels: await saebLevels() });
    return;
  }
  const scale = saebScaleId(String(discipline ?? ""), String(grade ?? ""));
  res.json({ levels: scale ? await saebLevels(scale) : [] });
});

export { router as saebRouter };
