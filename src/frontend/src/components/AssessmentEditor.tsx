import { studentsFromClass } from "../utils/registry-students.js";
import { BankPicker } from "./BankPicker.js";
import { newQuestion } from "../utils/assessment-input.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AssessmentInput } from "../types/assessment.js";
import { readApiResponse } from "../utils/api-response.js";
import { BnccSkillEditor, type BnccSkillEditorHandle } from "./BnccSkills.js";
import { QuestionIllustrations } from "./QuestionIllustrations.js";
import { MissingFigureNotice } from "./MissingFigureNotice.js";
import { ConfirmDialog } from "./ConfirmDialog.js";

type RegisteredSchool = {
  name: string;
  classes: Array<{ name: string; students: Array<{ name: string }> }>;
};

export function AssessmentEditor({
  initial,
  id,
  revision,
  onSaved,
  onCancel,
}: {
  initial: AssessmentInput;
  id?: string;
  revision?: number;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const [input, setInput] = useState(() => structuredClone(initial));
  const [confirming, setConfirming] = useState<null | "leave" | "remove-question">(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [studentPage, setStudentPage] = useState(0);
  const [reason, setReason] = useState("");
  const [showBank, setShowBank] = useState(false);
  const [schools, setSchools] = useState<RegisteredSchool[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string } | null>(null);
  const [conflict, setConflict] = useState(false);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const editorForm = useRef<HTMLFormElement>(null);
  const editorError = useRef<HTMLParagraphElement>(null);
  const bnccEditor = useRef<BnccSkillEditorHandle>(null);
  const requestedFocus = useRef<string>(undefined);
  const question = input.questions[questionIndex]!;
  const dirty = !!reason.trim() || JSON.stringify(input) !== JSON.stringify(initial);

  useEffect(() => {
    // Sem cadastro disponível, escola e turma continuam como texto livre.
    void fetch("/schools")
      .then((response) => readApiResponse<{ schools: RegisteredSchool[] }>(response))
      .then((payload) => setSchools(payload.schools))
      .catch(() => {});
  }, []);

  useEffect(() => {
    editorHeading.current?.focus();
  }, []);

  useEffect(() => {
    const fieldName = requestedFocus.current;
    if (!fieldName) return;
    requestedFocus.current = undefined;
    const target =
      fieldName === "error" ? editorError.current : editorForm.current?.elements.namedItem(fieldName);
    if (target instanceof HTMLElement) target.focus();
  });

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const navigation = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (
        dirty &&
        anchor &&
        !anchor.hasAttribute("download") &&
        !anchor.getAttribute("href")?.startsWith("#") &&
        !window.confirm("Sair e descartar as alterações não salvas da avaliação?")
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", navigation, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", navigation, true);
    };
  }, [dirty]);
  function changeQuestion(change: Partial<typeof question>) {
    setInput((current) => ({
      ...current,
      questions: current.questions.map((q, index) =>
        index === questionIndex ? { ...q, ...change } : q,
      ),
    }));
  }
  function addFromBank(questions: AssessmentInput["questions"]) {
    const known = new Set(input.questions.map((q) => q.id));
    const additions = questions.filter((q) => !known.has(q.id));
    if (!additions.length) return;
    // A questão em branco inicial dá lugar às escolhidas no banco.
    const kept = input.questions.filter(
      (q) => q.prompt.trim() || q.alternatives.some((a) => a.text.trim()),
    );
    setInput((current) => ({
      ...current,
      questions: [...current.questions.filter((q) => kept.some((k) => k.id === q.id)), ...additions],
    }));
    setQuestionIndex(kept.length);
  }
  const school = schools.find((item) => item.name === input.schoolId);
  const classNames = school?.classes.map((item) => item.name) ?? [];
  const classStudents = school?.classes.find((item) => item.name === input.classId)?.students ?? [];

  function loadClassStudents() {
    const students = studentsFromClass(input.students, classStudents.map((item) => item.name));
    if (students.length > 500) {
      setError({ message: "A avaliação aceita no máximo 500 estudantes." });
      return;
    }
    setInput((current) => ({ ...current, students }));
    setStudentPage(0);
  }
  function leave() {
    if (!dirty) onCancel();
    else setConfirming("leave");
  }
  function payload() {
    const committedCodes = bnccEditor.current?.commitPendingCodes();
    if (committedCodes === null) return null;
    return {
      ...input,
      questions: input.questions.map((q) => {
        const { bnccSkills, descriptor, ...content } = q;
        const codes = q.id === question.id && committedCodes ? committedCodes : bnccSkills ?? [];
        const skills = [...new Set(codes.map((value) => value.trim()).filter(Boolean))];
        return {
          ...content,
          ...(skills.length ? { bnccSkills: skills } : {}),
          ...(descriptor?.trim() ? { descriptor: descriptor.trim() } : {}),
        };
      }),
    };
  }
  function downloadDraft() {
    const draft = payload();
    if (!draft) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "rascunho-avaliacao.json";
    link.click();
    URL.revokeObjectURL(url);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const draft = payload();
    if (!draft) return;
    const invalidQuestion = input.questions.findIndex(
      (q) =>
        !q.prompt.trim() ||
        q.alternatives.some((a) => !a.text.trim()) ||
        !q.alternatives.some((a) => a.label === q.answerKey),
    );
    if (invalidQuestion >= 0) {
      const incomplete = input.questions[invalidQuestion]!;
      const emptyAlternative = incomplete.alternatives.findIndex((option) => !option.text.trim());
      requestedFocus.current = !incomplete.prompt.trim()
        ? "question-prompt"
        : emptyAlternative >= 0
          ? `alternative-${emptyAlternative}`
          : "question-answer-key";
      setQuestionIndex(invalidQuestion);
      setError({
        message: `Complete o enunciado, as alternativas e o gabarito da questão ${invalidQuestion + 1}.`,
      });
      return;
    }
    const studentIds = new Set<string>();
    const invalidStudent = input.students.findIndex((student) => {
      const invalid = !student.id.trim() || studentIds.has(student.id);
      studentIds.add(student.id);
      return invalid;
    });
    if (invalidStudent >= 0) {
      requestedFocus.current = `student-${invalidStudent}`;
      setStudentPage(Math.floor(invalidStudent / 20));
      setError({
        message: `Informe um identificador preenchido e único para o estudante ${invalidStudent + 1}.`,
      });
      return;
    }
    setSaving(true);
    setError(null);
    setConflict(false);
    try {
      const response = await fetch(id ? `/assessments/${encodeURIComponent(id)}` : "/assessments", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { payload: draft, expectedRevision: revision, reason } : draft),
      });
      if (response.status === 409) setConflict(true);
      const result = await readApiResponse<{ id: string }>(response);
      onSaved(result.id);
    } catch (error) {
      requestedFocus.current = "error";
      setError({
        message: error instanceof Error ? error.message : "Não foi possível salvar a avaliação.",
      });
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="assessment-editor" aria-labelledby="assessment-editor-heading">
      {confirming === "leave" && (
        <ConfirmDialog
          title="Descartar as alterações?"
          confirmLabel="Descartar e sair"
          cancelLabel="Continuar editando"
          tone="danger"
          onCancel={() => setConfirming(null)}
          onConfirm={() => { setConfirming(null); onCancel(); }}
        >
          <p>Você mudou esta avaliação e ainda não salvou. Se sair agora, <strong>as mudanças se perdem</strong>.</p>
        </ConfirmDialog>
      )}
      <div className="dashboard-card-heading">
        <h1 id="assessment-editor-heading" ref={editorHeading} tabIndex={-1}>
          {id ? "Editar avaliação" : "Nova avaliação"}
        </h1>
        <button
          type="button"
          disabled={saving}
          onClick={leave}
        >
          Voltar para avaliações
        </button>
      </div>
      <p>
        Cadastre as questões, indique o gabarito e registre as respostas. Ao salvar, a correção e os
        indicadores são calculados automaticamente.
      </p>
      <form ref={editorForm} aria-busy={saving} onSubmit={(event) => void save(event)}>
        <fieldset disabled={saving} className="assessment-editor-fields">
          <legend className="sr-only">Dados da avaliação</legend>
          <div className="assessment-form-grid">
            {(
              [
                ["title", "Nome da avaliação"],
                ["schoolId", "Escola"],
                ["classId", "Turma"],
                ["appliedAt", "Data da aplicação"],
              ] as const
            ).map(([key, label]) => {
              const options =
                key === "schoolId" ? schools.map((item) => item.name) : key === "classId" ? classNames : [];
              const change = (value: string) =>
                setInput((current) => ({
                  ...current,
                  [key]: value,
                  ...(key === "schoolId" && schools.length ? { classId: "" } : {}),
                }));
              return (
                <label key={key}>
                  {label}
                  {options.length ? (
                    <select required value={input[key]} onChange={({ currentTarget }) => change(currentTarget.value)}>
                      <option value="">Selecione</option>
                      {/* Preserva valores de avaliações anteriores ao cadastro. */}
                      {input[key] && !options.includes(input[key]) && (
                        <option value={input[key]}>{input[key]} (fora do cadastro)</option>
                      )}
                      {options.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required
                      maxLength={200}
                      type={key === "appliedAt" ? "date" : "text"}
                      value={input[key]}
                      onChange={({ currentTarget }) => change(currentTarget.value)}
                    />
                  )}
                </label>
              );
            })}
          </div>
          <section className="dashboard-card assessment-questions">
            <div className="dashboard-card-heading">
              <h2>Questões ({input.questions.length})</h2>
              <div className="dashboard-actions">
                <button
                  type="button"
                  disabled={input.questions.length >= 200}
                  onClick={() => {
                    requestedFocus.current = "question-prompt";
                    setInput((current) => ({
                      ...current,
                      questions: [...current.questions, newQuestion()],
                    }));
                    setQuestionIndex(input.questions.length);
                  }}
                >
                  Adicionar questão
                </button>
                <button
                  type="button"
                  disabled={questionIndex <= 0}
                  onClick={() => {
                    requestedFocus.current = "question-select";
                    setQuestionIndex((index) => Math.max(0, index - 1));
                  }}
                >
                  Voltar
                </button>
                <button type="button" aria-expanded={showBank} onClick={() => setShowBank((value) => !value)}>
                  {showBank ? "Fechar banco de questões" : "Buscar no banco de questões"}
                </button>
              </div>
            </div>
            {showBank && (
              <BankPicker
                usedIds={new Set(input.questions.map((q) => q.id))}
                remaining={200 - input.questions.length}
                onAdd={addFromBank}
              />
            )}
            <label>
              Questão em edição
              <select
                name="question-select"
                value={questionIndex}
                onChange={({ currentTarget }) => setQuestionIndex(Number(currentTarget.value))}
              >
                {input.questions.map((q, index) => (
                  <option value={index} key={q.id}>
                    Questão {index + 1}
                    {q.prompt ? ` — ${q.prompt.slice(0, 50)}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Enunciado
              <textarea
                name="question-prompt"
                required
                maxLength={20000}
                rows={4}
                value={question.prompt}
                onChange={({ currentTarget }) => changeQuestion({ prompt: currentTarget.value })}
              />
            </label>
            <QuestionIllustrations figures={question.illustrations ?? []} />
            <MissingFigureNotice prompt={question.prompt} figureCount={question.illustrations?.length ?? 0} audience="team" />
            {question.alternatives.map((option, index) => (
              <div className="assessment-option-row" key={option.label}>
                <label>
                  Alternativa {option.label}
                  <input
                    name={`alternative-${index}`}
                    required
                    maxLength={10000}
                    value={option.text}
                    onChange={({ currentTarget }) =>
                      changeQuestion({
                        alternatives: question.alternatives.map((a, i) =>
                          i === index ? { ...a, text: currentTarget.value } : a,
                        ),
                      })
                    }
                  />
                </label>
                <button
                  type="button"
                  disabled={
                    question.alternatives.length <= 2 ||
                    input.students.some((s) => s.answers[question.id]?.answer === option.label)
                  }
                  title="Alternativas já respondidas precisam ser corrigidas nas respostas antes de remover."
                  onClick={() => {
                    requestedFocus.current = `alternative-${Math.min(index, question.alternatives.length - 2)}`;
                    changeQuestion({
                      alternatives: question.alternatives.filter((_, i) => i !== index),
                      ...(question.answerKey === option.label ? { answerKey: "" } : {}),
                    });
                  }}
                >
                  Remover alternativa {option.label}
                </button>
              </div>
            ))}
            <div className="dashboard-actions">
              <button
                type="button"
                disabled={question.alternatives.length >= 20}
                onClick={() => {
                  const label = [..."ABCDEFGHIJKLMNOPQRST"].find(
                    (label) => !question.alternatives.some((a) => a.label === label),
                  )!;
                  requestedFocus.current = `alternative-${question.alternatives.length}`;
                  changeQuestion({ alternatives: [...question.alternatives, { label, text: "" }] });
                }}
              >
                Adicionar alternativa
              </button>
              <button
                type="button"
                disabled={input.questions.length <= 1}
                onClick={() => setConfirming("remove-question")}
              >
                Remover questão
              </button>
              {confirming === "remove-question" && (
                <ConfirmDialog
                  title={`Remover a questão ${questionIndex + 1}?`}
                  confirmLabel="Remover questão"
                  tone="danger"
                  onCancel={() => setConfirming(null)}
                  onConfirm={() => {
                  setConfirming(null);
                  requestedFocus.current = "question-select";
                  setInput((current) => ({
                    ...current,
                    questions: current.questions.filter((q) => q.id !== question.id),
                    students: current.students.map((s) => ({
                      ...s,
                      answers: Object.fromEntries(
                        Object.entries(s.answers).filter(([key]) => key !== question.id),
                      ),
                    })),
                  }));
                  setQuestionIndex(Math.max(0, questionIndex - 1));
                }}
                >
                  <p>A questão e as respostas dos alunos a ela saem desta edição. A versão salva anterior continua no histórico.</p>
                </ConfirmDialog>
              )}
            </div>
            <div className="assessment-form-grid">
              <label>
                Gabarito da questão
                <select
                  name="question-answer-key"
                  required
                  value={question.answerKey}
                  onChange={({ currentTarget }) =>
                    changeQuestion({ answerKey: currentTarget.value })
                  }
                >
                  <option value="">Selecione</option>
                  {question.alternatives.map((a) => (
                    <option key={a.label} value={a.label}>
                      {a.label} — {a.text.slice(0, 60)}
                    </option>
                  ))}
                </select>
              </label>
              <BnccSkillEditor
                key={question.id}
                ref={bnccEditor}
                selected={question.bnccSkills ?? []}
                onChange={(bnccSkills) =>
                  changeQuestion({ bnccSkills: bnccSkills.length ? bnccSkills : undefined })
                }
              />
              <label>
                Descritor (opcional)
                <input
                  maxLength={250}
                  value={question.descriptor ?? ""}
                  onChange={({ currentTarget }) =>
                    changeQuestion({ descriptor: currentTarget.value })
                  }
                />
              </label>
            </div>
          </section>
          <section className="dashboard-card">
            <div className="dashboard-card-heading">
              <div>
                <h2>Respostas dos estudantes ({input.students.length})</h2>
                <p>
                  Respostas da questão {questionIndex + 1}. Carregue os alunos da turma cadastrada ou informe identificadores. Não use e-mails.
                </p>
              </div>
              <div className="dashboard-actions">
                {classStudents.length > 0 && (
                  <button type="button" onClick={loadClassStudents}>
                    Carregar alunos da turma ({classStudents.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={input.students.length >= 500}
                  onClick={() => {
                    requestedFocus.current = `student-${input.students.length}`;
                    let next = input.students.length + 1;
                    while (input.students.some((s) => s.id === `estudante-${next}`)) next++;
                    setInput((current) => ({
                      ...current,
                      students: [...current.students, { id: `estudante-${next}`, answers: {} }],
                    }));
                    setStudentPage(Math.floor(input.students.length / 20));
                  }}
                >
                  Adicionar estudante
                </button>
              </div>
            </div>
            {input.students
              .slice(studentPage * 20, studentPage * 20 + 20)
              .map((student, offset) => {
                const index = studentPage * 20 + offset;
                const answer = student.answers[question.id] ?? { answer: null };
                return (
                  <div className="assessment-answer-row" key={index}>
                    <label>
                      Identificador do estudante {index + 1}
                      <input
                        name={`student-${index}`}
                        required
                        maxLength={200}
                        value={student.id}
                        onChange={({ currentTarget }) =>
                          setInput((current) => ({
                            ...current,
                            students: current.students.map((s, i) =>
                              i === index ? { ...s, id: currentTarget.value } : s,
                            ),
                          }))
                        }
                      />
                    </label>
                    <label>
                      Resposta
                      <select
                        aria-label={`Resposta do estudante ${index + 1}`}
                        value={answer.answer ?? ""}
                        onChange={({ currentTarget }) =>
                          setInput((current) => ({
                            ...current,
                            students: current.students.map((s, i) =>
                              i === index
                                ? {
                                    ...s,
                                    answers: {
                                      ...s.answers,
                                      [question.id]: {
                                        ...answer,
                                        answer: currentTarget.value || null,
                                      },
                                    },
                                  }
                                : s,
                            ),
                          }))
                        }
                      >
                        <option value="">Em branco</option>
                        {question.alternatives.map((a) => (
                          <option key={a.label} value={a.label}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Tempo em segundos (opcional)
                      <input
                        type="number"
                        min={0}
                        max={86400}
                        step="0.1"
                        value={answer.durationMs === undefined ? "" : answer.durationMs / 1000}
                        onChange={({ currentTarget }) => {
                          const value = currentTarget.value;
                          const { durationMs: _duration, ...withoutTime } = answer;
                          setInput((current) => ({
                            ...current,
                            students: current.students.map((s, i) =>
                              i === index
                                ? {
                                    ...s,
                                    answers: {
                                      ...s.answers,
                                      [question.id]: {
                                        ...withoutTime,
                                        ...(value !== ""
                                          ? { durationMs: Math.round(Number(value) * 1000) }
                                          : {}),
                                      },
                                    },
                                  }
                                : s,
                            ),
                          }));
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={input.students.length <= 1}
                      onClick={() => {
                        requestedFocus.current = `student-${Math.min(index, input.students.length - 2)}`;
                        setInput((current) => ({
                          ...current,
                          students: current.students.filter((_, i) => i !== index),
                        }));
                        setStudentPage(
                          Math.min(
                            studentPage,
                            Math.max(0, Math.ceil((input.students.length - 1) / 20) - 1),
                          ),
                        );
                      }}
                    >
                      Remover estudante {index + 1}
                    </button>
                  </div>
                );
              })}
            {input.students.length > 20 && (
              <nav className="bank-pagination" aria-label="Paginação de estudantes">
                <button
                  type="button"
                  disabled={!studentPage}
                  onClick={() => setStudentPage((value) => value - 1)}
                >
                  Estudantes anteriores
                </button>
                <span role="status">
                  Página {studentPage + 1} de {Math.ceil(input.students.length / 20)}
                </span>
                <button
                  type="button"
                  disabled={(studentPage + 1) * 20 >= input.students.length}
                  onClick={() => setStudentPage((value) => value + 1)}
                >
                  Próximos estudantes
                </button>
              </nav>
            )}
          </section>
          {id && (
            <label>
              Motivo da edição
              <input
                required
                maxLength={500}
                value={reason}
                onChange={({ currentTarget }) => setReason(currentTarget.value)}
                placeholder="Ex.: correção do gabarito da questão 2"
              />
            </label>
          )}
          <div className="dashboard-actions">
            <button type="submit" className="filter-primary" data-commit-bncc="">
              {saving ? "Salvando…" : id ? "Salvar nova versão" : "Salvar e corrigir avaliação"}
            </button>
            <button type="button" data-commit-bncc="" onClick={downloadDraft}>
              Baixar rascunho
            </button>
          </div>
        </fieldset>
      </form>
      {saving && <p role="status">Salvando avaliação e calculando os resultados…</p>}
      {error && (
        <p ref={editorError} role="alert" tabIndex={-1} className="feedback error">
          {error.message}
        </p>
      )}
      {conflict && (
        <p>
          O formulário continua preservado. Baixe o rascunho antes de voltar e reabrir a versão
          atual.
        </p>
      )}
    </section>
  );
}
