import { useEffect, useMemo, useState } from "react";
import { PageHeader, Panel, StatCard, percent, performanceTone } from "../components/ui.js";
import { QuestionIllustrations } from "../components/QuestionIllustrations.js";
import { readApiResponse } from "../utils/api-response.js";
import type { QuestionIllustration } from "../utils/question-illustrations.js";
import { useRegistryNames } from "../lib/registry.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";
import { MissingFigureNotice } from "../components/MissingFigureNotice.js";

/** Respostas em andamento ficam nesta aba: recarregar a página não apaga o que o aluno já marcou. */
const draftKey = (assessmentId: string, student: string) => `mentary:pratica:${assessmentId}:${student}`;
function readDraft(key: string): { answers: Record<string, string>; current: number } | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "null") as { answers?: unknown; current?: unknown } | null;
    if (!value || typeof value.answers !== "object" || !value.answers) return null;
    return { answers: value.answers as Record<string, string>, current: Number(value.current) || 0 };
  } catch {
    return null;
  }
}

type AssessmentOption = { id: string; title: string; schoolId: string; classId: string; appliedAt: string };
type StudentOption = { id: string; name: string; schoolName: string; className: string; schoolId: string; classId: string };
type School = { id: string; name: string; classes: Array<{ id: string; name: string; students: Array<{ id: string; name: string }> }> };
type Question = { id: string; prompt: string; alternatives: Array<{ label: string; text: string }>; bnccSkills?: string[]; descriptor?: string; illustrations?: QuestionIllustration[] };
type Counts = { correct: number; incorrect: number; omitted: number; total: number; percentage: number };
type Result = { summary: Counts; skills: Array<Counts & { id: string }>; descriptors: Array<Counts & { id: string }>; questions: Array<Counts & { id: string; prompt: string; answerKey?: string }> };
type StudentAssessment = { assessment: AssessmentOption; questions: Question[]; submitted: boolean; submittedAt?: string; result?: Result; answers?: Record<string, string> };
const GAP_LIMIT = 60;

export function StudentPractice() {
  const names = useRegistryNames();
  const [assessments, setAssessments] = useState<AssessmentOption[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [schoolId, setSchoolId] = useState("");
  const [classId, setClassId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [exam, setExam] = useState<StudentAssessment | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [current, setCurrent] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const [schoolData, all] = await Promise.all([
        fetch("/schools", { signal: controller.signal }).then(readApiResponse<{ schools: School[] }>),
        (async () => {
          const items: AssessmentOption[] = [];
          for (let page = 1; page <= 10; page++) {
            const data = await fetch(`/assessments?page=${page}`, { signal: controller.signal }).then(readApiResponse<{ applications: AssessmentOption[]; total: number }>);
            items.push(...data.applications);
            if (items.length >= data.total || !data.applications.length) break;
          }
          return items;
        })(),
      ]);
      if (!controller.signal.aborted) { setAssessments(all); setSchools(schoolData.schools); }
    })().catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Não foi possível carregar as avaliações.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const question = exam?.questions[current];
  const figures = useMemo(() => question?.illustrations ?? [], [question]);
  // Escola → turma → nome: o aluno só vê a lista da própria turma, nunca alunos de outras escolas.
  const school = schools.find((item) => item.id === schoolId);
  const schoolClass = school?.classes.find((item) => item.id === classId);
  const student = schoolClass?.students.find((item) => item.id === studentId);
  const selectedStudent: StudentOption | null = school && schoolClass && student
    ? { id: student.id, name: student.name, schoolName: school.name, className: schoolClass.name, schoolId: school.id, classId: schoolClass.id }
    : null;
  const byName = <T extends { name: string }>(list: T[]) => [...list].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const classAssessments = selectedStudent ? assessments.filter((item) =>
    (item.schoolId.toLocaleLowerCase("pt-BR") === selectedStudent.schoolName.toLocaleLowerCase("pt-BR") || item.schoolId.toLocaleLowerCase("pt-BR") === selectedStudent.schoolId.toLocaleLowerCase("pt-BR")) &&
    (item.classId.toLocaleLowerCase("pt-BR") === selectedStudent.className.toLocaleLowerCase("pt-BR") || item.classId.toLocaleLowerCase("pt-BR") === selectedStudent.classId.toLocaleLowerCase("pt-BR")),
  ) : [];
  const gaps = result ? [
    ...result.skills.filter((item) => item.percentage < GAP_LIMIT).map((item) => ({ label: `Habilidade ${item.id}`, percentage: item.percentage })),
    ...result.descriptors.filter((item) => item.percentage < GAP_LIMIT).map((item) => ({ label: `Descritor ${item.id}`, percentage: item.percentage })),
  ] : [];

  async function openAssessment(id: string) {
    if (!selectedStudent) return;
    setLoading(true); setError(""); setExam(null); setResult(null); setAnswers({}); setCurrent(0); setReviewing(false); setChosen({});
    try {
      const params = new URLSearchParams({ studentId: selectedStudent.name });
      const data = await fetch(`/assessments/${encodeURIComponent(id)}/student?${params}`).then(readApiResponse<StudentAssessment>);
      setExam(data);
      if (data.submitted && data.result) {
        setResult(data.result);
        setChosen(data.answers ?? {});
      } else {
        const draft = readDraft(draftKey(id, selectedStudent.name));
        if (draft) {
          const valid = Object.fromEntries(Object.entries(draft.answers).filter(([questionId, label]) => data.questions.some((item) => item.id === questionId && item.alternatives.some((option) => option.label === label))));
          setAnswers(valid);
          setCurrent(Math.min(Math.max(draft.current, 0), data.questions.length - 1));
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir esta avaliação.");
    } finally { setLoading(false); }
  }

  async function finishAssessment() {
    if (!exam || Object.keys(answers).length !== exam.questions.length || submitting) return;
    setSubmitting(true); setError("");
    try {
      const data = await fetch(`/assessments/${encodeURIComponent(exam.assessment.id)}/student`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: selectedStudent?.name, answers }),
      }).then(readApiResponse<{ result: Result; assessment: AssessmentOption; submitted: boolean; answers?: Record<string, string> }>);
      setResult(data.result); setChosen(data.answers ?? answers); setExam((currentExam) => currentExam ? { ...currentExam, submitted: true } : currentExam);
      setConfirming(false); setReviewing(false);
      try { sessionStorage.removeItem(draftKey(exam.assessment.id, selectedStudent?.name ?? "")); } catch { /* sem armazenamento */ }
    } catch (reason) {
      setConfirming(false);
      setError(reason instanceof Error ? reason.message : "Não foi possível enviar suas respostas.");
    } finally { setSubmitting(false); }
  }

  useEffect(() => {
    if (!exam || exam.submitted || !selectedStudent) return;
    try {
      sessionStorage.setItem(draftKey(exam.assessment.id, selectedStudent.name), JSON.stringify({ answers, current }));
    } catch { /* sem armazenamento: as respostas só não sobrevivem a recarregar */ }
  }, [exam, answers, current, selectedStudent]);

  function leaveExam() {
    setExam(null); setResult(null); setAnswers({}); setChosen({}); setReviewing(false); setConfirming(false); setError("");
  }
  const answeredCount = exam ? exam.questions.filter((item) => answers[item.id]).length : 0;

  return (
    <div className="page student-practice">
      <PageHeader eyebrow="Área do aluno" title="Responder avaliação" description="Escolha sua escola, sua turma e seu nome para ver as atividades da turma. Suas respostas atualizam os resultados para você e para a equipe pedagógica." />

      {!exam && (
        <>
        <Panel title="Quem está respondendo?" description="Escolha na ordem: escola, turma e seu nome.">
          {loading && !schools.length ? <p role="status" className="muted">Carregando escolas e avaliações…</p> : (
            <div className="student-practice__pickers">
              <label className="student-practice__student-search">Escola
                <select value={schoolId} onChange={(event) => { setSchoolId(event.currentTarget.value); setClassId(""); setStudentId(""); setError(""); }}>
                  <option value="">Escolha a escola</option>
                  {byName(schools).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className="student-practice__student-search">Turma
                <select value={classId} disabled={!school} onChange={(event) => { setClassId(event.currentTarget.value); setStudentId(""); setError(""); }}>
                  <option value="">{school ? "Escolha a turma" : "Escolha a escola primeiro"}</option>
                  {byName(school?.classes ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className="student-practice__student-search">Seu nome
                <select value={studentId} disabled={!schoolClass} onChange={(event) => { setStudentId(event.currentTarget.value); setError(""); }}>
                  <option value="">{schoolClass ? (schoolClass.students.length ? "Escolha seu nome" : "Turma sem alunos cadastrados") : "Escolha a turma primeiro"}</option>
                  {byName(schoolClass?.students ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            </div>
          )}
          {!loading && !schools.length && !error && <p className="muted">Nenhuma escola cadastrada ainda. Peça para a equipe pedagógica cadastrar sua turma.</p>}
          {error && <p className="feedback error" role="alert">{error}</p>}
        </Panel>
        {selectedStudent && <Panel title={`Atividades da turma ${selectedStudent.className}`} description={selectedStudent.schoolName}>
          {!classAssessments.length ? <p className="muted">Ainda não há avaliações cadastradas para esta turma.</p> : <ul className="student-practice__assignments">{classAssessments.map((item) => <li key={item.id}><div><strong>{item.title}</strong><span>Aplicada em {item.appliedAt.split("-").reverse().join("/")}</span></div><button type="button" className="button button--primary button--sm" disabled={loading} onClick={() => void openAssessment(item.id)}>Abrir atividade</button></li>)}</ul>}
        </Panel>}
        </>
      )}

      {exam && !result && reviewing && (
        <Panel title="Confira suas respostas" description={`${exam.assessment.title} · ${answeredCount} de ${exam.questions.length} respondidas`}>
          <ol className="student-practice__review">
            {exam.questions.map((item, index) => (
              <li key={item.id} className={answers[item.id] ? "" : "is-blank"}>
                <span className="student-practice__review-number">Questão {index + 1}</span>
                <span className="student-practice__review-prompt">{item.prompt}</span>
                <strong>{answers[item.id] ? `Marcou ${answers[item.id]}` : "Em branco"}</strong>
                <button type="button" className="button button--ghost button--sm" onClick={() => { setCurrent(index); setReviewing(false); }}>{answers[item.id] ? "Mudar" : "Responder"}</button>
              </li>
            ))}
          </ol>
          {answeredCount < exam.questions.length && <p className="muted" role="status">Responda as questões em branco para poder enviar.</p>}
          <div className="student-practice__actions">
            <button type="button" className="button button--secondary" onClick={() => setReviewing(false)}>Voltar para as questões</button>
            <button type="button" className="button button--primary" disabled={answeredCount < exam.questions.length || submitting} onClick={() => setConfirming(true)}>Enviar respostas</button>
          </div>
          {error && <p className="feedback error" role="alert">{error}</p>}
          {confirming && (
            <ConfirmDialog
              title="Enviar suas respostas?"
              confirmLabel={submitting ? "Enviando…" : "Enviar agora"}
              busy={submitting}
              onCancel={() => setConfirming(false)}
              onConfirm={() => void finishAssessment()}
            >
              <p>Você respondeu as {exam.questions.length} questões. Depois de enviar, <strong>não dá para mudar as respostas</strong>.</p>
            </ConfirmDialog>
          )}
        </Panel>
      )}

      {exam && !result && !reviewing && question && (
        <Panel title={exam.assessment.title} description={`${names.class(exam.assessment.classId)} · ${names.school(exam.assessment.schoolId)} · Questão ${current + 1} de ${exam.questions.length}`}>
          <div className="student-practice__progress" role="progressbar" aria-label="Progresso da avaliação" aria-valuemin={0} aria-valuemax={exam.questions.length} aria-valuenow={current + 1}><span style={{ width: `${(current + 1) / exam.questions.length * 100}%` }} /></div>
          <article className="student-practice__question">
            <p>{question.prompt}</p>
            <QuestionIllustrations figures={figures} imageClassName="student-practice__image" />
            <MissingFigureNotice prompt={question.prompt} figureCount={figures.length} audience="student" />
            <fieldset className="student-practice__choices"><legend className="sr-only">Escolha uma alternativa</legend>
              {question.alternatives.map((option) => <label key={option.label} className={answers[question.id] === option.label ? "is-selected" : ""}><input type="radio" name={`answer-${question.id}`} value={option.label} checked={answers[question.id] === option.label} onChange={() => setAnswers((currentAnswers) => ({ ...currentAnswers, [question.id]: option.label }))} /><strong>{option.label}</strong><span>{option.text}</span></label>)}
            </fieldset>
          </article>
          <div className="student-practice__actions">
            <button type="button" className="button button--secondary" disabled={current === 0 || submitting} onClick={() => setCurrent((index) => index - 1)}>Questão anterior</button>
            {current < exam.questions.length - 1
              ? <button type="button" className="button button--primary" onClick={() => setCurrent((index) => index + 1)}>{answers[question.id] ? "Próxima questão" : "Pular por enquanto"}</button>
              : <button type="button" className="button button--primary" onClick={() => setReviewing(true)}>Conferir respostas</button>}
          </div>
          <div className="student-practice__footer">
            {answeredCount < exam.questions.length
              ? <p className="muted" role="status">Faltam {exam.questions.length - answeredCount} {exam.questions.length - answeredCount === 1 ? "resposta" : "respostas"}.</p>
              : <p className="muted" role="status">Todas respondidas. Confira antes de enviar.</p>}
            <button type="button" className="link" onClick={() => setReviewing(true)}>Ver todas as questões</button>
            <button type="button" className="link" onClick={leaveExam}>Sair e continuar depois</button>
          </div>
          {error && <p className="feedback error" role="alert">{error}</p>}
        </Panel>
      )}

      {exam && result && (
        <>
          <Panel title={`Resultado · ${exam.assessment.title}`} description={`Estudante: ${selectedStudent?.name ?? ""}${exam.submittedAt ? ` · Enviada em ${new Date(exam.submittedAt).toLocaleString("pt-BR")}` : " · Respostas registradas"}`}>
            <div className="stat-grid stat-grid--3">
              <StatCard label="Acertos" value={`${result.summary.correct} de ${result.summary.total}`} tone="success" icon="check" />
              <StatCard label="Desempenho" value={percent(result.summary.percentage)} tone={performanceTone(result.summary.percentage)} icon="chart" />
              <StatCard label="Pontos para praticar" value={gaps.length} tone={gaps.length ? "warning" : "success"} icon="gap" />
            </div>
          </Panel>
          <Panel title="Pontos para praticar" description={`Habilidades BNCC e descritores abaixo de ${GAP_LIMIT}% nesta avaliação.`}>
            {gaps.length ? <ul className="student-practice__gaps">{gaps.map((gap) => <li key={gap.label}><span>{gap.label}</span><strong>{percent(gap.percentage)}</strong></li>)}</ul> : <p className="muted">Nenhuma habilidade ou descritor ficou abaixo do limite nesta avaliação.</p>}
          </Panel>
          <Panel title="Questões respondidas">
            <ul className="student-practice__gaps">{result.questions.map((item, index) => {
              const right = item.percentage >= 100;
              const mine = chosen[item.id];
              return (
                <li key={item.id}>
                  <span>Questão {index + 1} · {item.prompt}
                    {(mine || item.answerKey) && <small className="student-practice__answer">{mine ? `Você marcou ${mine}` : "Em branco"}{!right && item.answerKey ? ` · Correta: ${item.answerKey}` : ""}</small>}
                  </span>
                  <strong className={right ? "student-practice__correct" : "student-practice__incorrect"}>{right ? "Acertou" : "Errou"}</strong>
                </li>
              );
            })}</ul>
          </Panel>
          <button type="button" className="button button--secondary" onClick={leaveExam}>Voltar às atividades da turma</button>
        </>
      )}
    </div>
  );
}
