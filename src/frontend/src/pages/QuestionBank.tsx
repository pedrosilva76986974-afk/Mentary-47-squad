import type { AssessmentInput } from "../types/assessment.js";
import { assessmentFromBank } from "../utils/assessment-from-bank.js";
import { subscribeToBankUpdates } from "../utils/bank-updates.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BnccCodeList, BnccSkillList } from "../components/BnccSkills.js";
import { BrandIcon } from "../components/BrandIcon.js";
import { QuestionIllustrations } from "../components/QuestionIllustrations.js";
import { questionIllustrations, type IllustrationSource } from "../utils/question-illustrations.js";
import { readApiResponse } from "../utils/api-response.js";
type BankQuestion = {
  id: string;
  prompt: string;
  alternatives: Array<{ label: string; text: string }>;
  answerKey: string;
  pedagogy: {
    discipline?: string;
    grade?: string;
    topic?: string;
    descriptor?: string;
    bnccSkills?: string[];
    difficulty?: string;
  };
  sources: Array<IllustrationSource & {
    questionId: string;
    origin: { fileName: string };
    pageStart: number | null;
    pageEnd: number | null;
    reviewState?: "active" | "deleted" | "unavailable";
  }>;
};
type Result = { questions: BankQuestion[]; total: number; page: number; pages: number };
const pageSize = 10;
const fields = [
  { key: "discipline", label: "Disciplina" },
  { key: "grade", label: "Ano/série" },
  { key: "topic", label: "Tema" },
  { key: "bncc", label: "Código da habilidade BNCC", placeholder: "Ex.: EF09MA14" },
  { key: "descriptor", label: "Descritor" },
];

function BankQuestionPedagogy({ answerKey, pedagogy }: Pick<BankQuestion, "answerKey" | "pedagogy">) {
  const [open, setOpen] = useState(false);
  const difficultyLabels: Record<string, string> = {
    easy: "Fácil",
    medium: "Média",
    hard: "Difícil",
  };
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Gabarito e informações pedagógicas</summary>
      <p>Gabarito: {answerKey}</p>
      <p>Descritor: {pedagogy.descriptor || "Não informado"}</p>
      <p>Dificuldade: {difficultyLabels[pedagogy.difficulty ?? ""] ?? "Não definida"}</p>
      {open && (
        pedagogy.bnccSkills?.length
          ? <BnccSkillList selected={pedagogy.bnccSkills} />
          : <p>Habilidades BNCC: não informadas.</p>
      )}
    </details>
  );
}

export function QuestionBank({
  onCreateAssessment,
}: {
  onCreateAssessment: (input: AssessmentInput) => void;
}) {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const unsubscribe = subscribeToBankUpdates(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setAttempt((value) => value + 1);
        setSelection([]);
      }, 150);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [selection, setSelection] = useState<BankQuestion[]>([]);
  const [selectionBusy, setSelectionBusy] = useState(false);
  const [selectionError, setSelectionError] = useState("");
  const [selectionNotice, setSelectionNotice] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const selectionHeading = useRef<HTMLHeadingElement>(null);
  const focusSelection = useRef(false);
  const selectionRequest = useRef<AbortController | null>(null);
  useEffect(() => () => selectionRequest.current?.abort(), []);
  useEffect(() => {
    if (!focusSelection.current || !selection.length) return;
    focusSelection.current = false;
    selectionHeading.current?.focus();
  }, [selection]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetch(`/questions?${query}${query ? "&" : ""}page=${page}&pageSize=${pageSize}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(readApiResponse<Result>)
      .then((value) => {
        if (controller.signal.aborted) return;
        if (page > Math.max(1, value.pages)) {
          setPage(Math.max(1, value.pages));
          return;
        }
        setResult(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Não foi possível consultar o banco de questões.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, page, attempt]);
  const appliedFilters = new URLSearchParams(query);
  const appliedTerm = appliedFilters.get("q");
  appliedFilters.delete("q");
  const advancedFilterCount = [...appliedFilters.keys()].length;
  const hasFilters = !!query || Object.values(filters).some(Boolean);
  function applyFilters(value: string) {
    if (value !== query) setResult(null);
    setQuery(value);
    setPage(1);
    setAttempt((n) => n + 1);
  }
  function search(event: FormEvent) {
    event.preventDefault();
    const values = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value.trim()) values.set(key, value.trim());
    }
    applyFilters(values.toString());
  }
  function clearFilters() {
    setFilters({});
    applyFilters("");
    searchInput.current?.focus();
  }
  async function loadSelection(action: "review" | "export" | "create") {
    if (selectionRequest.current || !selected.length) return;
    const controller = new AbortController();
    selectionRequest.current = controller;
    setSelectionBusy(true);
    try {
      setSelectionError("");
      setSelectionNotice("");
      const response = await fetch("/questions/selection", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: selected }),
        signal: controller.signal,
      });
      const data = await readApiResponse<{ questions: BankQuestion[] }>(response);
      if (controller.signal.aborted) return;
      focusSelection.current = action === "review";
      setSelection(data.questions);
      if (action === "create") {
        onCreateAssessment(assessmentFromBank(data.questions));
        return;
      }
      if (action === "export") {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "questoes-selecionadas.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setSelectionNotice("Arquivo JSON da seleção gerado.");
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setSelection([]);
      setSelectionError(
        error instanceof Error ? error.message : "Não foi possível carregar a seleção.",
      );
    } finally {
      selectionRequest.current = null;
      if (!controller.signal.aborted) setSelectionBusy(false);
    }
  }
  return (
    <div className="page-shell">
      <main id="main-content" tabIndex={-1} className="bank-panel" aria-labelledby="bank-title">
        <div className="page-heading">
          <div>
            <h1 id="bank-title">Banco de questões</h1>
            <p>Consulte questões aprovadas e selecione itens para montar uma avaliação.</p>
          </div>
        </div>
        <form className="bank-search" role="search" aria-label="Banco de questões" onSubmit={search}>
          <div className="bank-search-primary">
            <label className="question-edit-field">
              <span>Pesquisar enunciado</span>
              <span className="search-field">
                <BrandIcon name="search" />
                <input
                  ref={searchInput}
                  type="search"
                  placeholder="Ex.: frações equivalentes"
                  maxLength={250}
                  value={filters.q ?? ""}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setFilters((current) => ({ ...current, q: value }));
                  }}
                />
              </span>
            </label>
            <div className="bank-actions">
              <button type="submit" className="filter-primary">Pesquisar</button>
              <button
                type="button"
                className="filter-secondary"
                disabled={!hasFilters}
                onClick={clearFilters}
              >
                Limpar filtros
              </button>
            </div>
          </div>
          <details className="bank-advanced-filters">
            <summary>
              Filtros pedagógicos{advancedFilterCount > 0 ? ` (${advancedFilterCount} ativos)` : ""}
            </summary>
            <div className="bank-filters bank-filter-fields">
              {fields.map((field) => (
                <label className="question-edit-field" key={field.key}>
                  <span>{field.label}</span>
                  <input
                    maxLength={250}
                    placeholder={field.placeholder}
                    value={filters[field.key] ?? ""}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      setFilters((current) => ({ ...current, [field.key]: value }));
                    }}
                  />
                </label>
              ))}
              <label className="question-edit-field">
                <span>Dificuldade</span>
                <select
                  value={filters.difficulty ?? ""}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setFilters((current) => ({ ...current, difficulty: value }));
                  }}
                >
                  <option value="">Todas</option>
                  <option value="easy">Fácil</option>
                  <option value="medium">Média</option>
                  <option value="hard">Difícil</option>
                  <option value="unknown">Não definida</option>
                </select>
              </label>
            </div>
            <button type="submit" className="filter-primary">Aplicar filtros</button>
          </details>
        </form>
        <div className="bank-selection" role="group" aria-label="Ações da seleção de questões">
          <span role="status">
            {selected.length === 1 ? "1 questão selecionada" : `${selected.length} questões selecionadas`}
          </span>
          <button
            type="button"
            className="filter-primary"
            disabled={!selected.length || selectionBusy}
            onClick={() => void loadSelection("create")}
          >
            Criar avaliação com seleção
          </button>
          <button
            type="button"
            disabled={!selected.length || selectionBusy}
            onClick={() => void loadSelection("review")}
          >
            Revisar seleção
          </button>
          <button
            type="button"
            disabled={!selected.length || selectionBusy}
            onClick={() => void loadSelection("export")}
          >
            Exportar seleção em JSON
          </button>
          <button
            type="button"
            disabled={!selected.length || selectionBusy}
            onClick={() => {
              setSelected([]);
              setSelection([]);
              setSelectionError("");
              setSelectionNotice("");
            }}
          >
            Limpar seleção
          </button>
          {selectionBusy && <span role="status">Validando seleção…</span>}
        </div>
        {selected.length >= 100 && <p className="list-status">O limite é de 100 questões por seleção.</p>}
        {selectionError && <p className="feedback error" role="alert">{selectionError}</p>}
        {selectionNotice && <p className="feedback success" role="status">{selectionNotice}</p>}
        {selection.length > 0 && (
          <section className="bank-selection-preview" aria-labelledby="bank-selection-title">
            <h2 id="bank-selection-title" tabIndex={-1} ref={selectionHeading}>
              Questões selecionadas
            </h2>
            <ol>
              {selection.map((q) => (
                <li key={q.id}>
                  {q.prompt}
                  <QuestionIllustrations figures={questionIllustrations(q.sources)} />
                </li>
              ))}
            </ol>
          </section>
        )}
        <div className="list-toolbar">
          <p className="list-status" role="status">
            {loading && "Consultando questões…"}
            {!loading && error && result && "Exibindo a última consulta concluída."}
            {!loading && !error && result && (
              <>
                {result.total === 1 ? "1 questão encontrada" : `${result.total} questões encontradas`}
                {appliedTerm && ` para “${appliedTerm}”`}
              </>
            )}
          </p>
          <button
            className="filter-secondary"
            type="button"
            disabled={loading}
            onClick={() => setAttempt((value) => value + 1)}
          >
            {error ? "Tentar novamente" : "Atualizar banco"}
          </button>
        </div>
        {error && <p className="feedback error" role="alert">{error}</p>}
        {!loading && result && !result.total && !error && (
          <div className="dashboard-empty">
            <h2>{query ? "Nenhuma questão para estes filtros" : "O banco ainda está vazio"}</h2>
            <p>
              {query
                ? "Altere a pesquisa ou limpe os filtros para consultar todo o banco."
                : "Questões aprovadas na revisão aparecem aqui."}
            </p>
            <div className="empty-actions">
              {query ? (
                <button type="button" onClick={clearFilters}>Limpar filtros</button>
              ) : (
                <a className="history-new-link" href="/?extractions=1">Ver extrações</a>
              )}
            </div>
          </div>
        )}
        {result?.questions.map((question, index) => (
          <article className="bank-question" key={question.id}>
            <label className="bank-select-label">
              <input
                type="checkbox"
                aria-label={`Selecionar questão ${(result.page - 1) * pageSize + index + 1}`}
                disabled={
                  selectionBusy || (selected.length >= 100 && !selected.includes(question.id))
                }
                checked={selected.includes(question.id)}
                onChange={(e) => {
                  const checked = e.currentTarget.checked;
                  setSelection([]);
                  setSelectionError("");
                  setSelectionNotice("");
                  setSelected((current) =>
                    checked
                      ? [...current, question.id]
                      : current.filter((id) => id !== question.id),
                  );
                }}
              />
              Selecionar questão
            </label>
            <div className="bank-tags">
              {[question.pedagogy.discipline, question.pedagogy.grade, question.pedagogy.topic]
                .filter(Boolean)
                .join(" · ")}
              <BnccCodeList selected={question.pedagogy.bnccSkills ?? []} />
            </div>
            <p className="question-text">{question.prompt}</p>
            <QuestionIllustrations figures={questionIllustrations(question.sources)} imageClassName="bank-visual" />
            <ul className="question-alternatives">
              {question.alternatives.map((a, i) => (
                <li key={i}>
                  <strong>{a.label}</strong> {a.text}
                </li>
              ))}
            </ul>
            <BankQuestionPedagogy answerKey={question.answerKey} pedagogy={question.pedagogy} />
            <details>
              <summary>Origens ({question.sources.length})</summary>
              {question.sources.map((source, i) => (
                <div key={i}>
                  <p>
                    {source.origin.fileName} ·{" "}
                    {source.pageStart === null
                      ? "Página desconhecida"
                      : `Página ${source.pageStart}${source.pageEnd !== source.pageStart ? `–${source.pageEnd}` : ""}`}{" "}
                    · {source.reviewState === "deleted" ? (
                      <a href={`/?extractions=1&state=deleted&q=${encodeURIComponent(source.documentId)}`}>Ver origem na lixeira</a>
                    ) : source.reviewState === "unavailable" ? "Revisão indisponível" : (
                      <a href={`/?${new URLSearchParams({ review: source.documentId, question: source.questionId })}`}>Consultar revisão da questão</a>
                    )}
                  </p>
                </div>
              ))}
              <p className="editor-help">
                Origens vinculadas a publicações são preservadas pela limpeza automática.
              </p>
            </details>
          </article>
        ))}
        {result && result.pages > 1 && (
          <nav className="bank-pagination" aria-label="Paginação do banco">
            <button
              type="button"
              disabled={loading || result.page <= 1}
              onClick={() => setPage(result.page - 1)}
            >
              Página anterior
            </button>
            <span>
              Página {result.page} de {result.pages}
            </span>
            <button
              type="button"
              disabled={loading || result.page >= result.pages}
              onClick={() => setPage(result.page + 1)}
            >
              Próxima página
            </button>
          </nav>
        )}
      </main>
    </div>
  );
}
