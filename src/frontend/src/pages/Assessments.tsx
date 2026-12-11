import { PageHeader } from "../components/ui.js";
import { takeAssessmentDraft } from "../utils/assessment-draft.js";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { readApiResponse } from "../utils/api-response.js";
import type { AssessmentDetail as Detail, AssessmentPage as Page } from "../types/assessment.js";
import { AssessmentDashboard, AssessmentComparison } from "../components/AssessmentDashboard.js";
import { formatPercentage as percent } from "../utils/assessment-dashboard.js";
import { demoAssessments } from "../utils/assessment-demo.js";
import { AssessmentEditor } from "../components/AssessmentEditor.js";
import { BrandIcon } from "../components/BrandIcon.js";
import { newAssessmentInput } from "../utils/assessment-input.js";
import type { AssessmentInput } from "../types/assessment.js";
import { useRegistryNames } from "../lib/registry.js";

const emptyFilters = { schoolId: "", classId: "", from: "", to: "" };

export function Assessments() {
  const names = useRegistryNames();
  const [initialDraft] = useState(takeAssessmentDraft);
  const [editor, setEditor] = useState<{
    initial: AssessmentInput;
    id?: string;
    revision?: number;
  } | null>(() => (initialDraft ? { initial: initialDraft } : null));
  const [editing, setEditing] = useState(false);
  const [filters, setFilters] = useState(emptyFilters);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [data, setData] = useState<Page | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [comparison, setComparison] = useState<Detail[]>([]);
  const [selectedId, setSelectedId] = useState(() => new URLSearchParams(window.location.search).get("id") ?? "");
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [importError, setImportError] = useState("");
  const [editorError, setEditorError] = useState("");
  const [periodError, setPeriodError] = useState("");
  const [notice, setNotice] = useState("");
  const [imported, setImported] = useState<unknown>(null);
  const [importName, setImportName] = useState("");
  const [saving, setSaving] = useState(false);
  const [demo, setDemo] = useState(false);
  const [examples] = useState(demoAssessments);
  const importInput = useRef<HTMLInputElement>(null);
  const importAttempt = useRef(0);
  const importDisclosure = useRef<HTMLDetailsElement>(null);
  const schoolFilterSelect = useRef<HTMLSelectElement>(null);
  const newAssessmentButton = useRef<HTMLButtonElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const focusResults = useRef(false);
  const focusNewAssessment = useRef(false);
  useEffect(() => {
    if (editor) return;
    if (focusNewAssessment.current) {
      focusNewAssessment.current = false;
      newAssessmentButton.current?.focus();
    }
    if (detail && focusResults.current) {
      focusResults.current = false;
      resultsHeading.current?.focus();
    }
  }, [detail, editor]);
  useEffect(() => {
    if (demo) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setListError("");
    void fetch(`/assessments?${query}&page=${page}`, { signal: controller.signal })
      .then((response) => readApiResponse<Page>(response))
      .then((result) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(result.total / result.pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setListError("Não foi possível consultar as aplicações.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, page, attempt, demo]);
  useEffect(() => {
    setDetail(null);
    setDetailError("");
    setEditorError("");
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
          setDetailError(e instanceof Error ? e.message : "Não foi possível abrir o resultado.");
      });
    return () => controller.abort();
  }, [selectedId, detailAttempt, demo, examples]);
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
  type Option = { value: string; label: string };
  const filterOptions = (() => {
    const schoolOptions: Option[] = names.tree.map((school) => ({ value: school.id, label: school.name }));
    const classOptions: Option[] = names.tree
      .filter((school) => !filters.schoolId || school.id === filters.schoolId)
      .flatMap((school) => school.classes.map((item) => ({ value: item.id, label: `${item.name} · ${school.name}` })));
    // Avaliações criadas no editor guardam o nome (não o código): também entram como opção.
    for (const item of visibleData?.applications ?? []) {
      if (!schoolOptions.some((option) => option.value === item.schoolId)) schoolOptions.push({ value: item.schoolId, label: names.school(item.schoolId) });
      if (!filters.schoolId || item.schoolId === filters.schoolId) {
        if (!classOptions.some((option) => option.value === item.classId)) classOptions.push({ value: item.classId, label: names.class(item.classId) });
      }
    }
    for (const [key, list] of [["schoolId", schoolOptions], ["classId", classOptions]] as const) {
      const current = filters[key];
      if (current && !list.some((option) => option.value === current)) list.push({ value: current, label: key === "schoolId" ? names.school(current) : names.class(current) });
    }
    const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label, "pt-BR");
    return { schoolId: schoolOptions.sort(byLabel), classId: classOptions.sort(byLabel) };
  })();
  function toggleDemo() {
    importAttempt.current += 1;
    focusResults.current = false;
    setDemo((current) => !current);
    setDetail(null);
    setSelectedId(demo ? "" : examples[0]!.id);
    setComparison([]);
    setQuery("");
    setFilters(emptyFilters);
    setPage(1);
    setData(null);
    setListError("");
    setImportError("");
    setPeriodError("");
    setNotice("");
    setImported(null);
    setImportName("");
  }
  function applyFilters(value: string) {
    focusResults.current = false;
    if (value !== query) setData(null);
    setQuery(value);
    setPage(1);
    setDetail(null);
    setSelectedId("");
    setComparison([]);
    setAttempt((value) => value + 1);
  }
  function search(event: FormEvent) {
    event.preventDefault();
    if (filters.from && filters.to && filters.from > filters.to) {
      setPeriodError("A data final precisa ser igual ou posterior à data inicial.");
      return;
    }
    setPeriodError("");
    const values = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value.trim()) values.set(key, value.trim());
    }
    applyFilters(values.toString());
  }
  function clearFilters() {
    setFilters(emptyFilters);
    setPeriodError("");
    applyFilters("");
    schoolFilterSelect.current?.focus();
  }
  function openApplication(id: string) {
    if (id === selectedId && detail) {
      resultsHeading.current?.focus();
      return;
    }
    focusResults.current = true;
    setDetail(null);
    if (id === selectedId && detailError) setDetailAttempt((value) => value + 1);
    setSelectedId(id);
  }
  function startAssessment() {
    setEditor({ initial: newAssessmentInput() });
  }
  function openImport() {
    if (!importDisclosure.current) return;
    importDisclosure.current.open = true;
    importInput.current?.focus();
  }
  async function chooseImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    const request = ++importAttempt.current;
    setImported(null);
    setImportName("");
    setNotice("");
    setImportError("");
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("O arquivo de avaliação deve ter até 2 MB.");
      const parsed: unknown = JSON.parse(await file.text());
      if (request !== importAttempt.current) return;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Escolha um arquivo JSON com os dados de uma aplicação.");
      }
      setImported(parsed);
      setImportName(file.name);
    } catch (e) {
      if (request !== importAttempt.current) return;
      setImportError(
        e instanceof SyntaxError
          ? "O arquivo não contém JSON válido."
          : e instanceof Error
            ? e.message
            : "Não foi possível ler o arquivo.",
      );
      if (importInput.current) importInput.current.value = "";
    }
  }
  async function saveImport() {
    if (!imported || saving) return;
    setSaving(true);
    setImportError("");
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
      if (importInput.current) importInput.current.value = "";
      focusResults.current = true;
      setDetail(null);
      setDetailAttempt((value) => value + 1);
      setSelectedId(result.id);
      setPage(1);
      setQuery("");
      setFilters(emptyFilters);
      setPeriodError("");
      setAttempt((value) => value + 1);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : "Não foi possível importar a aplicação.");
    } finally {
      setSaving(false);
    }
  }
  async function openEditor() {
    if (!detail || editing) return;
    setEditing(true);
    setEditorError("");
    try {
      const response = await fetch(`/assessments/${encodeURIComponent(detail.id)}/edit`);
      const current = await readApiResponse<{ payload: AssessmentInput; revision: number }>(
        response,
      );
      setEditor({ initial: current.payload, id: detail.id, revision: current.revision });
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : "Não foi possível abrir a edição.");
    } finally {
      setEditing(false);
    }
  }
  if (editor)
    return (
      <div className="page-shell">
        <div
          className="bank-panel assessment-panel dashboard-panel"
          aria-labelledby="assessment-editor-heading"
        >
          <AssessmentEditor
            {...editor}
            onCancel={() => {
              if (editor.id) focusResults.current = true;
              else focusNewAssessment.current = true;
              setEditor(null);
            }}
            onSaved={(id) => {
              setEditor(null);
              focusResults.current = true;
              setDetail(null);
              setDetailAttempt((value) => value + 1);
              setSelectedId(id);
              setQuery("");
              setFilters(emptyFilters);
              setPeriodError("");
              setPage(1);
              setComparison([]);
              setAttempt((value) => value + 1);
              setNotice("Avaliação salva e resultados recalculados.");
            }}
          />
        </div>
      </div>
    );
  return (
    <div className="page-shell">
      <div
        className="bank-panel assessment-panel dashboard-panel"
        aria-label="Avaliações"
      >
        <PageHeader
          eyebrow="Gestão pedagógica"
          title="Avaliações"
          description="Crie avaliações e acompanhe os resultados por escola e turma."
          actions={
          <div className="dashboard-actions">
            {!demo && (
              <button
                ref={newAssessmentButton}
                type="button"
                className="filter-primary"
                disabled={saving || editing}
                onClick={startAssessment}
              >
                Nova avaliação
              </button>
            )}
            <button
              type="button"
              className="filter-secondary"
              disabled={saving || editing}
              onClick={toggleDemo}
            >
              {demo ? "Voltar às avaliações" : "Ver demonstração"}
            </button>
          </div>
          }
        />
        {demo && (
          <div className="dashboard-demo-notice" role="status">
            <strong>Você está em uma demonstração.</strong>
            <span>Dados fictícios, apenas nesta tela. Nada é gravado no banco.</span>
          </div>
        )}
        {!demo && (
          <details className="assessment-import" ref={importDisclosure}>
            <summary>Importar aplicação</summary>
            <p>
              Use o arquivo JSON de até 2 MB exportado pelo sistema principal com as questões,
              os gabaritos e as respostas da aplicação.
            </p>
            <label>
              Arquivo de avaliação
              <input
                ref={importInput}
                type="file"
                accept=".json,application/json"
                onChange={(event) => void chooseImport(event)}
                disabled={saving}
              />
            </label>
            {importName && <p role="status">Arquivo selecionado: {importName}</p>}
            {importError && <p className="feedback error" role="alert">{importError}</p>}
            <button
              type="button"
              className="filter-primary"
              disabled={!imported || saving}
              onClick={() => void saveImport()}
            >
              {saving ? "Importando…" : "Importar e corrigir respostas"}
            </button>
          </details>
        )}
        <form className="bank-filters assessment-filters" onSubmit={search}>
          {(
            [
              ["schoolId", "Escola"],
              ["classId", "Turma"],
              ["from", "Data inicial"],
              ["to", "Data final"],
            ] as const
          ).map(([key, label]) =>
            key === "schoolId" || key === "classId" ? (
              <label key={key}>
                {label}
                <select
                  ref={key === "schoolId" ? schoolFilterSelect : undefined}
                  value={filters[key]}
                  onChange={({ currentTarget }) => {
                    const value = currentTarget.value;
                    setFilters((current) => ({ ...current, [key]: value, ...(key === "schoolId" ? { classId: "" } : {}) }));
                  }}
                >
                  <option value="">{key === "schoolId" ? "Todas as escolas" : "Todas as turmas"}</option>
                  {filterOptions[key].map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
            <label key={key}>
              {label}
              <input
                type="date"
                value={filters[key]}
                aria-invalid={key === "to" && !!periodError ? true : undefined}
                aria-describedby={key === "to" && periodError ? "assessment-period-error" : undefined}
                onChange={({ currentTarget }) => {
                  const value = currentTarget.value;
                  setFilters((current) => ({ ...current, [key]: value }));
                  if (key === "from" || key === "to") setPeriodError("");
                }}
              />
            </label>
            ),
          )}
          {periodError && (
            <p id="assessment-period-error" className="feedback error" role="alert">
              {periodError}
            </p>
          )}
          <div className="bank-actions">
            <button type="submit" className="filter-primary search-action">
              <BrandIcon name="search" />
              Aplicar filtros
            </button>
            <button
              type="button"
              className="filter-secondary"
              disabled={!query && !Object.values(filters).some(Boolean)}
              onClick={clearFilters}
            >
              Limpar filtros
            </button>
          </div>
        </form>
        {listError && (
          <div className="feedback error">
            <p role="alert">{listError}</p>
            <button type="button" onClick={() => setAttempt((value) => value + 1)}>
              Tentar novamente
            </button>
          </div>
        )}
        {notice && (
          <p role="status" className="feedback success">
            {notice}
          </p>
        )}
        <div className="dashboard-list-heading">
          <h2>Aplicações</h2>
          <span className="list-status" role="status">
            {loading && "Carregando aplicações…"}
            {!loading && listError && visibleData && "Exibindo a última consulta concluída."}
            {!loading && !listError && visibleData &&
              (visibleData.total === 1 ? "1 aplicação" : `${visibleData.total} aplicações`)}
          </span>
        </div>
        {visibleData && (
          <>
            {!visibleData.total && !listError && !loading && (
              <div className="dashboard-empty">
                <h3>{query ? "Nenhuma aplicação para estes filtros" : "Não há aplicações"}</h3>
                <p>
                  {query
                    ? "Altere os filtros ou limpe a busca para consultar todas as aplicações."
                    : "Crie uma avaliação ou importe uma aplicação para consultar os resultados."}
                </p>
                <div className="empty-actions">
                  {query ? (
                    <button type="button" onClick={clearFilters}>Limpar filtros</button>
                  ) : (
                    <button type="button" onClick={openImport}>Importar aplicação</button>
                  )}
                </div>
              </div>
            )}
            <div className="assessment-applications">
              {visibleData.applications.map((application) => (
                <button
                  type="button"
                  key={application.id}
                  aria-pressed={selectedId === application.id}
                  onClick={() => openApplication(application.id)}
                >
                  <strong>{application.title}</strong>
                  <span>
                    {names.class(application.classId)} · {names.school(application.schoolId)} ·{" "}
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
                disabled={visibleData.page <= 1 || loading}
                onClick={() => setPage(visibleData.page - 1)}
                >
                  Página anterior
                </button>
                <span>
                  Página {visibleData.page} de{" "}
                  {Math.max(1, Math.ceil(visibleData.total / visibleData.pageSize))}
                </span>
                <button
                  type="button"
                  disabled={visibleData.page * visibleData.pageSize >= visibleData.total || loading}
                  onClick={() => setPage(visibleData.page + 1)}
                >
                  Próxima página
                </button>
              </nav>
            )}
          </>
        )}
        {selectedId && !detail && !detailError && <p role="status">Carregando resultados…</p>}
        {detailError && (
          <div className="feedback error">
            <p role="alert">{detailError}</p>
            <button type="button" onClick={() => openApplication(selectedId)}>
              Tentar abrir resultados novamente
            </button>
          </div>
        )}
        {editorError && <p className="feedback error" role="alert">{editorError}</p>}
        {detail && (
          <AssessmentDashboard
            key={`${detail.id}-${detail.revision ?? 1}`}
            detail={detail}
            demo={demo}
            headingRef={resultsHeading}
            editing={editing}
            onOpenApplication={openApplication}
            onEdit={!demo ? () => void openEditor() : undefined}
            comparisonFull={
              comparison.some((item) => item.id === detail.id) || comparison.length >= 2
            }
            onCompare={() => setComparison((current) => [...current, detail])}
          />
        )}
        <AssessmentComparison applications={comparison} onClear={() => setComparison([])} />
      </div>
    </div>
  );
}
