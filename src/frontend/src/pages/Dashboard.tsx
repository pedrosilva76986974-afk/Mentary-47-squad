import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon.js";
import { Alert, Badge, BarList, EmptyState, PageHeader, Panel, Skeleton, StatCard, TrendChart, percent } from "../components/ui.js";
import { errorText, getJson } from "../lib/api.js";
import { GAP_THRESHOLD, aggregate, formatDate, mergeGroups, useAssessmentData } from "../lib/assessments.js";
import { useRegistryNames } from "../lib/registry.js";
import { useDocumentHistory } from "../lib/document-history.js";
import { Link } from "../lib/router.js";
import { plural } from "../utils/plural.js";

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

type ServerExtraction = { id: string; fileName: string; processedAt: string; pending: number };
type PendingPlan = { id: string; schoolId: string; classId: string; title: string; createdAt: string };

/** Trabalho que espera uma pessoa, lido do servidor (vale para qualquer navegador). */
function useWorkQueue() {
  const [reviews, setReviews] = useState<{ total: number; pending: { questions: number; documents: number }; items: ServerExtraction[] } | null>(null);
  const [plans, setPlans] = useState<PendingPlan[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    getJson<{ total: number; pending?: { questions: number; documents: number }; extractions: ServerExtraction[] }>("/documents?page=1&pageSize=50", controller.signal)
      .then((data) => setReviews({
        total: data.total,
        pending: data.pending ?? { questions: 0, documents: 0 },
        items: data.extractions.filter((item) => item.pending > 0).slice(0, 5),
      }))
      .catch((e: unknown) => !controller.signal.aborted && setError(errorText(e)));
    getJson<{ plans: PendingPlan[] }>("/recovery-plans?status=pending", controller.signal)
      .then((data) => setPlans(data.plans))
      .catch((e: unknown) => !controller.signal.aborted && setError(errorText(e)));
    return () => controller.abort();
  }, []);
  return { reviews, plans, error };
}

const count = (value: number | undefined, one: string, many: string) =>
  value === undefined ? "…" : `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;

export function Dashboard() {
  const history = useDocumentHistory();
  const bank = useBankTotal();
  const { applications, details, error } = useAssessmentData(true);
  const names = useRegistryNames();
  const work = useWorkQueue();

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
  const pendingQuestions = work.reviews?.pending.questions;
  const pendingPlans = work.plans?.length;
  const loading = (value: unknown) => (value === undefined ? (work.error ? "—" : "…") : value);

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
        <StatCard label="Questões para revisar" value={loading(pendingQuestions) as string} hint={work.reviews ? `Em ${count(work.reviews.pending.documents, "documento", "documentos")}` : "Aguardando validação humana"} icon="clock" tone={pendingQuestions ? "warning" : "default"} />
        <StatCard label="Planos para aprovar" value={loading(pendingPlans) as string} hint="Planos de recomposição gerados pela IA" icon="gap" tone={pendingPlans ? "warning" : "default"} />
        <StatCard label="Documentos importados" value={loading(work.reviews?.total) as string} hint="Extrações ativas no servidor" icon="file" />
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
        <Panel title="O que fazer agora">
          <ul className="quick-actions">
            {!!pendingQuestions && <li><Link to="/revisao?situacao=pendentes"><Icon name="review" /> <span>Revisar {count(pendingQuestions, "questão", "questões")}</span><Badge tone="warning">{count(work.reviews?.pending.documents, "doc.", "docs.")}</Badge><Icon name="arrow" size={16} /></Link></li>}
            {!!pendingPlans && <li><Link to={pendingPlans === 1 ? `/planos?plano=${encodeURIComponent(work.plans![0].id)}` : "/planos"}><Icon name="gap" /> <span>Aprovar {count(pendingPlans, "plano", "planos")} de recomposição</span><Icon name="arrow" size={16} /></Link></li>}
            {!!attention.length && <li><Link to="/lacunas"><Icon name="chart" /> <span>Ver {count(attention.length, "habilidade", "habilidades")} abaixo de {GAP_THRESHOLD}%</span><Icon name="arrow" size={16} /></Link></li>}
            <li><Link to="/extrator"><Icon name="upload" /> <span>Importar prova ou lista</span><Icon name="arrow" size={16} /></Link></li>
            <li><Link to="/avaliacoes"><Icon name="assessment" /> <span>Importar aplicação</span><Icon name="arrow" size={16} /></Link></li>
          </ul>
        </Panel>
      </div>

      <div className="grid grid--2">
        <Panel title="Questões aguardando revisão" actions={<Link to="/revisao?situacao=pendentes" className="link">Ver todas</Link>}>
          {!work.reviews ? (
            work.error ? <p className="muted">Não foi possível consultar as revisões.</p> : <Skeleton lines={4} />
          ) : work.reviews.items.length === 0 ? (
            <EmptyState icon="check" title="Nenhuma revisão pendente">Documentos importados com questões em revisão aparecem aqui.</EmptyState>
          ) : (
            <ul className="row-list">
              {work.reviews.items.map((item) => (
                <li key={item.id}>
                  <Link to={`/revisao?review=${encodeURIComponent(item.id)}`} className="row-list__item">
                    <span className="row-list__main">
                      <strong>{item.fileName}</strong>
                      <span>Importado em {formatDate(item.processedAt)}</span>
                    </span>
                    <Badge tone="warning">{count(item.pending, "pendente", "pendentes")}</Badge>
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
              ...history.map((item) => ({ key: `d-${item.id}`, date: item.updatedAt, icon: "file" as const, text: `${item.fileName} — ${plural(item.questionCount, "questão extraída", "questões extraídas")}`, to: `/revisao?review=${encodeURIComponent(item.id)}` })),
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
