import { useEffect, useState } from "react";

export type SaebLevel = { id: string; scale: string; level: number; range: string; skills: string[] };

const scaleNames: Record<string, string> = {
  LP5: "Língua Portuguesa · 5º ano",
  MT5: "Matemática · 5º ano",
  LP9: "Língua Portuguesa · 9º ano",
  MT9: "Matemática · 9º ano",
  LP3EM: "Língua Portuguesa · 3ª série EM",
  MT3EM: "Matemática · 3ª série EM",
};

/** "MT9-5" → "SAEB Matemática · 9º ano — Nível 5" */
export function saebName(id: string): string {
  const [scale, level] = id.split("-");
  return `SAEB ${scaleNames[scale!] ?? scale} — Nível ${level}`;
}

async function load(query: string, signal: AbortSignal): Promise<SaebLevel[]> {
  const response = await fetch(`/saeb${query}`, { signal });
  const data = response.ok ? ((await response.json()) as { levels?: SaebLevel[] }) : {};
  return data.levels ?? [];
}

/** Sem argumentos devolve todas as escalas; senão, só a da disciplina e série. */
export function useSaebLevels(discipline?: string, grade?: string, all = false): SaebLevel[] {
  const [levels, setLevels] = useState<SaebLevel[]>([]);
  useEffect(() => {
    setLevels([]);
    if (!all && (!discipline || !grade)) return;
    const controller = new AbortController();
    const query = all ? "" : `?${new URLSearchParams({ discipline: discipline!, grade: grade! })}`;
    void load(query, controller.signal)
      .then((result) => !controller.signal.aborted && setLevels(result))
      .catch(() => undefined);
    return () => controller.abort();
  }, [discipline, grade, all]);
  return levels;
}
