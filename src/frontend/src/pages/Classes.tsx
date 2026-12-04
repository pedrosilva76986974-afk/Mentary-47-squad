import { useMemo, useState } from "react";
import { Alert, BarList, EmptyState, PageHeader, Panel, Skeleton, StatCard, percent, performanceTone } from "../components/ui.js";
import { aggregate, classKey, formatDate, mergeGroups, useAssessmentData, type Application } from "../lib/assessments.js";
import { Link } from "../lib/router.js";

type ClassGroup = { key: string; schoolId: string; classId: string; applications: Application[] };

export function Classes() {
  const { applications, details, error, truncated, retry } = useAssessmentData(true);
  const [selected, setSelected] = useState("");

  const classes = useMemo<ClassGroup[]>(() => {
    const map = new Map<string, ClassGroup>();
    for (const app of applications ?? []) {
      const key = classKey(app);
      const group = map.get(key) ?? { key, schoolId: app.schoolId, classId: app.classId, applications: [] };
      group.applications.push(app);
      map.set(key, group);
    }
    return [...map.values()].sort((a, b) => a.classId.localeCompare(b.classId, "pt-BR"));
  }, [applications]);

  const current = classes.find((item) => item.key === selected) ?? classes[0];
  const currentDetails = useMemo(
    () => (details ?? []).filter((detail) => current && classKey(detail) === current.key),
    [details, current],
  );
  const students = useMemo(() => mergeGroups(currentDetails.flatMap((detail) => detail.results.students)).sort((a, b) => a.percentage - b.percentage), [currentDetails]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Gestão pedagógica"
        title="Turmas e estudantes"
        description="Turmas e estudantes identificados nas aplicações importadas. Os identificadores são pseudonimizados pelo sistema de origem."
      />
      <Alert tone="info" title="Cadastro de turmas e estudantes">
        A API atual não possui cadastro de turmas ou estudantes. Eles são recebidos junto com cada aplicação importada em <Link to="/avaliacoes">Avaliações</Link>.
      </Alert>
      {error && (
        <Alert tone="danger" title="Não foi possível carregar as turmas">
          {error} <button type="button" className="link" onClick={retry}>Tentar novamente</button>
        </Alert>
      )}
      {truncated && <Alert tone="warning">Há muitas aplicações; os indicadores consideram as mais recentes.</Alert>}

      {!applications && !error ? (
        <Panel><Skeleton lines={6} /></Panel>
      ) : !classes.length ? (
        <Panel>
          <EmptyState icon="classes" title="Nenhuma turma encontrada" action={<Link to="/avaliacoes" className="button button--secondary">Importar aplicação</Link>}>
            As turmas aparecem automaticamente após a importação da primeira aplicação.
          </EmptyState>
        </Panel>
      ) : (
        <div className="split">
          <Panel title={`Turmas (${classes.length})`} className="split__list">
            <ul className="select-list" role="listbox" aria-label="Turmas">
              {classes.map((item) => {
                const summary = aggregate(item.applications);
                const active = current?.key === item.key;
                return (
                  <li key={item.key} role="option" aria-selected={active}>
                    <button type="button" className={`select-list__item${active ? " is-active" : ""}`} onClick={() => setSelected(item.key)}>
                      <span>
                        <strong>Turma {item.classId}</strong>
                        <small>Escola {item.schoolId} · {item.applications.length} aplicação(ões)</small>
                      </span>
                      <span className={`pill pill--${performanceTone(summary.percentage)}`}>{percent(summary.percentage)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Panel>

          {current && (
            <div className="split__detail">
              <div className="stat-grid stat-grid--3">
                <StatCard label="Desempenho coletivo" value={percent(aggregate(current.applications).percentage)} tone={performanceTone(aggregate(current.applications).percentage)} />
                <StatCard label="Estudantes" value={details ? students.length : "…"} />
                <StatCard label="Aplicações" value={current.applications.length} />
              </div>
              <Panel title="Histórico de avaliações">
                <ul className="row-list">
                  {[...current.applications].sort((a, b) => b.appliedAt.localeCompare(a.appliedAt)).map((app) => (
                    <li key={app.id}>
                      <Link to={`/avaliacoes?id=${encodeURIComponent(app.id)}`} className="row-list__item">
                        <span className="row-list__main">
                          <strong>{app.title}</strong>
                          <span>Aplicada em {formatDate(app.appliedAt)}</span>
                        </span>
                        <span className={`pill pill--${performanceTone(app.summary.percentage)}`}>{percent(app.summary.percentage)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="Desempenho individual" description="Do menor para o maior percentual de acertos, somando todas as aplicações da turma.">
                {!details ? <Skeleton lines={5} /> : (
                  <BarList
                    items={students.map((student) => ({ id: student.id, label: `Estudante ${student.id}`, value: student.percentage, detail: `${student.correct} acertos · ${student.incorrect} erros · ${student.omitted} em branco` }))}
                    empty="Sem respostas individuais nesta turma."
                  />
                )}
              </Panel>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
