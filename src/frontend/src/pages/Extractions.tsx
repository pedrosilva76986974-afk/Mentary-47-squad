import { Alert, PageHeader } from "../components/ui.js";
import { Icon } from "../components/Icon.js";
import { Link } from "../lib/router.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BrandIcon } from "../components/BrandIcon.js";
import { readApiResponse } from "../utils/api-response.js";
import { notifyQuestionBankChanged, subscribeToBankUpdates } from "../utils/bank-updates.js";

type ReviewFilter = "all" | "pending" | "done";
type Entry = {
  id: string;
  fileName: string;
  processedAt: string;
  deletedAt: string | null;
  pages: number;
  questionCount: number;
  approved: number;
  pending: number;
  rejected: number;
  method: string;
  copies?: number;
  copyNumber?: number;
};
type Page = {
  extractions: Entry[];
  total: number;
  pages: number;
  page: number;
  pageSize: number;
  unavailableCount: number;
};
export function Extractions() {
  const [state, setState] = useState<"active" | "deleted">(() =>
    new URLSearchParams(window.location.search).get("state") === "deleted" ? "deleted" : "active",
  );
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get("q") ?? "");
  const [draft, setDraft] = useState(query);
  const [review, setReview] = useState<ReviewFilter>(() => {
    const value = new URLSearchParams(window.location.search).get("situacao");
    return value === "pendentes" ? "pending" : value === "revisadas" ? "done" : "all";
  });
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [restoreError, setRestoreError] = useState("");
  const [restored, setRestored] = useState<Entry | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const unsubscribe = subscribeToBankUpdates(() => {
      clearTimeout(timer);
      timer = setTimeout(() => setAttempt((value) => value + 1), 150);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetch(
      `/documents?${new URLSearchParams({ state, q: query, page: String(page), pageSize: "20", ...(state === "active" && review !== "all" ? { review } : {}) })}`,
      { signal: controller.signal, cache: "no-store" },
    )
      .then((response) => readApiResponse<Page>(response))
      .then((value) => {
        if (controller.signal.aborted) return;
        if (page > Math.max(1, value.pages)) {
          setPage(Math.max(1, value.pages));
          return;
        }
        setData(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Não foi possível consultar as extrações.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [state, query, page, attempt, review]);
  function applySearch(value: string) {
    if (value !== query) setData(null);
    setQuery(value);
    setPage(1);
    setAttempt((value) => value + 1);
  }
  function changeReview(value: ReviewFilter) {
    setReview(value);
    setPage(1);
    setData(null);
    const params = new URLSearchParams(window.location.search);
    if (value === "all") params.delete("situacao");
    else params.set("situacao", value === "pending" ? "pendentes" : "revisadas");
    const next = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${next ? `?${next}` : ""}`);
  }
  function search(event: FormEvent) {
    event.preventDefault();
    applySearch(draft.trim());
  }
  function clearSearch() {
    setDraft("");
    applySearch("");
    searchInput.current?.focus();
  }
  async function restore(entry: Entry) {
    if (restoring) return;
    setRestoring(entry.id);
    setRestoreError("");
    setRestored(null);
    try {
      await fetch(`/documents/${encodeURIComponent(entry.id)}/restore`, { method: "POST" }).then(
        (response) => readApiResponse(response),
      );
      setRestored(entry);
      setAttempt((value) => value + 1);
      notifyQuestionBankChanged();
    } catch (error) {
      setRestoreError(
        error instanceof Error ? error.message : "Não foi possível restaurar a extração.",
      );
    } finally {
      setRestoring(null);
    }
  }
  return (
    <div className="page-shell">
      <div
        className="bank-panel extraction-history"
        aria-label="Revisão de questões"
      >
        <PageHeader
          eyebrow="Gestão pedagógica"
          title="Revisão de questões"
          description="Revise enunciados, alternativas, gabarito e classificação pedagógica, e recupere extrações excluídas. Apenas questões aprovadas são publicadas no banco."
          actions={<Link className="button button--primary" to="/extrator"><Icon name="upload" size={16} /> Importar documento</Link>}
        />
        <Alert tone="ai" title="Revisão humana obrigatória">
          A extração e a classificação pedagógica são sugestões automáticas. Nenhuma questão é aprovada sem a validação do profissional responsável.
        </Alert>
        <div className="dashboard-views" role="group" aria-label="Situação das extrações">
          {(
            [
              ["active", "Extrações"],
              ["deleted", "Lixeira"],
            ] as const
          ).map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={state === key}
              onClick={() => {
                if (state === key) return;
                setState(key);
                setPage(1);
                setData(null);
                setRestored(null);
                setRestoreError("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <form className="extraction-search" role="search" aria-label="Extrações" onSubmit={search}>
          <label>
            Buscar pelo nome do arquivo
            <span className="search-field">
              <BrandIcon name="search" />
              <input
                ref={searchInput}
                type="search"
                maxLength={200}
                value={draft}
                onChange={({ currentTarget }) => setDraft(currentTarget.value)}
                placeholder="Ex.: atividade de matemática"
              />
            </span>
          </label>
          {state === "active" && (
            <label className="extraction-search__status">
              Situação
              <select
                value={review}
                onChange={({ currentTarget }) => changeReview(currentTarget.value as ReviewFilter)}
              >
                <option value="all">Todas</option>
                <option value="pending">Com questões a revisar</option>
                <option value="done">Já revisadas</option>
              </select>
            </label>
          )}
          <div className="bank-actions">
            <button type="submit" className="button button--primary">Pesquisar</button>
            <button
              type="button"
              className="button button--secondary"
              disabled={!draft && !query}
              onClick={clearSearch}
            >
              Limpar busca
            </button>
            <button
              type="button"
              className="button button--secondary"
              disabled={loading}
              onClick={() => setAttempt((value) => value + 1)}
            >
              {error ? "Tentar novamente" : "Atualizar"}
            </button>
          </div>
        </form>
        {state === "deleted" && (
          <p className="history-explanation">
            Restaurar recupera a revisão e não altera as questões já publicadas. Extrações não
            publicadas continuam sujeitas ao prazo de retenção.
          </p>
        )}
        {error && (
          <p className="feedback error" role="alert">
            {error}
          </p>
        )}
        {restoreError && <p className="feedback error" role="alert">{restoreError}</p>}
        {restored && (
          <div className="feedback success">
            <p role="status">Extração “{restored.fileName}” restaurada.</p>
            <Link to={`/revisao?review=${encodeURIComponent(restored.id)}`}>Abrir revisão</Link>
          </div>
        )}
        <p className="list-status" role="status">
          {loading && "Consultando extrações…"}
          {!loading && error && data && "Exibindo a última consulta concluída."}
          {!loading && !error && data && (
            <>
              {data.total === 1 ? "1 extração encontrada" : `${data.total} extrações encontradas`}
              {query && ` para “${query}”`}
              {state === "active" && review !== "all" && (review === "pending" ? " com questões a revisar" : " já revisadas")}
            </>
          )}
        </p>
        {!!data?.unavailableCount && (
          <p role="status">
            {data.unavailableCount === 1
              ? "Um registro não pôde ser lido."
              : `${data.unavailableCount} registros não puderam ser lidos.`}
          </p>
        )}
        {data && !data.extractions.length && !loading && !error && (
          <div className="dashboard-empty">
            <h2>
              {query ? "Nenhuma extração para esta busca" : state === "deleted" ? "Lixeira vazia" : review === "pending" ? "Nada esperando revisão" : review === "done" ? "Nenhuma extração revisada ainda" : "Não há extrações"}
            </h2>
            <p>
              {query
                ? "Experimente outro nome."
                : state === "deleted"
                  ? "As extrações excluídas aparecerão aqui enquanto estiverem disponíveis."
                  : review === "pending"
                    ? "Todas as questões extraídas já foram aprovadas ou rejeitadas."
                    : review === "done"
                      ? "Quando todas as questões de um documento forem revisadas, ele aparece aqui."
                      : "Envie um documento para iniciar a primeira revisão."}
            </p>
            <div className="empty-actions">
              {query && <button type="button" className="button button--secondary" onClick={clearSearch}>Limpar busca</button>}
              {review !== "all" && state === "active" && <button type="button" className="button button--secondary" onClick={() => changeReview("all")}>Ver todas</button>}
              {!query && state === "active" && review === "all" && (
                <Link className="button button--primary" to="/extrator">Importar documento</Link>
              )}
            </div>
          </div>
        )}
        <div className="extraction-history-list">
          {data?.extractions.map((entry) => (
            <article className="extraction-history-card" key={entry.id}>
              <div className="extraction-history-heading">
                <div>
                  <h2>{entry.fileName}</h2>
                  {!!entry.copies && entry.copies > 1 && (
                    <p className="extraction-history-copy" title="O mesmo arquivo foi importado mais de uma vez. Cada importação tem a própria revisão.">
                      Importação {entry.copyNumber} de {entry.copies}
                      {entry.copyNumber === entry.copies ? " · mais recente" : " · versão anterior"}
                    </p>
                  )}
                  <p>
                    {new Date(entry.processedAt).toLocaleString("pt-BR")} · {entry.pages}{" "}
                    {entry.pages === 1 ? "página" : "páginas"}
                  </p>
                </div>
                <span className="extraction-history-count">
                  {entry.questionCount} {entry.questionCount === 1 ? "questão" : "questões"}
                </span>
              </div>
              <div className="extraction-history-statuses">
                <span>{entry.approved} {entry.approved === 1 ? "aprovada" : "aprovadas"}</span>
                <span>{entry.pending} em revisão</span>
                <span>{entry.rejected} {entry.rejected === 1 ? "rejeitada" : "rejeitadas"}</span>
              </div>
              <div className="extraction-history-actions">
                <span />
                {state === "active" ? (
                  <Link className="button button--secondary" to={`/revisao?review=${encodeURIComponent(entry.id)}`}>
                    Abrir revisão <span aria-hidden="true">→</span>
                  </Link>
                ) : (
                  <button type="button" className="button button--primary" disabled={!!restoring} onClick={() => void restore(entry)}>
                    {restoring === entry.id ? "Restaurando…" : "Restaurar extração"}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
        {data && data.pages > 1 && (
          <nav className="bank-pagination" aria-label="Paginação de extrações">
            <button
              type="button"
              className="button button--secondary"
              disabled={data.page <= 1 || loading}
              onClick={() => setPage(data.page - 1)}
            >
              Página anterior
            </button>
            <span>
              Página {data.page} de {data.pages}
            </span>
            <button
              type="button"
              className="button button--secondary"
              disabled={data.page >= data.pages || loading}
              onClick={() => setPage(data.page + 1)}
            >
              Próxima página
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
