import { useDashboardSettings } from "../hooks/useDashboardSettings.js";
import { useEffect, useId, useRef, useState, type Ref } from "react";
import type { AssessmentDetail, AssessmentGroup } from "../types/assessment.js";
import {
  assessmentReportCsv,
  formatPercentage,
  needsAttention,
  percentage,
  relatedQuestions,
} from "../utils/assessment-dashboard.js";
import { AssessmentAlerts, AssessmentHistory } from "./AssessmentInsights.js";
import { BrandIcon } from "./BrandIcon.js";
import { useRegistryNames } from "../lib/registry.js";
import { plural } from "../utils/plural.js";

function AssessmentResultTable({
  title,
  rows,
  headingRef,
}: {
  title: string;
  rows: AssessmentGroup[];
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const headingId = useId();
  return (
    <section className="assessment-report">
      <h3 id={headingId} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
        {title}
      </h3>
      {!rows.length ? (
        <p>Nenhuma informação cadastrada nesta dimensão.</p>
      ) : (
        <div className="assessment-table-scroll" role="region" aria-labelledby={headingId} tabIndex={0}>
          <table>
            <caption className="sr-only">{title}: acertos, erros, omissões e tempo médio</caption>
            <thead>
              <tr>
                <th scope="col">Identificação</th>
                <th scope="col">Acertos</th>
                <th scope="col">Erros</th>
                <th scope="col">Em branco</th>
                <th scope="col">Desempenho</th>
                <th scope="col">Tempo médio</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    {row.prompt ?? row.id}
                    {row.distribution && (
                      <small>
                        {Object.entries(row.distribution)
                          .map(([label, count]) => `${label}: ${count}`)
                          .join(" · ")}
                      </small>
                    )}
                  </th>
                  <td>{row.correct}</td>
                  <td>{row.incorrect}</td>
                  <td>{row.omitted}</td>
                  <td>
                    <meter
                      min={0}
                      max={100}
                      value={row.percentage}
                      aria-hidden="true"
                    />{" "}
                    {formatPercentage(row.percentage)}
                  </td>
                  <td>
                    {row.averageDurationMs === null
                      ? "Não informado"
                      : `${(row.averageDurationMs / 1000).toLocaleString("pt-BR")} s`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type View = "overview" | "students" | "questions" | "skills" | "descriptors" | "alerts" | "history";
const views: Array<[View, string]> = [
  ["overview", "Visão geral"],
  ["alerts", "Alertas"],
  ["history", "Histórico"],
  ["students", "Estudantes"],
  ["questions", "Questões"],
  ["skills", "Habilidades BNCC"],
  ["descriptors", "Descritores"],
];

export function AssessmentDashboard({
  detail,
  demo,
  onCompare,
  comparisonFull,
  onEdit,
  onOpenApplication,
  headingRef,
  editing = false,
}: {
  onEdit?: () => void;
  onOpenApplication: (id: string) => void;
  headingRef?: Ref<HTMLHeadingElement>;
  editing?: boolean;
  detail: AssessmentDetail;
  demo: boolean;
  onCompare: () => void;
  comparisonFull: boolean;
}) {
  const [view, setView] = useState<View>("overview");
  const names = useRegistryNames();
  const settings = useDashboardSettings(detail.schoolId, demo);
  const threshold = settings.effective.attentionThreshold;
  const [focusQuestion, setFocusQuestion] = useState<string | null>(null);
  const [dimension, setDimension] = useState<"skills" | "descriptors">("skills");
  const [studentQuery, setStudentQuery] = useState("");
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [focusGroup, setFocusGroup] = useState<{
    dimension: "skills" | "descriptors";
    id: string;
  } | null>(null);
  const groupTrigger = useRef<HTMLButtonElement>(null);
  const overviewButton = useRef<HTMLButtonElement>(null);
  const relatedHeading = useRef<HTMLHeadingElement>(null);
  const questionsHeading = useRef<HTMLHeadingElement>(null);
  const relatedId = useId();

  useEffect(() => {
    if (focusGroup) relatedHeading.current?.focus();
    else if (focusQuestion) questionsHeading.current?.focus();
  }, [focusGroup, focusQuestion]);

  const { summary } = detail.results;
  const groups = [...detail.results[dimension]].sort(
    (a, b) => a.percentage - b.percentage || a.id.localeCompare(b.id),
  );
  const attention = groups.filter(
    (group) =>
      group.total >= settings.effective.minimumResponses && needsAttention(group, threshold),
  );
  const students = detail.results.students.filter(
    (student) =>
      student.id.toLocaleLowerCase("pt-BR").includes(studentQuery.toLocaleLowerCase("pt-BR")) &&
      (!onlyAttention || needsAttention(student, threshold)),
  );
  const correct = percentage(summary.correct, summary.total);
  const incorrect = percentage(summary.incorrect, summary.total);
  function downloadReport() {
    const url = URL.createObjectURL(
      new Blob([assessmentReportCsv(detail)], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${demo ? "demonstracao-" : ""}relatorio-${detail.id}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="dashboard-detail" aria-label="Resultados da aplicação">
      <div className="dashboard-detail-heading">
        <div>
          <p className="dashboard-eyebrow">RESULTADOS DA APLICAÇÃO</p>
          <h2 id="assessment-results-heading" ref={headingRef} tabIndex={-1}>
            {detail.title}
          </h2>
          <p>
            {names.class(detail.classId)} · {names.school(detail.schoolId)} · {detail.appliedAt.split("-").reverse().join("/")}
          </p>
        </div>
        <div className="dashboard-actions">
          {onEdit && (
            <button type="button" aria-disabled={editing} onClick={editing ? undefined : onEdit}>
              {editing ? "Abrindo editor…" : "Editar avaliação"}
            </button>
          )}
          <button type="button" disabled={comparisonFull} onClick={onCompare}>
            Comparar aplicação
          </button>
          <button type="button" onClick={downloadReport}>
            Baixar relatório CSV
          </button>
        </div>
      </div>
      <div className="assessment-metrics dashboard-metrics">
        <div>
          <span className="dashboard-metric-label">
            Desempenho geral
            <BrandIcon name="chart" />
          </span>
          <strong>{formatPercentage(correct)}</strong>
          <small>
            {summary.correct} acertos em {summary.total} respostas esperadas
          </small>
        </div>
        <div>
          <span className="dashboard-metric-label">
            Estudantes
            <BrandIcon name="students" />
          </span>
          <strong>{detail.results.students.length}</strong>
          <small>nesta aplicação</small>
        </div>
        <div>
          <span className="dashboard-metric-label">
            Questões
            <BrandIcon name="questions" />
          </span>
          <strong>{detail.results.questions.length}</strong>
          <small>com gabarito registrado</small>
        </div>
        <div>
          <span className="dashboard-metric-label">
            Em branco
            <BrandIcon name="omissions" />
          </span>
          <strong>{formatPercentage(percentage(summary.omitted, summary.total))}</strong>
          <small>{summary.omitted} respostas não informadas</small>
        </div>
      </div>
      <nav className="dashboard-views" aria-label="Visões dos resultados">
        {views.map(([key, label]) => (
          <button
            type="button"
            key={key}
            ref={key === "overview" ? overviewButton : undefined}
            aria-pressed={view === key}
            onClick={() => {
              setView(key);
              setFocusGroup(null);
              setFocusQuestion(null);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {view === "overview" && (
        <>
          <div className="dashboard-charts">
            <section className="dashboard-card">
              <h3>Distribuição das respostas</h3>
              <p>Acertos, erros e omissões no mesmo total.</p>
              <div className="dashboard-distribution">
                <div
                  className="dashboard-donut"
                  role="img"
                  aria-label={`${summary.total} respostas: ${summary.correct} acertos, ${summary.incorrect} erros e ${summary.omitted} respostas em branco`}
                  style={{
                    background: summary.total
                      ? `conic-gradient(var(--chart-correct, #347b5a) 0 ${correct}%, var(--chart-incorrect, #c16847) ${correct}% ${correct + incorrect}%, var(--chart-omitted, #e1dce9) ${correct + incorrect}% 100%)`
                      : "var(--chart-omitted, #e1dce9)",
                  }}
                >
                  <div>
                    <strong>{summary.total}</strong>
                    <span>respostas</span>
                  </div>
                </div>
                <ul className="dashboard-legend">
                  <li>
                    <i className="legend-correct" aria-hidden="true" />
                    <span>Acertos</span>
                    <strong>{summary.correct}</strong>
                  </li>
                  <li>
                    <i className="legend-incorrect" aria-hidden="true" />
                    <span>Erros</span>
                    <strong>{summary.incorrect}</strong>
                  </li>
                  <li>
                    <i className="legend-omitted" aria-hidden="true" />
                    <span>Em branco</span>
                    <strong>{summary.omitted}</strong>
                  </li>
                </ul>
              </div>
            </section>
            <section className="dashboard-card">
              <div className="dashboard-card-heading">
                <h3>Mapa de desempenho</h3>
                <label>
                  <span className="sr-only">Dimensão do mapa de desempenho</span>
                  <select
                    value={dimension}
                    onChange={(event) => {
                      setDimension(event.currentTarget.value as typeof dimension);
                      setFocusGroup(null);
                    }}
                  >
                    <option value="skills">Habilidades BNCC</option>
                    <option value="descriptors">Descritores</option>
                  </select>
                </label>
              </div>
              <p>Selecione um item para consultar as questões relacionadas.</p>
              {!groups.length && <p>Esta aplicação ainda não possui dados nesta dimensão.</p>}
              <div className="dashboard-bars">
                {groups.map((group) => {
                  const selected = focusGroup?.id === group.id && focusGroup.dimension === dimension;
                  const belowThreshold = needsAttention(group, threshold);
                  return (
                    <button
                      type="button"
                      key={group.id}
                      className={belowThreshold ? "dashboard-bar attention" : "dashboard-bar"}
                      aria-pressed={selected}
                      aria-controls={selected ? relatedId : undefined}
                      onClick={(event) => {
                        groupTrigger.current = event.currentTarget;
                        setFocusGroup({ dimension, id: group.id });
                      }}
                    >
                      <span>
                        {group.id}
                        {belowThreshold && <small>Abaixo da referência</small>}
                      </span>
                      <strong>{formatPercentage(group.percentage)}</strong>
                      <span className="dashboard-bar-track" aria-hidden="true">
                        <i style={{ width: `${group.percentage}%` }} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
          <section className="dashboard-card dashboard-attention">
            <div>
              <p className="dashboard-eyebrow">PONTOS PARA ACOMPANHAR</p>
              <h3>
                {attention.length
                  ? `${dimension === "skills" ? plural(attention.length, "habilidade", "habilidades") : plural(attention.length, "descritor", "descritores")} abaixo da referência`
                  : "Nenhum item abaixo da referência"}
              </h3>
              <p>
                Referência descritiva; mínimo de {settings.effective.minimumResponses} observações.
                Confira e salve as regras na aba Alertas.
              </p>
            </div>
            <label>
              Referência de acertos
              <select
                value={threshold}
                disabled={settings.busy}
                onChange={(event) => {
                  const value = Number(event.currentTarget.value);
                  settings.setConfig((current) => ({
                    ...current,
                    attentionThreshold: value,
                    criticalThreshold: Math.min(current.criticalThreshold, value),
                  }));
                }}
              >
                {[...new Set([40, 50, 60, 70, 80, threshold])]
                  .sort((a, b) => a - b)
                  .map((value) => (
                    <option value={value} key={value}>
                      {value}%
                    </option>
                  ))}
              </select>
            </label>
            {!!attention.length && (
              <ul>
                {attention.map((group) => (
                  <li key={group.id}>
                    <strong>{group.id}</strong>
                    <span>
                      {formatPercentage(group.percentage)} · {group.correct} de {group.total}{" "}
                      oportunidades
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {focusGroup && (
            <section id={relatedId} className="dashboard-card" aria-label="Questões relacionadas">
              <div className="dashboard-card-heading">
                <h3 ref={relatedHeading} tabIndex={-1}>
                  Questões relacionadas a {focusGroup.id}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setFocusGroup(null);
                    (groupTrigger.current ?? overviewButton.current)?.focus();
                  }}
                >
                  Fechar questões relacionadas
                </button>
              </div>
              <AssessmentResultTable
                title="Questões relacionadas"
                rows={relatedQuestions(detail, focusGroup.dimension, focusGroup.id)}
              />
            </section>
          )}
        </>
      )}
      {view === "students" && (
        <>
          <div className="dashboard-student-filters">
            <label>
              Pesquisar estudante
              <input
                type="search"
                value={studentQuery}
                onChange={(event) => setStudentQuery(event.currentTarget.value)}
                placeholder="Identificador do estudante"
              />
            </label>
            <label className="dashboard-checkbox">
              <input
                type="checkbox"
                checked={onlyAttention}
                onChange={(event) => setOnlyAttention(event.currentTarget.checked)}
              />{" "}
              Abaixo de {threshold}% de acertos
            </label>
          </div>
          <AssessmentResultTable title="Desempenho por estudante" rows={students} />
        </>
      )}
      {view === "alerts" && (
        <AssessmentAlerts
          detail={detail}
          settings={settings}
          onInspect={(alert) => {
            groupTrigger.current = null;
            if (alert.dimension === "questions") {
              setFocusQuestion(alert.targetId);
              setView("questions");
            } else {
              setDimension(alert.dimension);
              setFocusGroup({ dimension: alert.dimension, id: alert.targetId });
              setView("overview");
            }
          }}
        />
      )}
      {view === "history" && (
        <AssessmentHistory detail={detail} demo={demo} onOpen={onOpenApplication} />
      )}
      {view === "questions" && (
        <>
          {focusQuestion && (
            <button
              type="button"
              onClick={() => {
                setFocusQuestion(null);
                questionsHeading.current?.focus();
              }}
            >
              Mostrar todas as questões
            </button>
          )}
          <AssessmentResultTable
            title="Desempenho e alternativas por questão"
            headingRef={questionsHeading}
            rows={detail.results.questions.filter(
              (row) => !focusQuestion || row.id === focusQuestion,
            )}
          />
        </>
      )}
      {view === "skills" && (
        <AssessmentResultTable
          title="Desempenho por habilidade BNCC"
          rows={detail.results.skills}
        />
      )}
      {view === "descriptors" && (
        <AssessmentResultTable title="Desempenho por descritor" rows={detail.results.descriptors} />
      )}
    </section>
  );
}

export function AssessmentComparison({
  applications,
  onClear,
}: {
  applications: AssessmentDetail[];
  onClear: () => void;
}) {
  const names = useRegistryNames();
  if (!applications.length) return null;
  const first = applications[0]!;
  const second = applications[1];
  return (
    <section className="assessment-comparison">
      <div className="dashboard-card-heading">
        <div>
          <p className="dashboard-eyebrow">ANÁLISE COMPARATIVA</p>
          <h2>Comparação de aplicações</h2>
        </div>
        <button type="button" onClick={onClear}>
          Limpar comparação
        </button>
      </div>
      <p>{applications.map((item) => item.title).join(" × ")}</p>
      {!second ? (
        <p>Abra outra aplicação e selecione “Comparar aplicação”.</p>
      ) : (
        <>
          <div className="dashboard-comparison-summary">
            <strong>
              {(
                second.results.summary.percentage - first.results.summary.percentage
              ).toLocaleString("pt-BR", { signDisplay: "always", maximumFractionDigits: 2 })}{" "}
              p.p.
            </strong>
            <span>Diferença de acertos da segunda aplicação em relação à primeira.</span>
          </div>
          <AssessmentResultTable
            title="Resultados lado a lado"
            rows={applications.map((item) => ({
              id: `${item.title} · ${names.class(item.classId)} · ${item.appliedAt}`,
              ...item.results.summary,
            }))}
          />
          {applications.map((item) => (
            <div key={item.id}>
              <AssessmentResultTable
                title={`${item.title} — habilidades`}
                rows={item.results.skills}
              />
              <AssessmentResultTable
                title={`${item.title} — descritores`}
                rows={item.results.descriptors}
              />
            </div>
          ))}
        </>
      )}
      <p className="dashboard-footnote">
        Aplicações com questões diferentes não medem necessariamente a mesma aprendizagem. Os
        resultados são descritivos.
      </p>
    </section>
  );
}
