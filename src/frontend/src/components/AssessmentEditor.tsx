import { newQuestion } from "../utils/assessment-input.js";
import { useEffect, useState, type FormEvent } from "react";
import type { AssessmentInput } from "../types/assessment.js";
import { readApiResponse } from "../utils/api-response.js";
import { QuestionIllustrations } from "./QuestionIllustrations.js";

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
  const [questionIndex, setQuestionIndex] = useState(0);
  const [bncc, setBncc] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.questions.map((q) => [q.id, (q.bnccSkills ?? []).join(", ")])),
  );
  const [studentPage, setStudentPage] = useState(0);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const question = input.questions[questionIndex]!;
  const dirty =
    JSON.stringify(input) !== JSON.stringify(initial) ||
    initial.questions.some((q) => (bncc[q.id] ?? "") !== (q.bnccSkills ?? []).join(", "));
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
  function payload() {
    return {
      ...input,
      questions: input.questions.map((q) => {
        const { bnccSkills: _skills, descriptor: _descriptor, ...content } = q;
        const skills = (bncc[q.id] ?? (q.bnccSkills ?? []).join(", "))
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean);
        return {
          ...content,
          ...(skills.length ? { bnccSkills: [...new Set(skills)] } : {}),
          ...(q.descriptor?.trim() ? { descriptor: q.descriptor.trim() } : {}),
        };
      }),
    };
  }
  function downloadDraft() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload(), null, 2)], { type: "application/json" }),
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
    const invalidQuestion = input.questions.findIndex(
      (q) =>
        !q.prompt.trim() ||
        q.alternatives.some((a) => !a.text.trim()) ||
        !q.alternatives.some((a) => a.label === q.answerKey),
    );
    if (invalidQuestion >= 0) {
      setQuestionIndex(invalidQuestion);
      setError(
        `Complete o enunciado, as alternativas e o gabarito da questão ${invalidQuestion + 1}.`,
      );
      return;
    }
    const studentIds = new Set<string>();
    const invalidStudent = input.students.findIndex((student) => {
      const invalid = !student.id.trim() || studentIds.has(student.id);
      studentIds.add(student.id);
      return invalid;
    });
    if (invalidStudent >= 0) {
      setStudentPage(Math.floor(invalidStudent / 20));
      setError(
        `Confira o identificador do estudante ${invalidStudent + 1}: ele deve ser preenchido e único.`,
      );
      return;
    }
    setSaving(true);
    setError("");
    setConflict(false);
    try {
      const response = await fetch(id ? `/assessments/${encodeURIComponent(id)}` : "/assessments", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          id ? { payload: payload(), expectedRevision: revision, reason } : payload(),
        ),
      });
      if (response.status === 409) setConflict(true);
      const result = await readApiResponse<{ id: string }>(response);
      onSaved(result.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Não foi possível salvar a avaliação.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="assessment-editor" aria-label={id ? "Editar avaliação" : "Nova avaliação"}>
      <div className="dashboard-card-heading">
        <div>
          <p className="dashboard-eyebrow">CADASTRO DE AVALIAÇÕES</p>
          <h2>{id ? "Editar avaliação" : "Nova avaliação"}</h2>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            if (!dirty || window.confirm("Descartar as alterações não salvas desta avaliação?"))
              onCancel();
          }}
        >
          Voltar para avaliações
        </button>
      </div>
      <p>
        Cadastre as questões, indique o gabarito e registre as respostas. Ao salvar, a correção e os
        indicadores são calculados automaticamente.
      </p>
      <form onSubmit={(event) => void save(event)}>
        <fieldset disabled={saving} className="assessment-editor-fields">
          <div className="assessment-form-grid">
            {(
              [
                ["title", "Nome da avaliação"],
                ["schoolId", "Escola"],
                ["classId", "Turma"],
                ["appliedAt", "Data da aplicação"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  required
                  maxLength={200}
                  type={key === "appliedAt" ? "date" : "text"}
                  value={input[key]}
                  onChange={({ currentTarget }) =>
                    setInput((current) => ({ ...current, [key]: currentTarget.value }))
                  }
                />
              </label>
            ))}
          </div>
          <section className="dashboard-card">
            <div className="dashboard-card-heading">
              <h3>Questões ({input.questions.length})</h3>
              <button
                type="button"
                disabled={input.questions.length >= 200}
                onClick={() => {
                  setInput((current) => ({
                    ...current,
                    questions: [...current.questions, newQuestion()],
                  }));
                  setQuestionIndex(input.questions.length);
                }}
              >
                Adicionar questão
              </button>
            </div>
            <label>
              Questão em edição
              <select
                aria-label="Questão em edição"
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
                required
                maxLength={20000}
                rows={4}
                value={question.prompt}
                onChange={({ currentTarget }) => changeQuestion({ prompt: currentTarget.value })}
              />
            </label>
            <QuestionIllustrations figures={question.illustrations ?? []} />
            {question.alternatives.map((option, index) => (
              <div className="assessment-option-row" key={option.label}>
                <label>
                  Alternativa {option.label}
                  <input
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
                  onClick={() =>
                    changeQuestion({
                      alternatives: question.alternatives.filter((_, i) => i !== index),
                      ...(question.answerKey === option.label ? { answerKey: "" } : {}),
                    })
                  }
                >
                  Remover {option.label}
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
                  changeQuestion({ alternatives: [...question.alternatives, { label, text: "" }] });
                }}
              >
                Adicionar alternativa
              </button>
              <button
                type="button"
                disabled={input.questions.length <= 1}
                onClick={() => {
                  if (
                    !window.confirm(
                      "Remover esta questão e suas respostas desta edição? A versão salva anterior será preservada no histórico.",
                    )
                  )
                    return;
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
                Remover questão
              </button>
            </div>
            <div className="assessment-form-grid">
              <label>
                Gabarito
                <select
                  required
                  aria-label="Gabarito da avaliação"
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
              <label>
                Habilidades BNCC (separadas por vírgula)
                <input
                  value={bncc[question.id] ?? (question.bnccSkills ?? []).join(", ")}
                  onChange={({ currentTarget }) =>
                    setBncc((current) => ({ ...current, [question.id]: currentTarget.value }))
                  }
                />
              </label>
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
                <h3>Respostas dos estudantes ({input.students.length})</h3>
                <p>
                  Respostas da questão {questionIndex + 1}. Use identificadores, sem nomes ou
                  e-mails.
                </p>
              </div>
              <button
                type="button"
                disabled={input.students.length >= 500}
                onClick={() => {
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
              <div className="bank-pagination">
                <button
                  type="button"
                  disabled={!studentPage}
                  onClick={() => setStudentPage((value) => value - 1)}
                >
                  Estudantes anteriores
                </button>
                <span>
                  Página {studentPage + 1} de {Math.ceil(input.students.length / 20)}
                </span>
                <button
                  type="button"
                  disabled={(studentPage + 1) * 20 >= input.students.length}
                  onClick={() => setStudentPage((value) => value + 1)}
                >
                  Próximos estudantes
                </button>
              </div>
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
            <button type="submit">
              {saving ? "Salvando…" : id ? "Salvar nova versão" : "Salvar e corrigir avaliação"}
            </button>
            <button type="button" onClick={downloadDraft}>
              Baixar rascunho
            </button>
          </div>
        </fieldset>
      </form>
      {error && (
        <p role="alert" className="feedback error">
          {error}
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
