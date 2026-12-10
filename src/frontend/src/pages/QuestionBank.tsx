import { SaebFilter } from "../components/SaebFilter.js";
import { saebName } from "../utils/saeb.js";
import { assessmentFromBank } from "../utils/assessment-from-bank.js";
import { setAssessmentDraft } from "../utils/assessment-draft.js";
import { subscribeToBankUpdates } from "../utils/bank-updates.js";
import { Link, navigate } from "../lib/router.js";
import { QuestionIllustrations } from "../components/QuestionIllustrations.js";
import { MissingFigureNotice } from "../components/MissingFigureNotice.js";
import { questionIllustrations } from "../utils/question-illustrations.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageHeader } from "../components/ui.js";
import { readApiResponse } from "../utils/api-response.js";
import { plural } from "../utils/plural.js";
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
    saebLevel?: string;
  };
  sources: Array<{
    documentId: string;
    origin: { fileName: string };
    pageStart: number | null;
    pageEnd: number | null;
    visualReferences?: Array<{
      kind: "image" | "graphic";
      page: number;
      region?: { x: number; y: number; width: number; height: number };
    }>;
  }>;
};
type Result = { questions: BankQuestion[]; total: number; pages: number };
const fields = [
  { key: "q", label: "Pesquisar enunciado" },
  { key: "discipline", label: "Disciplina" },
  { key: "grade", label: "Ano/série" },
  { key: "topic", label: "Tema" },
  { key: "bncc", label: "Habilidade BNCC" },
  { key: "descriptor", label: "Descritor" },
];
function BankVisual({ url, page }: { url: string; page: number }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <p>Prévia indisponível. Consulte a origem.</p>
  ) : (
    <img
      className="bank-visual"
      src={url}
      alt={"Elemento visual vinculado, página " + page}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
export function QuestionBank() {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result>({
    questions: [],
    total: 0,
    pages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [selection, setSelection] = useState<BankQuestion[]>([]);
  const [selectionBusy, setSelectionBusy] = useState(false);
  const selectionRequest = useRef<AbortController | null>(null);
  useEffect(() => () => selectionRequest.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetch(`/questions?${query}${query ? "&" : ""}page=${page}&pageSize=10`, {
      signal: controller.signal,
    })
      .then(readApiResponse<Result>)
      .then((value) => {
        if (!controller.signal.aborted) setResult(value);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : "Não foi possível consultar o banco.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, page, attempt]);
  function search(event: FormEvent) {
    event.preventDefault();
    setAttempt((n) => n + 1);
    setPage(1);
    setQuery(new URLSearchParams(Object.entries(filters).filter(([, v]) => v.trim())).toString());
  }
  useEffect(() => subscribeToBankUpdates(() => {
    setSelection([]);
    setAttempt((n) => n + 1);
  }), []);
  async function loadSelection(download: boolean, create = false) {
    if (selectionRequest.current || !selected.length) return;
    const controller = new AbortController();
    selectionRequest.current = controller;
    setSelectionBusy(true);
    try {
      setError("");
      const response = await fetch("/questions/selection", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: selected }),
        signal: controller.signal,
      });
      const data = await readApiResponse<{ questions: BankQuestion[] }>(response);
      if (controller.signal.aborted) return;
      setSelection(data.questions);
      if (create) {
        setAssessmentDraft(assessmentFromBank(data.questions));
        navigate("/avaliacoes");
        return;
      }
      if (download) {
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
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setSelection([]);
      setError(error instanceof Error ? error.message : "Não foi possível carregar a seleção.");
    } finally {
      selectionRequest.current = null;
      if (!controller.signal.aborted) setSelectionBusy(false);
    }
  }
  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Gestão pedagógica"
        title="Banco de questões"
        description="Somente questões aprovadas na revisão humana são publicadas aqui. Pesquise, filtre e selecione questões para compor avaliações."
        actions={<Link to="/extrator" className="button button--secondary">Importar documento</Link>}
      />
      <div className="bank-panel">
        <form className="bank-filters" onSubmit={search}>
          {fields.map((field) => (
            <label className={`question-edit-field${field.key === "bncc" ? " bank-filter-search-field" : ""}`} key={field.key}>
              <span>{field.label}</span>
              <input
                value={filters[field.key] ?? ""}
                className={field.key === "bncc" ? "bank-filter-search" : undefined}
                aria-label={field.key === "bncc" ? "Pesquisar habilidade BNCC" : undefined}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setFilters((current) => ({ ...current, [field.key]: value }));
                }}
              />
              {field.key === "bncc" && (
                <svg className="bank-filter-search__icon" aria-hidden="true" viewBox="0 0 24 24" fill="none">
                  <circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" strokeWidth="1.8" />
                  <path d="m16 16 4.2 4.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              )}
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
          <label className="question-edit-field">
            <span>Nível SAEB</span>
            <SaebFilter value={filters.saebLevel ?? ""} onChange={(value) => setFilters((current) => ({ ...current, saebLevel: value }))} />
          </label>
          <div className="bank-actions">
            <button type="submit">Pesquisar</button>
            <button
              type="button"
              onClick={() => {
                setFilters({});
                setQuery("");
                setPage(1);
                setAttempt((n) => n + 1);
              }}
            >
              Limpar filtros
            </button>
          </div>
        </form>
        <div className="bank-selection">
          <span>{selected.length} selecionadas</span>
          <button type="button" disabled={!selected.length || selectionBusy} onClick={() => void loadSelection(false)}>
            Revisar seleção
          </button>
          <button type="button" disabled={!selected.length || selectionBusy} onClick={() => void loadSelection(true)}>
            Exportar seleção
          </button>
          <button type="button" disabled={!selected.length || selectionBusy} onClick={() => void loadSelection(false, true)}>
            Criar avaliação
          </button>
          <button
            type="button"
            disabled={!selected.length || selectionBusy}
            onClick={() => {
              setSelected([]);
              setSelection([]);
            }}
          >
            Limpar seleção
          </button>
          {selectionBusy && <span role="status">Validando seleção…</span>}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="bank-refresh">
          <p role="status" aria-live="polite">
            {loading ? "Consultando questões…" : plural(result.total, "questão encontrada", "questões encontradas")}
            {query && <span className="muted"> · Filtros ativos podem ocultar questões recém-aprovadas.</span>}
          </p>
          <button type="button" disabled={loading} onClick={() => setAttempt((value) => value + 1)}>
            Atualizar banco
          </button>
        </div>
        {!loading && !result.questions.length && !error && (
          <p>Nenhuma questão corresponde aos filtros. Altere a pesquisa ou aprove questões na revisão.</p>
        )}
        {/* A lista anterior continua na tela enquanto a nova consulta chega. */}
        {result.questions.map((question, index) => (
            <article className="bank-question" key={question.id}>
              <label className="bank-select-label">
                <input
                  type="checkbox"
                  aria-label={`Selecionar questão ${index + 1}`}
                  disabled={selectionBusy || (selected.length >= 100 && !selected.includes(question.id))}
                  checked={selected.includes(question.id)}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked;
                    setSelection([]);
                    setSelected((current) =>
                      checked ? [...current, question.id] : current.filter((id) => id !== question.id),
                    );
                  }}
                />
                Selecionar questão
              </label>
              <p className="bank-tags">
                {[question.pedagogy.discipline, question.pedagogy.grade, question.pedagogy.topic]
                  .filter(Boolean)
                  .join(" · ") || "Metadados não informados"}
              </p>
              <p className="question-text">{question.prompt}</p>
              <QuestionIllustrations figures={questionIllustrations(question.sources)} imageClassName="bank-visual" />
              <MissingFigureNotice prompt={question.prompt} figureCount={questionIllustrations(question.sources).length} audience="team" />
              <ul className="question-alternatives">
                {question.alternatives.map((a, i) => (
                  <li key={i}>
                    <strong>{a.label}</strong> {a.text}
                  </li>
                ))}
              </ul>
              <details>
                <summary>Gabarito e informações pedagógicas</summary>
                <p>Gabarito: {question.answerKey}</p>
                <p>Descritor: {question.pedagogy.descriptor || "Não informado"}</p>
                <div className="bncc-bank-field">
                  <strong>Habilidades BNCC</strong>
                  {question.pedagogy.bnccSkills?.length ? (
                    <ul className="bncc-field__list">
                      {question.pedagogy.bnccSkills.map(code => <li className="bncc-field__item" key={code}><span>{code}</span></li>)}
                    </ul>
                  ) : <p>Não informadas</p>}
                </div>
                {question.pedagogy.saebLevel ? <p>{saebName(question.pedagogy.saebLevel)}</p> : <p>
                  Dificuldade:{" "}
                  {(
                    {
                      easy: "Fácil",
                      medium: "Média",
                      hard: "Difícil",
                    } as Record<string, string>
                  )[question.pedagogy.difficulty ?? ""] ?? "Não definida"}
                </p>}
              </details>
              <details>
                <summary>Origens ({question.sources.length})</summary>
                {question.sources.map((source, i) => (
                  <div key={i}>
                    <p>
                      {source.origin.fileName} ·{" "}
                      {source.pageStart === null
                        ? "Página desconhecida"
                        : `Página ${source.pageStart}${source.pageEnd !== source.pageStart ? `–${source.pageEnd}` : ""}`}{" "}
                      · <Link to={`/revisao?review=${encodeURIComponent(source.documentId)}`}>Consultar revisão</Link>
                    </p>
                    {source.visualReferences
                      ?.filter((ref) => ref.region)
                      .map((ref, j) => (
                        <BankVisual
                          key={`${source.documentId}-${ref.page}-${JSON.stringify(ref.region)}-${j}`}
                          page={ref.page}
                          url={`/documents/${source.documentId}/preview?${new URLSearchParams({ page: String(ref.page), ...Object.fromEntries(Object.entries(ref.region!).map(([k, v]) => [k, String(v)])) })}`}
                        />
                      ))}
                  </div>
                ))}
                <p className="editor-help">
                  Origens vinculadas a publicações são preservadas pela limpeza automática.
                </p>
              </details>
            </article>
          ))}
        <nav className="bank-pagination" aria-label="Paginação do banco">
          <button type="button" disabled={loading || page <= 1} onClick={() => setPage((p) => p - 1)}>
            Página anterior
          </button>
          <span>
            Página {page} de {Math.max(1, result.pages)}
          </span>
          <button
            type="button"
            disabled={loading || page >= result.pages}
            onClick={() => setPage((p) => p + 1)}
          >
            Próxima página
          </button>
        </nav>
        {selection.length > 0 && (
          <section aria-label="Questões selecionadas">
            <h2>Sua seleção</h2>
            <ol>
              {selection.map((q) => (
                <li key={q.id}>{q.prompt}</li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}
