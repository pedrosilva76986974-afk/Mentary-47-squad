import { useEffect, useState } from "react";
import type { DashboardConfig } from "../types/assessment.js";
import { defaultDashboardConfig, validDashboardConfig } from "../utils/assessment-alerts.js";
import { readApiResponse } from "../utils/api-response.js";
export function useDashboardSettings(schoolId: string, demo: boolean) {
  const [config, setConfig] = useState(defaultDashboardConfig);
  const [saved, setSaved] = useState(defaultDashboardConfig);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (demo) {
      setConfig(defaultDashboardConfig);
      setSaved(defaultDashboardConfig);
      setBusy(false);
      setMessage("Regras da demonstração: alterações ficam somente nesta tela.");
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    setMessage("");
    void fetch(`/assessments/settings/${encodeURIComponent(schoolId)}`, {
      signal: controller.signal,
    })
      .then((response) => readApiResponse<{ config: DashboardConfig; revision: number }>(response))
      .then((value) => {
        if (!controller.signal.aborted) {
          setConfig(value.config);
          setSaved(value.config);
          setRevision(value.revision);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setMessage(
            error instanceof Error ? error.message : "Não foi possível carregar as regras.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [schoolId, demo, attempt]);
  async function save() {
    if (busy) return;
    if (!validDashboardConfig(config)) {
      setMessage(
        "Confira os limites: percentuais entre 0 e 100, crítico até atenção e mínimo de observações positivo.",
      );
      return;
    }
    if (demo) {
      setSaved(config);
      setMessage("Regras aplicadas à demonstração, sem gravar no banco.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/assessments/settings/${encodeURIComponent(schoolId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config, expectedRevision: revision }),
      });
      const value = await readApiResponse<{ config: DashboardConfig; revision: number }>(response);
      setConfig(value.config);
      setSaved(value.config);
      setRevision(value.revision);
      setMessage("Regras salvas para esta escola.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível salvar as regras.");
    } finally {
      setBusy(false);
    }
  }
  return {
    config,
    setConfig,
    effective: validDashboardConfig(config) ? config : saved,
    busy,
    message,
    dirty: JSON.stringify(saved) !== JSON.stringify(config),
    save,
    reload: () => setAttempt((value) => value + 1),
  };
}
