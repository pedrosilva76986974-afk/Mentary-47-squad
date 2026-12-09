import { useEffect, useMemo, useState } from "react";
import { PageHeader, Panel, StatCard, percent, performanceTone } from "../components/ui.js";
import { QuestionIllustrations } from "../components/QuestionIllustrations.js";
import { readApiResponse } from "../utils/api-response.js";
import type { QuestionIllustration } from "../utils/question-illustrations.js";
import { useRegistryNames } from "../lib/registry.js";

type AssessmentOption = { id: string; title: string; schoolId: string; classId: string; appliedAt: string };
type StudentOption = { id: string; name: string; schoolName: string; className: string; schoolId: string; classId: string };
type School = { id: string; name: string; classes: Array<{ id: string; name: string; students: Array<{ id: string; name: string }> }> };
type Question = { id: string; prompt: string; alternatives: Array<{ label: string; text: string }>; bnccSkills?: string[]; descriptor?: string; illustrations?: QuestionIllustration[] };
type Counts = { correct: number; incorrect: number; omitted: number; total: number; percentage: number };
type Result = { summary: Counts; skills: Array<Counts & { id: string }>; descriptors: Array<Counts & { id: string }>; questions: Array<Counts & { id: string; prompt: string }> };
type StudentAssessment = { assessment: AssessmentOption; questions: Question[]; submitted: boolean; submittedAt?: string; result?: Result };
const GAP_LIMIT = 60;

export function StudentPractice() {
  const names = useRegistryNames();
  const [assessments, setAssessments] = useState<AssessmentOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedStudent, setSelectedStudent] = useState<StudentOption | null>(null);
  const [exam, setExam] = useState<StudentAssessment | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [current, setCurrent] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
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
      const people = schoolData.schools.flatMap((school) => school.classes.flatMap((schoolClass) => schoolClass.students.map((student) => ({
        id: student.id, name: student.name, schoolName: school.name, className: schoolClass.name, schoolId: school.id, classId: schoolClass.id,
      }))));
      if (!controller.signal.aborted) { setAssessments(all); setStudents(people); }
    })().catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Não foi possível carregar as avaliações.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const question = exam?.questions[current];
  const figures = useMemo(() => question?.illustrations ?? [], [question]);
  const matches = studentSearch.trim().length >= 2 && !selectedStudent
    ? students.filter((student) => student.name.toLocaleLowerCase("pt-BR").includes(studentSearch.trim().toLocaleLowerCase("pt-BR"))).slice(0, 12)
    : [];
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
    setLoading(true); setError(""); setExam(null); setResult(null); setAnswers({}); setCurrent(0);
    try {
      const params = new URLSearchParams({ studentId: selectedStudent.name });
      const data = await fetch(`/assessments/${encodeURIComponent(id)}/student?${params}`).then(readApiResponse<StudentAssessment>);
      setExam(data);
      if (data.submitted && data.result) setResult(data.result);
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
      }).then(readApiResponse<{ result: Result; assessment: AssessmentOption; submitted: boolean }>);
      setResult(data.result); setExam((currentExam) => currentExam ? { ...currentExam, submitted: true } : currentExam);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível enviar suas respostas.");
    } finally { setSubmitting(false); }
  }

  return (
    <div className="page student-practice">
      <PageHeader eyebrow="Área do aluno" title="Responder avaliação" description="Encontre seu nome para ver automaticamente as atividades da sua turma. Suas respostas atualizam os resultados para você e para a equipe pedagógica." />

      {!exam && (
        <>
        <Panel title="Encontre sua turma" description="Digite seu nome e selecione seu cadastro. As atividades da sua turma serão carregadas automaticamente.">
          <label className="student-practice__student-search">Nome do aluno
            <input value={studentSearch} maxLength={200} onChange={(event) => { setStudentSearch(event.currentTarget.value); setSelectedStudent(null); }} placeholder="Comece a digitar seu nome…" autoComplete="off" aria-autocomplete="list" aria-expanded={matches.length > 0} />
          </label>
          {loading && <p role="status" className="muted">Carregando alunos e avaliações…</p>}
          {!loading && matches.length > 0 && <ul className="student-practice__suggestions" role="listbox" aria-label="Alunos encontrados">{matches.map((student) => <li key={student.id}><button type="button" role="option" onClick={() => { setSelectedStudent(student); setStudentSearch(student.name); setError(""); }}><strong>{student.name}</strong><span>{student.className} · {student.schoolName}</span></button></li>)}</ul>}
          {!loading && studentSearch.trim().length >= 2 && !selectedStudent && !matches.length && <p className="muted">Nenhum aluno encontrado com esse nome.</p>}
          {selectedStudent && <p className="student-practice__selected" role="status">Aluno selecionado: <strong>{selectedStudent.name}</strong> · Turma {selectedStudent.className} · {selectedStudent.schoolName}</p>}
          {error && <p className="feedback error" role="alert">{error}</p>}
        </Panel>
        {selectedStudent && <Panel title={`Atividades da turma ${selectedStudent.className}`} description={selectedStudent.schoolName}>
          {!classAssessments.length ? <p className="muted">Ainda não há avaliações cadastradas para esta turma.</p> : <ul className="student-practice__assignments">{classAssessments.map((item) => <li key={item.id}><div><strong>{item.title}</strong><span>Aplicada em {item.appliedAt.split("-").reverse().join("/")}</span></div><button type="button" className="button button--primary button--sm" disabled={loading} onClick={() => void openAssessment(item.id)}>Abrir atividade</button></li>)}</ul>}
        </Panel>}
        </>
      )}

      {exam && !result && question && (
        <Panel title={exam.assessment.title} description={`${names.class(exam.assessment.classId)} · ${names.school(exam.assessment.schoolId)} · Questão ${current + 1} de ${exam.questions.length}`}>
          <div className="student-practice__progress" role="progressbar" aria-label="Progresso da avaliação" aria-valuemin={0} aria-valuemax={exam.questions.length} aria-valuenow={current + 1}><span style={{ width: `${(current + 1) / exam.questions.length * 100}%` }} /></div>
          <article className="student-practice__question">
            <p>{question.prompt}</p>
            <QuestionIllustrations figures={figures} imageClassName="student-practice__image" />
            <fieldset className="student-practice__choices"><legend className="sr-only">Escolha uma alternativa</legend>
              {question.alternatives.map((option) => <label key={option.label} className={answers[question.id] === option.label ? "is-selected" : ""}><input type="radio" name={`answer-${question.id}`} value={option.label} checked={answers[question.id] === option.label} onChange={() => setAnswers((currentAnswers) => ({ ...currentAnswers, [question.id]: option.label }))} /><strong>{option.label}</strong><span>{option.text}</span></label>)}
            </fieldset>
          </article>
          <div className="student-practice__actions">
            <button type="button" className="button button--secondary" disabled={current === 0 || submitting} onClick={() => setCurrent((index) => index - 1)}>Questão anterior</button>
            {current < exam.questions.length - 1 ? <button type="button" className="button button--primary" disabled={!answers[question.id] || submitting} onClick={() => setCurrent((index) => index + 1)}>Próxima questão</button> : <button type="button" className="button button--primary" disabled={Object.keys(answers).length < exam.questions.length || submitting} onClick={() => void finishAssessment()}>{submitting ? "Enviando respostas…" : "Finalizar avaliação"}</button>}
          </div>
          {Object.keys(answers).length < exam.questions.length && <p className="muted" role="status">Faltam {exam.questions.length - Object.keys(answers).length} resposta(s).</p>}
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
            <ul className="student-practice__gaps">{result.questions.map((item, index) => <li key={item.id}><span>Questão {index + 1} · {item.prompt}</span><strong className={item.percentage >= 100 ? "student-practice__correct" : "student-practice__incorrect"}>{item.percentage >= 100 ? "Acertou" : "Errou"}</strong></li>)}</ul>
          </Panel>
          <button type="button" className="button button--secondary" onClick={() => { setExam(null); setResult(null); setAnswers({}); setError(""); }}>Voltar às atividades da turma</button>
        </>
      )}
    </div>
  );
}
