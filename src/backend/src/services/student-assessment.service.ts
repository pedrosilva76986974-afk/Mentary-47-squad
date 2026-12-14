import { getDatabasePool, initializeDatabase, isDatabaseConfigured } from "./database.service.js";
import { AssessmentConflictError, processAssessment, type AssessmentInput } from "./assessment.service.js";
import { DocumentValidationError } from "./document-validation.service.js";

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
function invalid(message: string): never { throw new DocumentValidationError(message); }
type StudentSummary = {
  summary: ReturnType<typeof processAssessment>["summary"];
  skills: ReturnType<typeof processAssessment>["skills"];
  descriptors: ReturnType<typeof processAssessment>["descriptors"];
  questions: ReturnType<typeof processAssessment>["questions"];
};

function studentResult(input: AssessmentInput, studentId: string): StudentSummary {
  const student = input.students.find((item) => item.id.toLocaleLowerCase("pt-BR") === studentId.toLocaleLowerCase("pt-BR"));
  if (!student) invalid("Avaliação ou estudante não encontrado.");
  const calculated = processAssessment({ ...input, students: [student] });
  return { summary: calculated.summary, skills: calculated.skills, descriptors: calculated.descriptors, questions: calculated.questions };
}

/** Alternativas marcadas pelo estudante, devolvidas só depois do envio (junto com o gabarito do resultado). */
function chosenAnswers(student: AssessmentInput["students"][number]): Record<string, string> {
  return Object.fromEntries(Object.entries(student.answers).flatMap(([id, item]) => (item?.answer ? [[id, item.answer]] : [])));
}

function validateStudentId(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 200) invalid("Informe seu identificador cadastrado na turma.");
  return value.trim();
}

function publicQuestions(input: AssessmentInput) {
  return input.questions.map(({ id, prompt, alternatives, bnccSkills, descriptor, illustrations }) => ({
    id, prompt, alternatives, ...(bnccSkills ? { bnccSkills } : {}), ...(descriptor ? { descriptor } : {}), ...(illustrations ? { illustrations } : {}),
  }));
}

export async function getStudentAssessment(id: string, studentIdInput: unknown) {
  if (!isDatabaseConfigured()) invalid("Configure o PostgreSQL para acessar as avaliações.");
  if (!uuid.test(id)) invalid("Identificador da avaliação inválido.");
  const studentId = validateStudentId(studentIdInput);
  await initializeDatabase();
  const row = (await getDatabasePool().query(
    `SELECT id,title,school_id AS "schoolId",class_id AS "classId",applied_at::text AS "appliedAt",payload
     FROM avaliacoes.aplicacoes WHERE id=$1`, [id],
  )).rows[0];
  if (!row) return undefined;
  const input = row.payload as AssessmentInput;
  const student = input.students.find((item) => item.id.toLocaleLowerCase("pt-BR") === studentId.toLocaleLowerCase("pt-BR"));
  if (!student) return undefined;
  const submission = (await getDatabasePool().query(
    `SELECT result,submitted_at AS "submittedAt" FROM avaliacoes.respostas_aluno WHERE application_id=$1 AND student_id=$2`, [id, student.id],
  )).rows[0];
  const alreadyAnswered = input.questions.every((question) => Boolean(student.answers[question.id]?.answer));
  return {
    assessment: { id: row.id, title: row.title, schoolId: row.schoolId, classId: row.classId, appliedAt: row.appliedAt },
    questions: publicQuestions(input),
    submitted: Boolean(submission) || alreadyAnswered,
    ...(submission ? { submittedAt: submission.submittedAt, result: submission.result as StudentSummary } : alreadyAnswered ? { result: studentResult(input, student.id) } : {}),
    ...(submission || alreadyAnswered ? { answers: chosenAnswers(student) } : {}),
  };
}

export async function submitStudentAssessment(id: string, studentIdInput: unknown, answersInput: unknown) {
  if (!isDatabaseConfigured()) invalid("Configure o PostgreSQL para enviar as respostas.");
  if (!uuid.test(id)) invalid("Identificador da avaliação inválido.");
  const studentId = validateStudentId(studentIdInput);
  if (!answersInput || typeof answersInput !== "object" || Array.isArray(answersInput)) invalid("Envie uma resposta para cada questão.");
  await initializeDatabase();
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const row = (await client.query("SELECT title,school_id AS \"schoolId\",class_id AS \"classId\",applied_at::text AS \"appliedAt\",payload,revision FROM avaliacoes.aplicacoes WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (!row) { await client.query("ROLLBACK"); return undefined; }
    const input = row.payload as AssessmentInput;
    const studentIndex = input.students.findIndex((item) => item.id.toLocaleLowerCase("pt-BR") === studentId.toLocaleLowerCase("pt-BR"));
    if (studentIndex < 0) { await client.query("ROLLBACK"); return undefined; }
    const student = input.students[studentIndex]!;
    const existing = await client.query("SELECT 1 FROM avaliacoes.respostas_aluno WHERE application_id=$1 AND student_id=$2", [id, student.id]);
    if (existing.rowCount) throw new AssessmentConflictError("Esta avaliação já foi enviada por este estudante.");
    const answers = answersInput as Record<string, unknown>;
    if (Object.keys(answers).length !== input.questions.length || input.questions.some((question) => typeof answers[question.id] !== "string")) invalid("Responda todas as questões antes de finalizar.");
    const normalized: Record<string, { answer: string }> = {};
    for (const question of input.questions) {
      const answer = (answers[question.id] as string).trim().toLocaleUpperCase("pt-BR");
      if (!question.alternatives.some((option) => option.label.toLocaleUpperCase("pt-BR") === answer)) invalid("Uma das respostas não corresponde às alternativas da questão.");
      normalized[question.id] = { answer };
    }
    const resultInput: AssessmentInput = {
      ...input,
      students: [{ ...student, answers: normalized }],
    };
    const personalResult = studentResult(resultInput, student.id);
    const updatedInput: AssessmentInput = {
      ...input,
      students: input.students.map((item, index) => index === studentIndex ? { ...item, answers: normalized } : item),
    };
    const results = processAssessment(updatedInput);
    const revision = Number(row.revision ?? 1) + 1;
    await client.query(
      `INSERT INTO avaliacoes.revisoes(application_id,revision,payload,results,reason)
       SELECT id,revision,payload,results,'Respostas enviadas por estudante'
       FROM avaliacoes.aplicacoes WHERE id=$1 ON CONFLICT DO NOTHING`, [id],
    );
    await client.query(
      "UPDATE avaliacoes.aplicacoes SET payload=$2,results=$3,revision=$4,updated_at=now() WHERE id=$1",
      [id, JSON.stringify(updatedInput), JSON.stringify(results), revision],
    );
    await client.query(
      "INSERT INTO avaliacoes.revisoes(application_id,revision,payload,results,reason) VALUES($1,$2,$3,$4,'Respostas enviadas por estudante') ON CONFLICT DO NOTHING",
      [id, revision, JSON.stringify(updatedInput), JSON.stringify(results)],
    );
    await client.query(
      "INSERT INTO avaliacoes.respostas_aluno(application_id,student_id,answers,result) VALUES($1,$2,$3,$4)",
      [id, student.id, JSON.stringify(normalized), JSON.stringify(personalResult)],
    );
    await client.query("COMMIT");
    return { assessment: { id, title: row.title, schoolId: row.schoolId, classId: row.classId, appliedAt: row.appliedAt }, submitted: true, result: personalResult, answers: chosenAnswers({ ...student, answers: normalized }) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
