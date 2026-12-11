import { useMemo, useState, type ReactNode } from "react";
import { Alert, BarList, EmptyState, PageHeader, Panel, Skeleton, StatCard, percent, performanceTone } from "../components/ui.js";
import { GAP_THRESHOLD, aggregate, classKey, formatDate, mergeGroups, useAssessmentData, type ApplicationDetail, type Group } from "../lib/assessments.js";
import { Link } from "../lib/router.js";
import { useRegistryNames } from "../lib/registry.js";
import { MIN_RESPONSES, questionQuality } from "../utils/question-quality.js";
import { plural } from "../utils/plural.js";

function useFiltered(details: ApplicationDetail[] | null, classFilter: string) {
  return useMemo(() => (details ?? []).filter((detail) => !classFilter || classKey(detail) === classFilter), [details, classFilter]);
}

function ClassFilter({ details, value, onChange }: { details: ApplicationDetail[] | null; value: string; onChange: (value: string) => void }) {
  const names = useRegistryNames();
  const options = useMemo(() => {
    const map = new Map<string, string>();
    for (const detail of details ?? []) map.set(classKey(detail), names.classLabel(detail.schoolId, detail.classId));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  }, [details, names]);
  return (
    <label className="field field--inline">
      <span>Turma</span>
      <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">Todas as turmas</option>
        {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
  );
}

function Heatmap({ details, dimension }: { details: ApplicationDetail[]; dimension: "skills" | "descriptors" }) {
  const names = useRegistryNames();
  const label = dimension === "skills" ? "habilidades BNCC" : "descritores SAEB";
  // Só entram como colunas as aplicações que têm a dimensão classificada; senão a tabela vira uma grade de "—".
  const classified = useMemo(() => details.filter((d) => d.results[dimension].some((g) => g.total > 0)), [details, dimension]);
  const columns = classified.slice(0, 8);
  const rows = useMemo(() => mergeGroups(classified.slice(0, 8).flatMap((d) => d.results[dimension])).map((g) => g.id).sort(), [classified, dimension]);
  const skipped = details.length - classified.length;
  if (columns.length < 2) {
    return (
      <EmptyState
        icon="chart"
        title={columns.length ? `Só 1 aplicação tem ${label}` : `Nenhuma aplicação tem ${label}`}
        action={<Link to="/banco" className="button button--secondary">Classificar questões no Banco</Link>}
      >
        O mapa compara o acerto de cada habilidade entre aplicações, então precisa de pelo menos duas com {label} nas questões.
        {skipped > 0 && ` ${skipped} ${skipped === 1 ? "aplicação não tem" : "aplicações não têm"} questões classificadas.`}
      </EmptyState>
    );
  }
  return (
    <div className="table-wrap">
      {skipped > 0 && <p className="muted heatmap__note">{skipped} {skipped === 1 ? "aplicação ficou" : "aplicações ficaram"} de fora por não ter {label} nas questões.{classified.length > 8 ? ` Mostrando as 8 mais recentes de ${classified.length}.` : ""}</p>}
      <table className="heatmap">
        <caption className="sr-only">Percentual de acertos por {dimension === "skills" ? "habilidade" : "descritor"} e aplicação</caption>
        <thead>
          <tr>
            <th scope="col">{dimension === "skills" ? "Habilidade" : "Descritor"}</th>
            {columns.map((c) => <th scope="col" key={c.id} title={`${c.title} · ${names.classLabel(c.schoolId, c.classId)}`}>{names.class(c.classId)}<small>{formatDate(c.appliedAt)}</small></th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row}>
              <th scope="row">{row}</th>
              {columns.map((c) => {
                const cell = c.results[dimension].find((g) => g.id === row);
                return (
                  <td key={c.id} className={cell ? `heat heat--${performanceTone(cell.percentage)}` : "heat heat--empty"}>
                    {cell ? percent(cell.percentage) : "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StateWrapper({ error, loading, empty, retry, children }: { error: string; loading: boolean; empty: boolean; retry: () => void; children: ReactNode }) {
  if (error) return <Alert tone="danger" title="Não foi possível carregar os resultados">{error} <button type="button" className="link" onClick={retry}>Tentar novamente</button></Alert>;
  if (loading) return <Panel><Skeleton lines={6} /></Panel>;
  if (empty) {
    return (
      <Panel>
        <EmptyState icon="chart" title="Nenhum resultado disponível" action={<Link to="/avaliacoes" className="button button--secondary">Importar aplicação</Link>}>
          Os indicadores são calculados a partir das respostas das aplicações importadas.
        </EmptyState>
      </Panel>
    );
  }
  return <>{children}</>;
}

export function Performance() {
  const { applications, details, error, truncated, retry } = useAssessmentData(true);
  const [classFilter, setClassFilter] = useState("");
  const names = useRegistryNames();
  const filtered = useFiltered(details, classFilter);
  const summary = aggregate(filtered.map((d) => ({ summary: d.results.summary })));
  const byClass = useMemo(() => {
    const map = new Map<string, { label: string; groups: ApplicationDetail[] }>();
    for (const d of details ?? []) {
      const entry = map.get(classKey(d)) ?? { label: names.class(d.classId), groups: [] };
      entry.groups.push(d);
      map.set(classKey(d), entry);
    }
    return [...map.entries()].map(([id, v]) => ({ id, label: v.label, value: aggregate(v.groups.map((g) => ({ summary: g.results.summary }))).percentage }));
  }, [details, names]);
  const skills = mergeGroups(filtered.flatMap((d) => d.results.skills)).sort((a, b) => a.percentage - b.percentage);
  const descriptors = mergeGroups(filtered.flatMap((d) => d.results.descriptors)).sort((a, b) => a.percentage - b.percentage);
  const toBars = (groups: Group[]) => groups.map((g) => ({ id: g.id, label: g.id, value: g.percentage, detail: `${g.correct}/${g.total} acertos` }));

  return (
    <div className="page">
      <PageHeader eyebrow="Inteligência avaliativa" title="Desempenho" description="Indicadores calculados a partir das respostas corrigidas pelo gabarito de cada aplicação." actions={<ClassFilter details={details} value={classFilter} onChange={setClassFilter} />} />
      {truncated && <Alert tone="warning">Há muitas aplicações; os indicadores consideram as mais recentes.</Alert>}
      <StateWrapper error={error} loading={!details && !error} empty={!applications?.length} retry={retry}>
        <div className="stat-grid">
          <StatCard label="Percentual de acertos" value={percent(summary.percentage)} tone={performanceTone(summary.percentage)} icon="check" />
          <StatCard label="Percentual de erros" value={percent(summary.total ? (summary.incorrect / summary.total) * 100 : 0)} icon="close" />
          <StatCard label="Em branco" value={percent(summary.total ? (summary.omitted / summary.total) * 100 : 0)} icon="info" />
          <StatCard label="Respostas analisadas" value={summary.total.toLocaleString("pt-BR")} hint={plural(filtered.length, "aplicação", "aplicações")} icon="assessment" />
        </div>
        <div className="grid grid--2">
          <Panel title="Desempenho por turma"><BarList items={byClass} /></Panel>
          <Panel title="Desempenho por habilidade BNCC" description="Do menor para o maior percentual de acertos."><BarList items={toBars(skills)} empty="Nenhuma habilidade BNCC associada às questões." /></Panel>
        </div>
        <div className="grid grid--2">
          <Panel title="Desempenho por descritor SAEB"><BarList items={toBars(descriptors)} empty="Nenhum descritor associado às questões." /></Panel>
          <Panel title="Comparação entre avaliações" description="Resultados descritivos: aplicações com questões diferentes não medem necessariamente a mesma aprendizagem.">
            <BarList items={filtered.slice(0, 10).map((d) => ({ id: d.id, label: `${d.title} · ${formatDate(d.appliedAt)}`, value: d.results.summary.percentage, detail: names.class(d.classId) }))} />
          </Panel>
        </div>
        <Panel title="Mapa de calor por habilidade" description="Acertos por habilidade em cada aplicação (até 8 aplicações).">
          <Heatmap details={filtered} dimension="skills" />
        </Panel>
        <QuestionQuality details={filtered} />
      </StateWrapper>
    </div>
  );
}

function QuestionQuality({ details }: { details: ApplicationDetail[] }) {
  const flagged = details.flatMap((detail) => detail.results.questions.map((question, index) => ({
    key: `${detail.id}-${question.id}`, detail, number: index + 1, question, flags: questionQuality(question),
  }))).filter((item) => item.flags.length);
  return (
    <Panel
      title="Qualidade das questões"
      description={`Questões com comportamento fora do esperado em cada aplicação (a partir de ${MIN_RESPONSES} respostas). A discriminação compara os 27% com mais e com menos acertos na prova.`}
    >
      {!flagged.length ? <p className="muted">Nenhuma questão com comportamento fora do esperado.</p> : (
        <ul className="gap-questions">
          {flagged.slice(0, 20).map(({ key, detail, number, question, flags }) => (
            <li key={key}>
              <div className="gap-questions__head">
                <strong>Questão {number} · {detail.title}</strong>
                <span className={`pill pill--${performanceTone(question.percentage)}`}>{percent(question.percentage)}</span>
              </div>
              {question.prompt && <p className="muted">{question.prompt.length > 160 ? `${question.prompt.slice(0, 160)}…` : question.prompt}</p>}
              <p>{flags.map((flag) => flag.message).join(" ")}</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function LearningGaps() {
  const { applications, details, error, retry } = useAssessmentData(true);
  const [classFilter, setClassFilter] = useState("");
  const filtered = useFiltered(details, classFilter);
  const gaps = (groups: Group[]) => mergeGroups(groups).filter((g) => g.total > 0 && g.percentage < GAP_THRESHOLD).sort((a, b) => a.percentage - b.percentage);
  const skillGaps = gaps(filtered.flatMap((d) => d.results.skills));
  const descriptorGaps = gaps(filtered.flatMap((d) => d.results.descriptors));
  const questionGaps = gaps(filtered.flatMap((d) => d.results.questions)).slice(0, 10);

  return (
    <div className="page">
      <PageHeader eyebrow="Inteligência avaliativa" title="Lacunas de aprendizagem" description={`Habilidades, descritores e questões com menos de ${GAP_THRESHOLD}% de acertos, que indicam necessidade de atenção pedagógica.`} actions={<ClassFilter details={details} value={classFilter} onChange={setClassFilter} />} />
      <StateWrapper error={error} loading={!details && !error} empty={!applications?.length} retry={retry}>
        <div className="stat-grid stat-grid--3">
          <StatCard label="Habilidades críticas" value={skillGaps.length} tone={skillGaps.length ? "danger" : "success"} icon="gap" />
          <StatCard label="Descritores críticos" value={descriptorGaps.length} tone={descriptorGaps.length ? "danger" : "success"} icon="gap" />
          <StatCard label="Questões com baixo acerto" value={questionGaps.length} tone={questionGaps.length ? "warning" : "success"} icon="review" />
        </div>
        <Alert tone="info">Os níveis de atenção são calculados por regra objetiva ({"<"} {GAP_THRESHOLD}% de acertos); não são diagnósticos gerados por IA. A interpretação cabe à equipe pedagógica.</Alert>
        <div className="grid grid--2">
          <Panel title="Habilidades BNCC">
            <BarList items={skillGaps.map((g) => ({ id: g.id, label: g.id, value: g.percentage, detail: `${g.incorrect} erros · ${g.omitted} em branco em ${g.total} respostas` }))} empty="Nenhuma habilidade abaixo do limite." />
          </Panel>
          <Panel title="Descritores SAEB">
            <BarList items={descriptorGaps.map((g) => ({ id: g.id, label: g.id, value: g.percentage, detail: `${g.incorrect} erros · ${g.omitted} em branco em ${g.total} respostas` }))} empty="Nenhum descritor abaixo do limite." />
          </Panel>
        </div>
        <Panel title="Questões com maior índice de erro" description="A distribuição de alternativas ajuda a identificar distratores que concentram erros.">
          {!questionGaps.length ? <p className="muted">Nenhuma questão abaixo do limite.</p> : (
            <ul className="gap-questions">
              {questionGaps.map((q) => (
                <li key={q.id}>
                  <div className="gap-questions__head">
                    <strong>{q.prompt ?? q.id}</strong>
                    <span className={`pill pill--${performanceTone(q.percentage)}`}>{percent(q.percentage)}</span>
                  </div>
                  {q.distribution && <p className="muted">{Object.entries(q.distribution).map(([label, count]) => `${label}: ${count}`).join(" · ")}</p>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Próximo passo">
          <p className="muted">
            Para planejar a intervenção, gere um <Link to="/planos">plano de recomposição</Link> ou selecione questões das habilidades críticas no <Link to="/banco">Banco de questões</Link>.
          </p>
        </Panel>
      </StateWrapper>
    </div>
  );
}
