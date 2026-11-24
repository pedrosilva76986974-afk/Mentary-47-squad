import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { SiteHeader } from "../components/SiteHeader.js";
import { readApiResponse } from "../utils/api-response.js";
import type { AssessmentDetail as Detail, AssessmentPage as Page } from "../types/assessment.js";
import { AssessmentDashboard, AssessmentComparison } from "../components/AssessmentDashboard.js";
import { formatPercentage as percent } from "../utils/assessment-dashboard.js";
import { demoAssessments } from "../utils/assessment-demo.js";
import { AssessmentEditor } from "../components/AssessmentEditor.js";
import { newAssessmentInput } from "../utils/assessment-input.js";
import type { AssessmentInput } from "../types/assessment.js";

export function Assessments({
  initialDraft,
  onDraftConsumed,
}: {
  initialDraft?: AssessmentInput | null;
  onDraftConsumed?: () => void;
}) {
  const [editor, setEditor] = useState<{
    initial: AssessmentInput;
    id?: string;
    revision?: number;
  } | null>(() => (initialDraft ? { initial: initialDraft } : null));
  useEffect(() => {
    if (initialDraft) onDraftConsumed?.();
  }, [initialDraft, onDraftConsumed]);
  const [editing, setEditing] = useState(false);
  const [filters, setFilters] = useState({ schoolId: "", classId: "", from: "", to: "" });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<Page | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [comparison, setComparison] = useState<Detail[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [imported, setImported] = useState<unknown>(null);
  const [importName, setImportName] = useState("");
  const [saving, setSaving] = useState(false);
  const [demo, setDemo] = useState(false);
  const [examples] = useState(demoAssessments);
  useEffect(() => {
    if (demo) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setData(null);
    setError("");
    void fetch(`/assessments?${query}&page=${page}`, { signal: controller.signal })
      .then((response) => readApiResponse<Page>(response))
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Não foi possível consultar as aplicações.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, page, attempt, demo]);
  useEffect(() => {
    setDetail(null);
    setError("");
    if (!selectedId) return;
    if (demo) {
      setDetail(examples.find((item) => item.id === selectedId) ?? null);
      return;
    }
    const controller = new AbortController();
    void fetch(`/assessments/${encodeURIComponent(selectedId)}`, { signal: controller.signal })
      .then((response) => readApiResponse<Detail>(response))
      .then((result) => {
        if (!controller.signal.aborted) setDetail(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Não foi possível abrir o resultado.");
      });
    return () => controller.abort();
  }, [selectedId, attempt, demo, examples]);
  const demoQuery = new URLSearchParams(query);
  const filteredExamples = examples.filter(
    (item) =>
      (!demoQuery.get("schoolId") || item.schoolId === demoQuery.get("schoolId")) &&
      (!demoQuery.get("classId") || item.classId === demoQuery.get("classId")) &&
      (!demoQuery.get("from") || item.appliedAt >= demoQuery.get("from")!) &&
      (!demoQuery.get("to") || item.appliedAt <= demoQuery.get("to")!),
  );
  const visibleData: Page | null = demo
    ? {
        applications: filteredExamples.map((item) => ({ ...item, summary: item.results.summary })),
        total: filteredExamples.length,
        page: 1,
        pageSize: 20,
      }
    : data;
  function toggleDemo() {
    setDemo((current) => !current);
    setSelectedId(demo ? "" : examples[0]!.id);
    setComparison([]);
    setQuery("");
    setFilters({ schoolId: "", classId: "", from: "", to: "" });
    setPage(1);
    setError("");
    setNotice("");
    setImported(null);
    setImportName("");
  }
  function search(event: FormEvent) {
    event.preventDefault();
    setQuery(new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString());
    setPage(1);
    setSelectedId("");
    setComparison([]);
    setAttempt((value) => value + 1);
  }
  async function chooseImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setImported(null);
    setImportName("");
    setNotice("");
    setError("");
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("O arquivo de avaliação deve ter até 2 MB.");
      const parsed: unknown = JSON.parse(await file.text());
      setImported(parsed);
      setImportName(file.name);
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "O arquivo não contém JSON válido."
          : e instanceof Error
            ? e.message
            : "Não foi possível ler o arquivo.",
      );
    }
  }
  async function saveImport() {
    if (!imported || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(imported),
      });
      const result = await readApiResponse<{ id: string; created: boolean }>(response);
      setNotice(
        result.created
          ? "Aplicação importada e respostas corrigidas."
          : "Esta aplicação já foi importada. Os resultados existentes foram preservados.",
      );
      setImported(null);
      setImportName("");
      setSelectedId(result.id);
      setPage(1);
      setQuery("");
      setFilters({ schoolId: "", classId: "", from: "", to: "" });
      setAttempt((value) => value + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível importar a aplicação.");
    } finally {
      setSaving(false);
    }
  }
  async function openEditor() {
    if (!detail || editing) return;
    setEditing(true);
    setError("");
    try {
      const response = await fetch(`/assessments/${encodeURIComponent(detail.id)}/edit`);
      const current = await readApiResponse<{ payload: AssessmentInput; revision: number }>(
        response,
      );
      setEditor({ initial: current.payload, id: detail.id, revision: current.revision });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Não foi possível abrir a edição.");
    } finally {
      setEditing(false);
    }
  }
  if (editor)
    return (
      <div className="page-shell">
        <SiteHeader active="assessments" />
        <main className="bank-panel assessment-panel dashboard-panel">
          <AssessmentEditor
            {...editor}
            onCancel={() => setEditor(null)}
            onSaved={(id) => {
              setEditor(null);
              setSelectedId(id);
              setQuery("");
              setFilters({ schoolId: "", classId: "", from: "", to: "" });
              setPage(1);
              setComparison([]);
              setAttempt((value) => value + 1);
              setNotice("Avaliação salva e resultados recalculados.");
            }}
          />
        </main>
      </div>
    );
  return (
    <div className="page-shell">
      <SiteHeader active="assessments" />
      <main className="bank-panel assessment-panel dashboard-panel">
        <div className="dashboard-heading">
          <div>
            <p className="card-kicker">INTELIGÊNCIA AVALIATIVA</p>
            <h1>
              Avaliações e <span>dashboards</span>
            </h1>
            <p>Transforme os resultados em próximos passos para a aprendizagem.</p>
          </div>
          <button
            type="button"
            className="dashboard-demo-button"
            disabled={saving}
            onClick={toggleDemo}
          >
            {demo ? "Voltar aos meus dados" : "Ver demonstração"}
          </button>
        </div>
        {demo && (
          <div className="dashboard-demo-notice" role="status">
            <strong>Você está em uma demonstração.</strong>
            <span>Dados fictícios, apenas nesta tela. Nada é gravado no banco.</span>
          </div>
        )}
        {!demo && (
          <button type="button" onClick={() => setEditor({ initial: newAssessmentInput() })}>
            Nova avaliação
          </button>
        )}
        {!demo && (
          <details className="assessment-import">
            <summary>Importar aplicação</summary>
            <p>
              Selecione o arquivo JSON de uma aplicação exportada pelo sistema principal. O arquivo
              deve incluir questões, gabaritos, identificadores e respostas.
            </p>
            <label>
              Arquivo de avaliação
              <input
                type="file"
                accept=".json,application/json"
                onChange={(event) => void chooseImport(event)}
                disabled={saving}
              />
            </label>
            {importName && <p>{importName}</p>}
            <button type="button" disabled={!imported || saving} onClick={() => void saveImport()}>
              {saving ? "Importando…" : "Importar e corrigir respostas"}
            </button>
          </details>
        )}
        <form className="bank-filters assessment-filters" onSubmit={search}>
          {(
            [
              ["schoolId", "Escola"],
              ["classId", "Turma"],
              ["from", "De"],
              ["to", "Até"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type={key === "from" || key === "to" ? "date" : "text"}
                value={filters[key]}
                onChange={({ currentTarget }) =>
                  setFilters((current) => ({ ...current, [key]: currentTarget.value }))
                }
              />
            </label>
          ))}
          <button type="submit">Aplicar filtros</button>
        </form>
        {error && (
          <p role="alert" className="feedback error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="feedback success">
            {notice}
          </p>
        )}
        {loading && <p role="status">Carregando aplicações…</p>}
        {visibleData && (
          <>
            <div className="dashboard-list-heading">
              <h2>Aplicações</h2>
              <span>{visibleData.total} encontrada(s)</span>
            </div>
            {!visibleData.total && (
              <div className="dashboard-empty">
                <h3>Nenhuma aplicação neste período</h3>
                <p>
                  {demo
                    ? "Ajuste os filtros para consultar os exemplos."
                    : "Importe os resultados de uma avaliação ou explore a demonstração para conhecer o painel."}
                </p>
              </div>
            )}
            <div className="assessment-applications">
              {visibleData.applications.map((application) => (
                <button
                  type="button"
                  key={application.id}
                  aria-pressed={selectedId === application.id}
                  onClick={() => setSelectedId(application.id)}
                >
                  <strong>{application.title}</strong>
                  <span>
                    {application.classId} · {application.schoolId} ·{" "}
                    {application.appliedAt.split("-").reverse().join("/")}
                  </span>
                  <span>{percent(application.summary.percentage)} de acertos</span>
                </button>
              ))}
            </div>
            {visibleData.total > visibleData.pageSize && (
              <nav className="bank-pagination" aria-label="Paginação de avaliações">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Página anterior
                </button>
                <span>
                  Página {visibleData.page} de{" "}
                  {Math.max(1, Math.ceil(visibleData.total / visibleData.pageSize))}
                </span>
                <button
                  type="button"
                  disabled={page * visibleData.pageSize >= visibleData.total || loading}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Próxima página
                </button>
              </nav>
            )}
          </>
        )}
        {selectedId && !detail && !error && <p role="status">Carregando resultados…</p>}
        {detail && (
          <AssessmentDashboard
            key={`${detail.id}-${detail.revision ?? 1}`}
            detail={detail}
            demo={demo}
            onOpenApplication={setSelectedId}
            onEdit={!demo && !editing ? () => void openEditor() : undefined}
            comparisonFull={
              comparison.some((item) => item.id === detail.id) || comparison.length >= 2
            }
            onCompare={() => setComparison((current) => [...current, detail])}
          />
        )}
        <AssessmentComparison applications={comparison} onClear={() => setComparison([])} />
      </main>
    </div>
  );
}
