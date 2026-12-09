import { useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { createQuestionDraft } from "../utils/review-draft.js";
import type { Question, ReviewUpdate } from "../types/review.js";
import {
  reviewIssues,
  reviewMergeGroups,
  reconcileReview,
  type ReviewMergeGroup,
} from "../utils/review-checklist.js";

export function ReviewChecklist({
  questions,
  drafts,
  selected,
  onSelect,
}: {
  questions: Question[];
  drafts: Record<string, ReviewUpdate>;
  selected: number;
  onSelect: (index: number) => void;
}) {
  const [filter, setFilter] = useState("");
  const pending = questions
    .map((question, index) => ({
      question,
      index,
      issues: reviewIssues(question, drafts[question.id]),
    }))
    .filter((row) => row.issues.length);
  const visible = pending.filter((row) => !filter || row.issues.includes(filter));
  const categories = ["Enunciado", "Alternativas", "Gabarito", "Responsável", "Conferência visual"];
  const eligible = questions.filter(
    (question) => (drafts[question.id]?.status ?? question.status) !== "rejected",
  ).length;
  const complete = eligible - pending.length;
  return (
    <section className="review-assistance review-checklist" aria-label="Pendências de conferência">
      <header className="review-checklist-heading">
        <div className="review-checklist-title">
          <span className="review-checklist-symbol" aria-hidden="true">
            !
          </span>
          <div>
            <h2>Pendências de conferência</h2>
            <p>Veja o que falta e escolha uma questão para continuar.</p>
          </div>
        </div>
        <button
          className="review-checklist-next"
          type="button"
          disabled={!visible.length}
          onClick={() =>
            onSelect((visible.find((row) => row.index > selected) ?? visible[0])!.index)
          }
        >
          Próxima pendência <span aria-hidden="true">→</span>
        </button>
      </header>
      <div className="review-checklist-overview">
        <div>
          <strong>{pending.length}</strong>
          <span>com pendências</span>
        </div>
        <div>
          <strong>{complete}</strong>
          <span>sem pendências de campos</span>
        </div>
        <div className="review-checklist-progress">
          <label htmlFor="review-fields-progress">
            Conferência dos campos{" "}
            <span>
              {complete} de {eligible}
            </span>
          </label>
          <progress id="review-fields-progress" max={Math.max(1, eligible)} value={complete} />
        </div>
      </div>
      <div className="review-checklist-filters" role="group" aria-label="Filtrar pendências">
        {["", ...categories].map((category) => {
          const count = category
            ? pending.filter((row) => row.issues.includes(category)).length
            : pending.length;
          return (
            <button
              type="button"
              key={category}
              aria-pressed={filter === category}
              onClick={() => setFilter(category)}
            >
              {category || "Todas"}
              <span>{count}</span>
            </button>
          );
        })}
      </div>
      {!!visible.length && (
        <ul className="review-pending-list" aria-label="Questões com pendências">
          {visible.map((row) => {
            const draft = drafts[row.question.id];
            return (
              <li key={row.question.id}>
                <button
                  type="button"
                  aria-current={row.index === selected ? "true" : undefined}
                  onClick={() => onSelect(row.index)}
                >
                  <span className="review-pending-number" aria-hidden="true">
                    {row.question.number ?? row.index + 1}
                  </span>
                  <span className="review-pending-body">
                    <span className="review-pending-heading">
                      <strong>Questão {row.question.number ?? row.index + 1}</strong>
                      {row.index === selected && (
                        <span className="review-pending-current">Em edição</span>
                      )}
                      {draft && <span className="review-pending-draft">Rascunho</span>}
                    </span>
                    <span className="review-pending-excerpt">
                      {(draft?.prompt ?? row.question.prompt ?? row.question.text)
                        .replace(/\s+/g, " ")
                        .slice(0, 140) || "Enunciado ainda não preenchido"}
                    </span>
                    <span className="review-pending-tags">
                      {row.issues.map((issue) => (
                        <span key={issue}>{issue}</span>
                      ))}
                    </span>
                  </span>
                  <span className="review-pending-arrow" aria-hidden="true">
                    ↗
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!visible.length && (
        <div className="review-checklist-empty">
          <span aria-hidden="true">✓</span>
          <div>
            <strong>
              {pending.length
                ? "Nenhuma questão neste filtro"
                : "Todos os campos conferidos por aqui"}
            </strong>
            <p>
              {pending.length
                ? "Escolha outra categoria para continuar a revisão."
                : "Confira o conteúdo e salve suas alterações antes de aprovar."}
            </p>
          </div>
          {filter && (
            <button type="button" onClick={() => setFilter("")}>
              Ver todas
            </button>
          )}
        </div>
      )}
      <p className="review-checklist-note">
        Considera alterações do rascunho. BNCC é opcional; questões rejeitadas ficam fora desta
        conferência.
      </p>
    </section>
  );
}

export function ReviewConflict({
  remote,
  local,
  onResolve,
}: {
  remote: Question;
  local: ReviewUpdate;
  onResolve: (draft: ReviewUpdate | null) => void;
}) {
  const [keep, setKeep] = useState<ReviewMergeGroup[]>([]);
  const [discarding, setDiscarding] = useState(false);
  function values(draft: ReviewUpdate) {
    const labels: Record<string, string> = {
      area: "Área",
      discipline: "Disciplina",
      questionType: "Tipo",
      grade: "Ano/série",
      topic: "Tema",
      bnccSkills: "BNCC",
      descriptor: "Descritor",
      difficulty: "Dificuldade",
      saebLevel: "Nível SAEB",
    };
    const difficulty: Record<string, string> = {
      easy: "Fácil",
      medium: "Média",
      hard: "Difícil",
      unknown: "Não definida",
    };
    return [
      draft.prompt,
      [
        ...draft.alternatives.map((option) => option.label + ": " + option.text),
        "Gabarito: " + (draft.answerKey ?? "Não informado"),
      ].join(" · "),
      Object.entries(draft.pedagogy)
        .filter(([, value]) => (Array.isArray(value) ? value.length : !!value))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(
          ([key, value]) =>
            (labels[key] ?? key) +
            ": " +
            (Array.isArray(value)
              ? value.join(", ")
              : key === "difficulty"
                ? (difficulty[String(value)] ?? value)
                : value),
        )
        .join(" · "),
      draft.reviewedBy,
      "Páginas: " +
        (draft.pageStart ?? "desconhecida") +
        " a " +
        (draft.pageEnd ?? "desconhecida") +
        " · " +
        (draft.visualReferences ?? [])
          .map(
            (reference) =>
              "Página " +
              reference.page +
              "; " +
              (reference.kind === "graphic" ? "gráfico" : "imagem") +
              "; " +
              (reference.association === "manual"
                ? "vínculo manual"
                : reference.association === "unconfirmed"
                  ? "não confirmado"
                  : "vínculo automático") +
              (reference.region
                ? "; recorte " +
                  Object.values(reference.region)
                    .map((value) => Math.round(value * 100) + "%")
                    .join(" / ")
                : "") +
              (reference.extractionWarning ? "; " + reference.extractionWarning : ""),
          )
          .join(" · "),
    ];
  }
  const remoteValues = values(createQuestionDraft(remote));
  const localValues = values(local);
  return (
    <section
      className="review-assistance review-conflict"
      role="region"
      aria-label="Conciliar alterações"
    >
      <h3>Esta questão mudou em outra sessão</h3>
      <p>
        Suas alterações estão preservadas. Compare os campos e marque os que deseja manter do seu
        rascunho. Os demais usarão a versão salva.
      </p>
      {reviewMergeGroups.map((group, index) => (
        <details key={group}>
          <summary>
            {group}
            {localValues[index] === remoteValues[index] ? " · iguais" : " · diferentes"}
          </summary>
          <p>
            <strong>Versão salva:</strong> {remoteValues[index] || "Não informado"}
          </p>
          <p>
            <strong>Seu rascunho:</strong> {localValues[index] || "Não informado"}
          </p>
          <label>
            <input
              type="checkbox"
              checked={keep.includes(group)}
              onChange={({ currentTarget }) =>
                setKeep((current) =>
                  currentTarget.checked
                    ? [...current, group]
                    : current.filter((value) => value !== group),
                )
              }
            />{" "}
            Manter meu rascunho neste grupo
          </label>
        </details>
      ))}
      <div className="dashboard-actions">
        <button type="button" onClick={() => onResolve(reconcileReview(remote, local, keep))}>
          Preparar conciliação
        </button>
        <button
          type="button"
          onClick={() => setDiscarding(true)}
        >
          Usar somente versão salva
        </button>
        {discarding && (
          <ConfirmDialog
            title="Descartar seu rascunho?"
            confirmLabel="Usar versão salva"
            tone="danger"
            onCancel={() => setDiscarding(false)}
            onConfirm={() => onResolve(null)}
          >
            <p>As mudanças do seu rascunho nesta questão se perdem e fica valendo a versão salva.</p>
          </ConfirmDialog>
        )}
      </div>
      <p>A conciliação fica em revisão. Confira e salve novamente para gravar.</p>
    </section>
  );
}
