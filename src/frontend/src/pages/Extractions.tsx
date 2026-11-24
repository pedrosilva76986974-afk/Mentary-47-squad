import { useEffect, useState, type FormEvent } from "react";
import { SiteHeader } from "../components/SiteHeader.js";
import { readApiResponse } from "../utils/api-response.js";
import { notifyQuestionBankChanged, subscribeToBankUpdates } from "../utils/bank-updates.js";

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
  const [state, setState] = useState<"active" | "deleted">("active");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [restoring, setRestoring] = useState<string | null>(null);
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
      `/documents?${new URLSearchParams({ state, q: query, page: String(page), pageSize: "20" })}`,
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
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error ? error.message : "Não foi possível consultar as extrações.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [state, query, page, attempt]);
  function search(event: FormEvent) {
    event.preventDefault();
    setQuery(draft.trim());
    setPage(1);
    setAttempt((value) => value + 1);
  }
  async function restore(entry: Entry) {
    if (restoring) return;
    setRestoring(entry.id);
    setError("");
    setNotice("");
    try {
      await fetch(`/documents/${encodeURIComponent(entry.id)}/restore`, { method: "POST" }).then(
        (response) => readApiResponse(response),
      );
      setNotice(
        `Extração “${entry.fileName}” restaurada. Abra a aba Extrações para continuar a revisão.`,
      );
      setAttempt((value) => value + 1);
      notifyQuestionBankChanged();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Não foi possível restaurar a extração.");
    } finally {
      setRestoring(null);
    }
  }
  return (
    <div className="page-shell">
      <SiteHeader active="extractions" />
      <main className="bank-panel extraction-history" aria-busy={loading}>
        <div className="dashboard-heading">
          <div>
            <p className="card-kicker">SEUS DOCUMENTOS</p>
            <h1>Extrações e lixeira</h1>
            <p>Retome revisões anteriores e recupere extrações excluídas.</p>
          </div>
          <a className="history-new-link" href="/">
            Enviar material
          </a>
        </div>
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
                setState(key);
                setPage(1);
                setData(null);
                setNotice("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <form className="extraction-search" onSubmit={search}>
          <label>
            Buscar pelo nome do arquivo ou identificador
            <input
              type="search"
              maxLength={200}
              value={draft}
              onChange={({ currentTarget }) => setDraft(currentTarget.value)}
              placeholder="Ex.: atividade de matemática"
            />
          </label>
          <button type="submit">Pesquisar</button>
          <button type="button" disabled={loading} onClick={() => setAttempt((value) => value + 1)}>
            Atualizar
          </button>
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
        {notice && (
          <p className="feedback success" role="status">
            {notice}
          </p>
        )}
        <p role="status">
          {loading
            ? "Consultando extrações…"
            : data
              ? `${data.total} extração(ões) encontrada(s)`
              : "Nenhum resultado carregado."}
        </p>
        {!!data?.unavailableCount && (
          <p role="status">
            {data.unavailableCount} registro(s) em arquivo não puderam ser lidos. Os demais
            resultados foram preservados.
          </p>
        )}
        {data && !data.extractions.length && !loading && !error && (
          <div className="dashboard-empty">
            <h2>{state === "deleted" ? "Lixeira vazia" : "Nenhuma extração encontrada"}</h2>
            <p>
              {query
                ? "Experimente outro nome ou identificador."
                : state === "deleted"
                  ? "As extrações excluídas aparecerão aqui enquanto estiverem disponíveis."
                  : "Envie um documento para iniciar a primeira revisão."}
            </p>
          </div>
        )}
        <div className="extraction-history-list">
          {data?.extractions.map((entry) => (
            <article className="extraction-history-card" key={entry.id}>
              <div className="extraction-history-heading">
                <div>
                  <h2>{entry.fileName}</h2>
                  <p>
                    {new Date(entry.processedAt).toLocaleString("pt-BR")} · {entry.pages} página(s)
                    ·{" "}
                    {entry.method === "pdf-text"
                      ? "Texto do PDF"
                      : entry.method === "hybrid"
                        ? "Texto e OCR"
                        : "OCR"}
                  </p>
                </div>
                <span className="extraction-history-count">{entry.questionCount} questões</span>
              </div>
              <div className="extraction-history-statuses">
                <span>{entry.approved} aprovadas</span>
                <span>{entry.pending} em revisão</span>
                <span>{entry.rejected} rejeitadas</span>
              </div>
              <div className="extraction-history-actions">
                <small>ID: {entry.id}</small>
                {state === "active" ? (
                  <a href={`/?review=${encodeURIComponent(entry.id)}`}>
                    Abrir revisão <span aria-hidden="true">↗</span>
                  </a>
                ) : (
                  <button type="button" disabled={!!restoring} onClick={() => void restore(entry)}>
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
              disabled={page <= 1 || loading}
              onClick={() => setPage((value) => value - 1)}
            >
              Página anterior
            </button>
            <span>
              Página {page} de {data.pages}
            </span>
            <button
              type="button"
              disabled={page >= data.pages || loading}
              onClick={() => setPage((value) => value + 1)}
            >
              Próxima página
            </button>
          </nav>
        )}
      </main>
    </div>
  );
}
