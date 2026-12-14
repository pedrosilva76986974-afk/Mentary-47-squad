import { createHash } from "node:crypto";
import { getDatabasePool, initializeDatabase, isDatabaseConfigured } from "../src/services/database.service.js";
import { processAssessment, validateAssessment } from "../src/services/assessment.service.js";
import { questionQuality } from "../../frontend/src/utils/question-quality.js";

const rosterFirstNames = [
  "Ana", "Bruno", "Camila", "Daniel", "Elisa", "Felipe", "Gabriela", "Heitor", "Isabela", "João",
  "Karina", "Lucas", "Marina", "Nicolas", "Olívia", "Pedro", "Rafaela", "Samuel", "Talita", "Vinícius",
];
const surnames = ["Almeida", "Barbosa", "Campos", "Dias", "Esteves", "Freitas"];
const schools = [
  { key: "bosque", name: "Escola Municipal Bosque das Andorinhas", classes: [{ key: "5a", name: "5º ano A", grade: "5º ano do Ensino Fundamental" }, { key: "6a", name: "6º ano A", grade: "6º ano do Ensino Fundamental" }] },
  { key: "paineiras", name: "Escola Municipal Vale das Paineiras", classes: [{ key: "5b", name: "5º ano B", grade: "5º ano do Ensino Fundamental" }, { key: "7a", name: "7º ano A", grade: "7º ano do Ensino Fundamental" }] },
  { key: "jardim", name: "Escola Municipal Jardim do Horizonte", classes: [{ key: "6b", name: "6º ano B", grade: "6º ano do Ensino Fundamental" }, { key: "7b", name: "7º ano B", grade: "7º ano do Ensino Fundamental" }] },
];
const studentCount = 20;
const questionCount = 10;

function stableUuid(key: string): string {
  const bytes = createHash("sha1").update(`mentary-sample-data-v1:${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function rosterName(index: number): string {
  return `${rosterFirstNames[index % rosterFirstNames.length]} ${surnames[Math.floor(index / rosterFirstNames.length)]}`;
}

type VisualReference = { page?: number; region?: { x: number; y: number; width: number; height: number }; association?: string; extractionWarning?: string };

function illustrationsOf(documentId: string, references: unknown) {
  const figures = (Array.isArray(references) ? (references as VisualReference[]) : []).flatMap(({ page, region, association, extractionWarning }) =>
    region && typeof page === "number" && association !== "unconfirmed" && !extractionWarning ? [{ documentId, page, region: { ...region } }] : [],
  );
  return figures.length ? { illustrations: figures.slice(0, 20) } : {};
}

async function classifiedQuestions(grade: string) {
  const { rows } = await getDatabasePool().query(
    `SELECT q.id, q.prompt, q.alternatives, q.answer_key AS "answerKey", s.pedagogy,
            s.document_id AS "documentId", s.visual_references AS "visualReferences"
       FROM banco.questions q
       JOIN LATERAL (
         SELECT z.* FROM banco.question_sources z
         WHERE z.question_id=q.id AND z.active
         ORDER BY z.updated_at DESC,z.review_question_id LIMIT 1
       ) s ON true
       JOIN extrator.review_documents d ON d.document_id=s.document_id AND d.deleted_at IS NULL
      WHERE s.origin->>'fileName' LIKE 'mentary-acervo-v2-%'
        AND s.pedagogy->>'discipline'='Matemática'
        AND s.pedagogy->>'grade'=$1
        AND jsonb_typeof(s.pedagogy->'bnccSkills')='array'
        AND jsonb_array_length(s.pedagogy->'bnccSkills')>0
        AND nullif(s.pedagogy->>'descriptor','') IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(s.pedagogy->'bnccSkills') skill
          WHERE NOT EXISTS (SELECT 1 FROM extrator.bncc_skills b WHERE b.code=skill.value)
        )
      ORDER BY q.created_at DESC,q.id LIMIT 100`,
    [grade],
  );
  if (rows.length < questionCount) throw new Error(`O acervo classificado não tem ${questionCount} questões BNCC para ${grade}.`);
  return rows.slice(0, questionCount).map((row) => ({
    id: String(row.id),
    prompt: String(row.prompt),
    alternatives: row.alternatives as Array<{ label: string; text: string }>,
    answerKey: String(row.answerKey),
    bnccSkills: (row.pedagogy as { bnccSkills: string[] }).bnccSkills,
    descriptor: String((row.pedagogy as { descriptor: string }).descriptor),
    // Mesma regra da tela: só figuras com região confirmada. Sem isso a prática mostra "cita uma tabela que não aparece aqui".
    ...illustrationsOf(String(row.documentId), row.visualReferences),
  }));
}

function buildResponses(questions: Awaited<ReturnType<typeof classifiedQuestions>>, rosterIds: string[], period: 1 | 2) {
  return rosterIds.map((studentId, studentIndex) => ({
    id: studentId,
    answers: Object.fromEntries(questions.map((question, questionIndex) => {
      const labels = question.alternatives.map((alternative) => alternative.label);
      const keyIndex = labels.indexOf(question.answerKey);
      let answer: string | null;
      if (period === 2 && questionIndex === 2 && studentIndex % 10 < 3) answer = null;
      else {
        const correctCount = questionIndex === 0 ? (period === 1 ? 12 : 19)
          : questionIndex === 1 ? (period === 1 ? 4 : 3)
            : Math.max(5, Math.min(16, 8 + ((studentIndex * 7 + questionIndex * 3 + period) % 9) + (period - 1) * 2));
        const correct = studentIndex < correctCount;
        answer = correct ? question.answerKey : labels[(keyIndex + (questionIndex === 1 ? 1 : 1 + ((studentIndex + questionIndex) % (labels.length - 1)))) % labels.length]!;
      }
      return [question.id, { answer, durationMs: 35_000 + studentIndex * 1_350 + questionIndex * 1_100 }];
    })),
  }));
}

function buildBlankResponses(questions: Awaited<ReturnType<typeof classifiedQuestions>>, rosterIds: string[]) {
  return rosterIds.map((studentId) => ({
    id: studentId,
    answers: Object.fromEntries(questions.map((question) => [question.id, { answer: null }])),
  }));
}

async function main() {
  if (!isDatabaseConfigured()) throw new Error("Configure DATABASE_URL para criar o conjunto sintético.");
  await initializeDatabase();
  const pool = getDatabasePool();
  const questionsByGrade = new Map<string, Awaited<ReturnType<typeof classifiedQuestions>>>();
  for (const grade of new Set(schools.flatMap((school) => school.classes.map((item) => item.grade))))
    questionsByGrade.set(grade, await classifiedQuestions(grade));

  const client = await pool.connect();
  const resultSummary: Array<{ school: string; class: string; title: string; id: string; students: number; questions: number; percentage: number; availableToAnswer: boolean; qualityFlags: string[] }> = [];
  try {
    await client.query("BEGIN");
    for (const school of schools) {
      const schoolId = stableUuid(`school:${school.key}`);
      await client.query(
        `INSERT INTO cadastro.escolas(id,name) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name`,
        [schoolId, school.name],
      );
      for (const item of school.classes) {
        const classId = stableUuid(`class:${school.key}:${item.key}`);
        await client.query(
          `INSERT INTO cadastro.turmas(id,school_id,name) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET school_id=EXCLUDED.school_id,name=EXCLUDED.name`,
          [classId, schoolId, item.name],
        );
        const roster = Array.from({ length: studentCount }, (_, index) => {
          const id = stableUuid(`student:${school.key}:${item.key}:${index + 1}`);
          return { id, name: rosterName(index) };
        });
        for (const student of roster)
          await client.query(
            `INSERT INTO cadastro.alunos(id,class_id,name) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET class_id=EXCLUDED.class_id,name=EXCLUDED.name`,
            [student.id, classId, student.name],
          );

        const questions = questionsByGrade.get(item.grade)!;
        const activitiesByStudent = new Map(roster.map((student) => [student.name, 0]));
        const activities = [
          { period: 1, title: `Diagnóstico de Matemática · ${item.name}`, appliedAt: "2026-03-10", completed: true },
          { period: 2, title: `Acompanhamento de Matemática · ${item.name}`, appliedAt: "2026-05-19", completed: true },
          { period: 3, title: `Atividade de prática 1 · Matemática · ${item.name}`, appliedAt: "2026-08-17", completed: false },
          { period: 4, title: `Atividade de prática 2 · Matemática · ${item.name}`, appliedAt: "2026-10-05", completed: false },
        ] as const;
        for (const activity of activities) {
          const { period, title, appliedAt, completed } = activity;
          const input = validateAssessment({
            externalId: `mentary-dataset-2026-${school.key}-${item.key}-etapa-${period}`,
            schoolId, classId, title, appliedAt,
            questions,
            students: completed
              ? buildResponses(questions, roster.map((student) => student.name), period as 1 | 2)
              : buildBlankResponses(questions, roster.map((student) => student.name)),
          });
          for (const student of input.students) activitiesByStudent.set(student.id, (activitiesByStudent.get(student.id) ?? 0) + 1);
          const results = processAssessment(input);
          if (completed && (results.summary.total !== studentCount * questionCount || results.skills.length === 0 || results.descriptors.length === 0))
            throw new Error(`Resultado incompleto para ${title}.`);
          if (!completed && (results.summary.total !== 0 || results.absentStudents !== studentCount))
            throw new Error(`A atividade aberta ${title} deveria estar sem respostas.`);
          const flags = results.questions.flatMap((question) => questionQuality(question).map((flag) => flag.kind));
          if (period === 2 && (!flags.includes("easy") || !flags.includes("distractor") || !flags.includes("omitted")))
            throw new Error(`Os casos de análise de qualidade não foram exercitados em ${title}: ${flags.join(",")}.`);

          const id = stableUuid(`assessment:${school.key}:${item.key}:${period}`);
          const inserted = await client.query(
            `INSERT INTO avaliacoes.aplicacoes(id,external_id,school_id,class_id,applied_at,title,payload,results)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT(external_id) DO UPDATE SET
               school_id=EXCLUDED.school_id,class_id=EXCLUDED.class_id,applied_at=EXCLUDED.applied_at,
               title=EXCLUDED.title,payload=EXCLUDED.payload,results=EXCLUDED.results,updated_at=now()
             RETURNING id`,
            [id, input.externalId, schoolId, classId, appliedAt, title, JSON.stringify(input), JSON.stringify(results)],
          );
          resultSummary.push({ school: school.name, class: item.name, title, id: String(inserted.rows[0].id), students: input.students.length, questions: input.questions.length, percentage: results.summary.percentage, availableToAnswer: !completed, qualityFlags: [...new Set(flags)] });
        }
        const underAssigned = [...activitiesByStudent].filter(([, count]) => count < 2);
        if (underAssigned.length) throw new Error(`${underAssigned.length} aluno(s) de ${item.name} têm menos de duas atividades.`);
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  console.log(JSON.stringify({ schools: schools.length, classes: schools.reduce((total, school) => total + school.classes.length, 0), students: schools.reduce((total, school) => total + school.classes.length * studentCount, 0), assessments: resultSummary.length, results: resultSummary }, null, 2));
  await pool.end();
}

main().catch(async (error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  if (isDatabaseConfigured()) await getDatabasePool().end().catch(() => undefined);
  process.exitCode = 1;
});
