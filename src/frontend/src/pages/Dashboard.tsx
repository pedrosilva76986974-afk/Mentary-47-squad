import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon.js";
import { Alert, Badge, BarList, EmptyState, PageHeader, Panel, Skeleton, StatCard, TrendChart, percent } from "../components/ui.js";
import { errorText, getJson } from "../lib/api.js";
import { GAP_THRESHOLD, aggregate, formatDate, mergeGroups, useAssessmentData } from "../lib/assessments.js";
import { useRegistryNames } from "../lib/registry.js";
import { useDocumentHistory } from "../lib/document-history.js";
import { Link } from "../lib/router.js";

function useBankTotal() {
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    getJson<{ total: number }>("/questions?page=1&pageSize=1", controller.signal)
      .then((data) => setTotal(data.total))
      .catch((e: unknown) => !controller.signal.aborted && setError(errorText(e)));
    return () => controller.abort();
  }, []);
  return { total, error };
}

export function Dashboard() {
  const history = useDocumentHistory();
  const bank = useBankTotal();
  const { applications, details, error } = useAssessmentData(true);
  const names = useRegistryNames();

  const docs = useMemo(
    () => ({
      extracted: history.reduce((sum, item) => sum + item.questionCount, 0),
      pending: history.reduce((sum, item) => sum + item.pending, 0),
      approved: history.reduce((sum, item) => sum + item.approved, 0),
    }),
    [history],
  );
  const overall = applications ? aggregate(applications) : null;
  const trend = useMemo(
    () =>
      [...(applications ?? [])]
        .sort((a, b) => a.appliedAt.localeCompare(b.appliedAt))
        .slice(-12)
        .map((item) => ({ label: formatDate(item.appliedAt), value: item.summary.percentage })),
    [applications],
  );
  const attention = useMemo(
    () =>
      mergeGroups((details ?? []).flatMap((detail) => detail.results.skills))
        .filter((item) => item.total > 0 && item.percentage < GAP_THRESHOLD)
        .sort((a, b) => a.percentage - b.percentage)
        .slice(0, 5),
    [details],
  );
  const pendingDocs = history.filter((item) => item.pending > 0).slice(0, 5);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Visão geral"
        title="Dashboard"
        description="Acompanhe a extração de questões, a revisão pedagógica e os resultados das avaliações."
        actions={
          <>
            <Link to="/banco" className="button button--secondary">Banco de questões</Link>
            <Link to="/extrator" className="button button--primary"><Icon name="upload" size={16} /> Importar documento</Link>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard label="Documentos processados" value={history.length} hint="Importados neste navegador" icon="file" />
        <StatCard label="Questões extraídas" value={docs.extracted} hint="Desses documentos" icon="sparkle" />
        <StatCard label="Pendentes de revisão" value={docs.pending} hint="Aguardando validação humana" icon="clock" tone={docs.pending ? "warning" : "default"} />
        <StatCard label="Questões no banco" value={bank.total ?? (bank.error ? "—" : "…")} hint={bank.error ? "Indisponível no momento" : "Aprovadas e publicadas"} icon="bank" tone="success" />
        <StatCard label="Avaliações aplicadas" value={applications?.length ?? (error ? "—" : "…")} hint="Importadas do sistema principal" icon="assessment" />
        <StatCard
          label="Desempenho médio"
          value={overall && overall.total ? percent(overall.percentage) : "—"}
          hint={overall && overall.total ? `${overall.correct} acertos em ${overall.total} respostas` : "Sem respostas registradas"}
          icon="chart"
        />
      </div>

      {error && <Alert tone="danger" title="Avaliações indisponíveis">{error}</Alert>}

      <div className="grid grid--2-1">
        <Panel title="Evolução do desempenho" description="Percentual de acertos por aplicação, em ordem cronológica.">
          {!applications && !error ? <Skeleton lines={4} /> : <TrendChart points={trend} />}
        </Panel>
        <Panel title="Ações rápidas">
          <ul className="quick-actions">
            <li><Link to="/extrator"><Icon name="upload" /> <span>Importar prova ou lista</span><Icon name="arrow" size={16} /></Link></li>
            <li><Link to="/revisao"><Icon name="review" /> <span>Continuar revisões</span><Icon name="arrow" size={16} /></Link></li>
            <li><Link to="/avaliacoes"><Icon name="assessment" /> <span>Importar aplicação</span><Icon name="arrow" size={16} /></Link></li>
            <li><Link to="/lacunas"><Icon name="gap" /> <span>Ver lacunas de aprendizagem</span><Icon name="arrow" size={16} /></Link></li>
          </ul>
        </Panel>
      </div>

      <div className="grid grid--2">
        <Panel title="Questões aguardando revisão" actions={<Link to="/revisao" className="link">Ver todas</Link>}>
          {pendingDocs.length === 0 ? (
            <EmptyState icon="check" title="Nenhuma revisão pendente">Documentos importados com questões em revisão aparecem aqui.</EmptyState>
          ) : (
            <ul className="row-list">
              {pendingDocs.map((item) => (
                <li key={item.id}>
                  <Link to={`/revisao?review=${encodeURIComponent(item.id)}`} className="row-list__item">
                    <span className="row-list__main">
                      <strong>{item.fileName}</strong>
                      <span>Importado em {formatDate(item.importedAt)}</span>
                    </span>
                    <Badge tone="warning">{item.pending} pendente(s)</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Habilidades que precisam de atenção" description={`Habilidades BNCC com menos de ${GAP_THRESHOLD}% de acertos.`} actions={<Link to="/lacunas" className="link">Detalhar</Link>}>
          {!details && !error ? (
            <Skeleton lines={4} />
          ) : (
            <BarList
              items={attention.map((item) => ({ id: item.id, label: item.id, value: item.percentage, detail: `${item.correct} de ${item.total} respostas corretas` }))}
              empty={applications?.length ? "Nenhuma habilidade abaixo do limite nas aplicações importadas." : "Importe aplicações para identificar habilidades críticas."}
            />
          )}
        </Panel>
      </div>

      <Panel title="Atividades recentes">
        {history.length === 0 && !applications?.length ? (
          <EmptyState icon="clock" title="Sem atividades ainda">Importe um documento ou uma aplicação para começar.</EmptyState>
        ) : (
          <ul className="timeline">
            {[
              ...history.map((item) => ({ key: `d-${item.id}`, date: item.updatedAt, icon: "file" as const, text: `${item.fileName} — ${item.questionCount} questão(ões) extraída(s)`, to: `/revisao?review=${encodeURIComponent(item.id)}` })),
              ...(applications ?? []).map((item) => ({ key: `a-${item.id}`, date: item.appliedAt, icon: "assessment" as const, text: `${item.title} — ${names.classLabel(item.schoolId, item.classId)}, ${percent(item.summary.percentage)} de acertos`, to: `/avaliacoes?id=${encodeURIComponent(item.id)}` })),
            ]
              .sort((a, b) => b.date.localeCompare(a.date))
              .slice(0, 8)
              .map((item) => (
                <li key={item.key}>
                  <span className="timeline__icon"><Icon name={item.icon} size={14} /></span>
                  <Link to={item.to}>{item.text}</Link>
                  <time dateTime={item.date}>{formatDate(item.date)}</time>
                </li>
              ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
