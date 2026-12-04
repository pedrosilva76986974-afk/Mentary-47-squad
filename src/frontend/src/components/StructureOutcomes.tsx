import type { Question, StructureOutcome } from "../types/review.js";

export const structureOutcomeLabels: Record<StructureOutcome["status"], string> = {
  applied: "Ajustada pelo Ollama",
  uncertain: "Precisa de conferência",
  timed_out: "Prazo esgotado",
  reviewed: "Verificada",
  unavailable: "Assistência indisponível",
};

function needsAttention(outcome: StructureOutcome) {
  return outcome.status === "uncertain" || outcome.status === "timed_out" || outcome.status === "unavailable";
}

export function StructureOutcomes({
  outcomes,
  questions,
  documentId,
  onSelect,
}: {
  outcomes: StructureOutcome[];
  questions: Question[];
  documentId?: string;
  onSelect: (index: number) => void;
}) {
  if (!outcomes.length) return null;

  const questionIndices = new Map(questions.map((question, index) => [question.id, index]));
  const attention = outcomes.filter(needsAttention);
  const visible = [...attention, ...outcomes.filter(outcome => !needsAttention(outcome))];
  const sourceUrl = documentId ? `/documents/${encodeURIComponent(documentId)}/source` : undefined;

  return (
    <details className="structure-outcomes" open={attention.length > 0}>
      <summary>
        Resultado da organização · {attention.length
          ? `${attention.length} para conferir`
          : `${outcomes.length} ${outcomes.length === 1 ? "ocorrência" : "ocorrências"}`}
      </summary>
      <ul>
        {visible.map((outcome, position) => {
          const index = outcome.questionId ? questionIndices.get(outcome.questionId) : undefined;
          const question = index === undefined ? undefined : questions[index];
          const page = outcome.page ?? question?.pageStart;
          const title = index !== undefined
            ? `Questão ${question?.number ?? index + 1}`
            : page ? `Página ${page}` : "Trecho do documento";
          return (
            <li key={`${outcome.questionId ?? outcome.page ?? "document"}-${position}`}>
              <div>
                <strong>{title}</strong>
                {index !== undefined && page ? <span> · Página {page}</span> : null}
                <p><b>{structureOutcomeLabels[outcome.status]}.</b> {outcome.message}</p>
              </div>
              {index !== undefined ? (
                <button type="button" onClick={() => onSelect(index)} aria-label={`Ver ${title}${page ? `, página ${page}` : ""}`}>
                  Ver questão
                </button>
              ) : sourceUrl ? (
                <a href={page ? `${sourceUrl}#page=${page}` : sourceUrl} target="_blank" rel="noreferrer">
                  {page ? `Abrir página ${page}` : "Abrir documento"}
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
