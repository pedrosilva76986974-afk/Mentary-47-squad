import type { useDashboardSettings } from "../hooks/useDashboardSettings.js";
import { useEffect, useState } from "react";
import type { AssessmentDetail, AssessmentTimeline } from "../types/assessment.js";
import {
  assessmentAlerts,
  validDashboardConfig,
  type AssessmentAlert,
} from "../utils/assessment-alerts.js";
import { readApiResponse } from "../utils/api-response.js";
import { formatPercentage } from "../utils/assessment-dashboard.js";

export function AssessmentAlerts({
  detail,
  settings,
  onInspect,
}: {
  detail: AssessmentDetail;
  settings: ReturnType<typeof useDashboardSettings>;
  onInspect: (alert: AssessmentAlert) => void;
}) {
  const [filter, setFilter] = useState("all");
  const [visibleLimit, setVisibleLimit] = useState(30);
  const alerts = assessmentAlerts(detail, settings.effective);
  const visible = alerts.filter((alert) => filter === "all" || alert.level === filter);
  return (
    <section className="dashboard-card">
      <h3>Alertas e regras de atenção</h3>
      <p>
        Indicadores descritivos para orientar a conferência. Eles não são diagnóstico de
        aprendizagem nem prova de defeito na questão.
      </p>
      <details>
        <summary>Configurar regras da escola</summary>
        <div className="assessment-form-grid">
          {(
            [
              ["criticalThreshold", "Acertos: abaixo deste % é prioridade"],
              ["attentionThreshold", "Acertos: abaixo deste % merece atenção"],
              ["minimumResponses", "Mínimo de observações"],
              ["omissionThreshold", "Em branco: alertar a partir deste %"],
              ["rareAlternativeThreshold", "Alternativa: alertar abaixo deste %"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min={key === "minimumResponses" ? 1 : 0}
                max={key === "minimumResponses" ? 10000 : 100}
                step={1}
                disabled={settings.busy}
                value={settings.config[key]}
                onChange={({ currentTarget }) =>
                  settings.setConfig((current) => ({
                    ...current,
                    [key]: Number(currentTarget.value),
                  }))
                }
              />
            </label>
          ))}
        </div>
        <div className="dashboard-actions">
          <button type="button" disabled={settings.busy} onClick={() => void settings.save()}>
            Salvar regras
          </button>
          <button type="button" disabled={settings.busy} onClick={settings.reload}>
            Recarregar regras salvas
          </button>
        </div>
      </details>
      {settings.message && <p role="status">{settings.message}</p>}
      {!validDashboardConfig(settings.config) && (
        <p role="alert">
          As regras em edição são inválidas; os alertas continuam usando as últimas regras válidas.
        </p>
      )}
      <label>
        Filtrar alertas
        <select
          aria-label="Filtrar alertas"
          value={filter}
          onChange={({ currentTarget }) => {
            setFilter(currentTarget.value);
            setVisibleLimit(30);
          }}
        >
          <option value="all">Todos ({alerts.length})</option>
          <option value="priority">Prioridade</option>
          <option value="attention">Atenção</option>
          <option value="sample">Amostra insuficiente</option>
        </select>
      </label>
      {!visible.length && <p>Nenhum alerta neste filtro.</p>}
      <ul className="assessment-alert-list">
        {visible.slice(0, visibleLimit).map((alert) => (
          <li key={alert.id}>
            <span className={`assessment-alert-badge assessment-alert-badge--${alert.level}`}>
              {alert.level === "priority"
                ? "Prioridade"
                : alert.level === "sample"
                  ? "Amostra insuficiente"
                  : "Atenção"}
            </span>
            <strong>{alert.title}</strong>
            <p>{alert.message}</p>
            <button type="button" onClick={() => onInspect(alert)}>
              Consultar dados de origem
            </button>
          </li>
        ))}
      </ul>
      {visible.length > visibleLimit && (
        <button type="button" onClick={() => setVisibleLimit((value) => value + 30)}>
          Mostrar mais alertas ({visibleLimit} de {visible.length})
        </button>
      )}
    </section>
  );
}

export function AssessmentHistory({
  detail,
  demo,
  onOpen,
}: {
  detail: AssessmentDetail;
  demo: boolean;
  onOpen?: (id: string) => void;
}) {
  const [timeline, setTimeline] = useState<AssessmentTimeline | null>(null);
  const [revisions, setRevisions] = useState<
    Array<{ revision: number; reason: string; createdAt: string; summary: { percentage: number } }>
  >([]);
  const [sameQuestions, setSameQuestions] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    void Promise.all([
      fetch(`/assessments/${detail.id}/history`, { signal: controller.signal }).then((response) =>
        readApiResponse<AssessmentTimeline>(response),
      ),
      fetch(`/assessments/${detail.id}/revisions`, { signal: controller.signal }).then((response) =>
        readApiResponse<{ revisions: typeof revisions }>(response),
      ),
    ])
      .then(([history, versions]) => {
        if (!controller.signal.aborted) {
          setTimeline(history);
          setRevisions(versions.revisions);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : "Falha ao consultar o histórico.");
      });
    return () => controller.abort();
  }, [detail.id, demo]);
  const applications =
    timeline?.applications.filter(
      (item) => !sameQuestions || item.questionSet === timeline?.questionSet,
    ) ?? [];
  return (
    <section className="dashboard-card">
      <h3>Histórico da turma</h3>
      <p>
        {detail.classId} · {detail.schoolId}. As versões de uma mesma aplicação não são contadas
        como novas aplicações.
      </p>
      {demo ? (
        <p>
          O histórico real é construído com avaliações salvas. Use a comparação das duas aplicações
          fictícias para explorar a demonstração.
        </p>
      ) : (
        <>
          <label className="dashboard-checkbox">
            <input
              type="checkbox"
              checked={sameQuestions}
              onChange={({ currentTarget }) => setSameQuestions(currentTarget.checked)}
            />{" "}
            Somente aplicações com as mesmas questões e gabaritos
          </label>
          {!sameQuestions && (
            <p>
              Provas diferentes podem ter níveis de dificuldade diferentes. A comparação é somente
              descritiva.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {!timeline && !error && <p role="status">Carregando histórico…</p>}
          {timeline?.truncated && (
            <p>Histórico limitado às 200 aplicações mais recentes da turma.</p>
          )}
          <ol className="assessment-timeline">
            {applications.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={item.id === detail.id ? "true" : undefined}
                  onClick={() => onOpen?.(item.id)}
                >
                  <span>
                    {item.appliedAt.split("-").reverse().join("/")} · {item.title}
                  </span>
                  <strong>{formatPercentage(item.summary.percentage)}</strong>
                  <span className="dashboard-bar-track" aria-hidden="true">
                    <i style={{ width: `${item.summary.percentage}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {timeline && applications.length < 2 && (
            <p>Ainda não há duas aplicações comparáveis neste recorte.</p>
          )}
          <h3>Versões desta aplicação</h3>
          <ul className="assessment-version-list">
            {revisions.map((item) => (
              <li key={item.revision}>
                <strong>Versão {item.revision}</strong>
                <span>
                  {new Date(item.createdAt).toLocaleString("pt-BR")} ·{" "}
                  {formatPercentage(item.summary.percentage)}
                </span>
                <p>{item.reason}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
