import { Icon } from "./Icon.js";
import { missingFigure } from "../utils/figure-references.js";

const FEMININE = new Set(["tabela", "figura", "imagem", "ilustração", "ilustracao", "charge", "tirinha", "planta"]);

/** Aviso quando o enunciado cita um gráfico, tabela ou figura que não está vinculado à questão. */
export function MissingFigureNotice({ prompt, figureCount, audience }: { prompt: string; figureCount: number; audience: "student" | "team" }) {
  const kind = missingFigure(prompt, figureCount);
  if (!kind) return null;
  const article = FEMININE.has(kind) ? "uma" : "um";
  return (
    <p className="missing-figure" role="note">
      <Icon name="gap" size={16} />
      <span>
        {audience === "student"
          ? `Esta questão cita ${article} ${kind} que não aparece aqui. Você pode pular e avisar o professor.`
          : `O enunciado cita ${article} ${kind}, mas nenhuma imagem está vinculada. Vincule a figura na revisão ou troque a questão antes de aplicar.`}
      </span>
    </p>
  );
}
