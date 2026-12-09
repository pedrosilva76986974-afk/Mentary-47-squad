import request from "supertest";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { getReviewResult } from "../src/services/review-results.service.js";
import { startClassification, cancelClassification, getClassification, classificationIsStale } from "../src/services/pedagogical-classification.service.js";
import { assessmentFixture } from "./fixtures/assessment.js";
import { app } from "../src/app.js";
import { searchQuestionBank, selectBankQuestions, publishExistingApprovedQuestions } from "../src/services/question-bank.service.js";
import { deleteReviewResultFromDatabase } from "../src/services/postgres-review.service.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupExpiredDocuments } from "../src/services/document-retention.service.js";
import { test } from "node:test";
import { Client } from "pg";
import { closeDatabase, getDatabasePool, initializeDatabase } from "../src/services/database.service.js";
import { ASSESSMENT_RESULTS_VERSION, recalculateStoredAssessments } from "../src/services/assessment.service.js";
import { classifyPedagogy } from "../src/services/ollama.service.js";
import { findBnccCandidates } from "../src/services/bncc-classification.service.js";
import { getReviewResultFromDatabase, importLegacyReviewResult, saveReviewResultToDatabase } from "../src/services/postgres-review.service.js";
import type { ReviewResult } from "../src/services/review-results.service.js";

test("real PostgreSQL migrations, round trip, rollback and export", {
  skip: process.env.MENTARY_POSTGRES_TEST !== "1",
}, async (t) => {
  const originalUrl = process.env.DATABASE_URL;
  assert.ok(originalUrl, "Configure DATABASE_URL for the isolated PostgreSQL test.");
  const name = `mentary_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: originalUrl });
  await admin.connect();
  let created = false;
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    created = true;
    const url = new URL(originalUrl);
    url.pathname = `/${name}`;
    process.env.DATABASE_URL = url.toString();
    await initializeDatabase();
    const pool = getDatabasePool();
    assert.equal((await pool.query("SELECT * FROM schema_migrations")).rowCount, 15);
    await t.test("official BNCC catalog is seeded and searchable with or without accents", async () => {
      const count = await pool.query("SELECT stage, count(*)::int AS total FROM extrator.bncc_skills GROUP BY stage ORDER BY stage");
      assert.deepEqual(count.rows, [{ stage: "EF", total: 1304 }, { stage: "EM", total: 183 }]);
      const lookup = await request(app).get("/bncc").query({ q: "ef01ma01" }).expect(200);
      assert.equal(lookup.body.skills[0].code, "EF01MA01");
      assert.equal(lookup.body.skills[0].component, "Matemática");
      const accented = await request(app).get("/bncc").query({ q: "matemática" }).expect(200);
      const plain = await request(app).get("/bncc").query({ q: "matematica" }).expect(200);
      assert.equal(plain.body.skills.length, 20);
      assert.deepEqual(plain.body, accented.body);
      const exact = await request(app).get("/bncc").query({ codes: "ef09ma14,INEXISTENTE,EF01MA01,EF09MA14" }).expect(200);
      assert.deepEqual(exact.body.skills.map((skill: { code: string }) => skill.code), ["EF09MA14", "EF01MA01"]);
      assert.match(exact.body.skills[0].description, /teorema de Pitágoras/);
    });
    await t.test("Ollama selects official skills and grade in the regular catalog-backed classification call", async () => {
      const prompt = "Em um triângulo retângulo com catetos de 5 e 12 cm, qual é o valor da hipotenusa?";
      const candidates = await findBnccCandidates(prompt, "9º ano", "Matemática");
      assert.ok(candidates.some(candidate => candidate.code === "EF09MA14"));
      assert.ok(candidates.every(candidate => candidate.component === "Matemática" && candidate.years.includes("9º")));
      assert.ok(candidates.every(candidate => candidate.code !== "EF09MA13"), "Computing a length does not require proving the theorem");
      const basicAddition = await findBnccCandidates("Quanto é 2 + 2?", "", "");
      assert.equal(basicAddition[0]?.code, "EF01MA06");
      assert.deepEqual(await findBnccCandidates("Como funciona a arquitetura de um computador?", "", ""), []);
      const originalFetch = globalThis.fetch;
      const originalModel = process.env.OLLAMA_MODEL;
      process.env.OLLAMA_MODEL = "modelo-de-teste";
      let calls = 0;
      try {
        globalThis.fetch = async (_input, init) => {
          calls++;
          const body = JSON.parse(String(init?.body));
          const [{ candidates }] = JSON.parse(body.messages[1].content);
          const row = candidates.find((candidate: [number, string]) => candidate[1] === "EF09MA14");
          assert.ok(row, "Catalog must offer the official application of the Pythagorean theorem");
          const suggestion = { questionIndex: 0, discipline: "Matemática", grade: "2ª série", topic: "Teorema de Pitágoras", descriptor: "Calcular a hipotenusa", difficulty: "medium",
            bncc: calls === 1 ? [row[0], 50] : [50], bnccSkills: ["EF99MA99"] };
          return Response.json({ message: { content: JSON.stringify({ suggestions: [suggestion] }) } });
        };
        const question = { number: 1, text: prompt, prompt, pageStart: 1, pageEnd: 1, confidence: "high" as const };
        const [matched] = await classifyPedagogy([question]);
        assert.deepEqual(matched?.bnccSkills, ["EF09MA14"]);
        assert.equal(matched?.grade, "9º ano do Ensino Fundamental");
        const [unmatched] = await classifyPedagogy([question]);
        assert.equal(unmatched?.bnccSkills, undefined);
        assert.equal(unmatched?.grade, "");
        assert.equal(calls, 3, "The extra request classifies the matched SAEB skill.");
      } finally {
        globalThis.fetch = originalFetch;
        if (originalModel === undefined) delete process.env.OLLAMA_MODEL;
        else process.env.OLLAMA_MODEL = originalModel;
      }
    });
    // Reproduce installations whose migration 003 predates the missing-fields column.
    await pool.query("DROP VIEW extrator.approved_question_exports");
    await pool.query(`CREATE VIEW extrator.approved_question_exports AS
      SELECT question_id, document_id, position, '{}'::jsonb AS mentary_question,
      false AS is_ready_for_mentary, missing_components FROM extrator.review_questions`);
    await pool.query(await readFile("../../database/migrations/004_export_readiness.sql", "utf8"));
    const id = randomUUID();
    const review: ReviewResult = {
      documentId: id, status: "pending_review", message: "Test fixture", processedAt: new Date().toISOString(),
      origin: { id, fileName: "test.pdf", mimeType: "application/pdf", size: 1, sha256: "test", uploadedAt: new Date().toISOString() },
      pages: 1, method: "pdf-text", sourceText: "Questão de teste",
      questions: [{ id: `${id}-q1`, number: 1, text: "Questão de teste", prompt: "Quanto é 2 + 2?",
        responseType: "multiple_choice", alternatives: [{ label: "A", text: "3" }, { label: "B", text: "4" }],
        answerKey: "B", missingComponents: [], pageStart: 1, pageEnd: 1, confidence: "high", status: "pending_review",
        reviewedBy: "Revisor fictício", pedagogy: { discipline: "Matemática", grade:"1º ano", topic: "Adição", bnccSkills: ["EF01MA01"],
          descriptor: "D1", difficulty: "easy", userId: randomUUID(), institutionId: randomUUID() },
      }],
    };
    await saveReviewResultToDatabase(review);
    assert.equal(await importLegacyReviewResult(review), false);
    assert.equal((await pool.query("SELECT * FROM extrator.approved_question_exports")).rowCount, 0);
    review.questions[0]!.status = "approved";
    await saveReviewResultToDatabase(review);
    const stored = await getReviewResultFromDatabase(id);
    assert.equal(stored!.questions[0]!.answerKey, "B");
    assert.deepEqual(stored!.questions[0]!.alternatives, review.questions[0]!.alternatives);
    const exported = (await pool.query("SELECT * FROM extrator.approved_question_exports")).rows[0];
    assert.equal(exported.is_ready_for_mentary, true);
    assert.equal(exported.mentary_question.correct_answer_index, 1);
    assert.deepEqual(exported.mentary_question.answer_options, ["3", "4"]);
    for (const bncc of [null, '"legacy-invalid"']) {
      await pool.query("UPDATE extrator.review_questions SET pedagogy = jsonb_set(pedagogy, '{bnccSkills}', $1::jsonb)", [bncc ?? "null"]);
      const incomplete = (await pool.query("SELECT * FROM extrator.approved_question_exports")).rows[0];
      assert.equal(incomplete.is_ready_for_mentary, false);
      assert.ok(incomplete.missing_destination_fields.includes("metadata.bncc"));
    }
    await saveReviewResultToDatabase(review);
    // A failed write must roll back the deletion/reinsertion of prior questions.
    const invalid = structuredClone(review);
    invalid.questions[0]!.pageStart = 0;
    await assert.rejects(saveReviewResultToDatabase(invalid));
    assert.equal((await getReviewResultFromDatabase(id))!.questions[0]!.pageStart, 1);
    review.questions[0]!.status = "rejected";
    await saveReviewResultToDatabase(review);
    assert.equal((await pool.query("SELECT * FROM extrator.approved_question_exports")).rowCount, 0);
    assert.equal((await searchQuestionBank({})).total, 0, "Rejected questions must disappear");
    review.questions[0]!.status="approved";
    review.questions[0]!.pageStart=null; review.questions[0]!.pageEnd=null;
    await saveReviewResultToDatabase(review);
    assert.equal((await getReviewResultFromDatabase(id))!.questions[0]!.pageStart,null);
    const bank = await searchQuestionBank({discipline:"matemática",grade:"1º ano",topic:"Adição",descriptor:"D1",difficulty:"easy",bncc:"ef01ma01",q:"Quanto"});
    assert.equal(bank.total,1); assert.equal(bank.questions[0].sources[0].pageStart,null);
    const bankId = bank.questions[0].id;
    const duplicate=structuredClone(review); const duplicateId=randomUUID(); duplicate.documentId=duplicateId;duplicate.origin.id=duplicateId;
    duplicate.questions[0]!.id=duplicateId+"-q1";duplicate.questions[0]!.pedagogy!.grade="2º ano";
    await Promise.all([saveReviewResultToDatabase(review),saveReviewResultToDatabase(duplicate)]);
    assert.equal((await searchQuestionBank({})).total,1);
    assert.equal((await searchQuestionBank({grade:"1º ano"})).total,1,"Filters must find an older active source too");
    assert.equal((await searchQuestionBank({grade:"2º ano"})).total,1);
    assert.equal((await selectBankQuestions([bankId,bankId])).length,1);
    assert.equal((await selectBankQuestions([bankId]))[0].sources.length,2);
    await assert.rejects(selectBankQuestions([randomUUID()]));
    assert.equal((await searchQuestionBank({q:"' OR true -- %_"})).total,0);
    assert.equal((await request(app).get("/questions").query({pageSize:1})).body.total,1);
    assert.equal((await request(app).get("/questions").query({page:0})).status,400);
    assert.equal((await request(app).post("/questions/selection").send({ids:[bankId]})).body.questions[0].id,bankId);
    assert.equal((await request(app).get("/questions").query({grade:"não existe"})).body.total,0);
    await assert.rejects(pool.query("INSERT INTO banco.questions(id,fingerprint,prompt,alternatives,answer_key) VALUES($1,'invalid','Test',$2,'Z')",[randomUUID(),JSON.stringify([{label:"A",text:"1"},{label:"B",text:"2"}])]));
    await assert.rejects(pool.query(await readFile("../../database/migrations/006_unknown_source_page.down.sql","utf8")));
    await assert.rejects(pool.query(await readFile("../../database/migrations/005_local_question_bank.down.sql","utf8")));
    review.questions[0]!.status="pending_review";await saveReviewResultToDatabase(review);
    assert.equal((await selectBankQuestions([bankId]))[0].sources.length,1);
    duplicate.questions[0]!.status="rejected";await saveReviewResultToDatabase(duplicate);
    assert.equal((await searchQuestionBank({})).total,0);
    await assert.rejects(selectBankQuestions([bankId]));
    review.questions[0]!.status="approved";await saveReviewResultToDatabase(review);
    await deleteReviewResultFromDatabase(id);
    assert.equal((await searchQuestionBank({})).total,1,"Retention must preserve published content and origin");
    assert.equal((await selectBankQuestions([bankId]))[0].sources[0].origin.fileName,"test.pdf");
    assert.equal(await publishExistingApprovedQuestions(),0);
    assert.equal((await request(app).patch("/documents/"+duplicateId+"/review/questions/"+duplicateId+"-q1").send({pageStart:null})).status,400);
    assert.equal((await request(app).patch("/documents/"+duplicateId+"/review/questions/"+duplicateId+"-q1").send({pageStart:2,pageEnd:2})).status,400);
    assert.equal((await request(app).patch("/documents/"+duplicateId+"/review/questions/"+duplicateId+"-q1").send({visualReferences:[{page:1,kind:"graphic",region:{x:.9,y:0,width:.5,height:1}}]})).status,400);
    const updated=await request(app).patch("/documents/"+duplicateId+"/review/questions/"+duplicateId+"-q1").send({pageStart:null,pageEnd:null,visualReferences:[{page:1,kind:"graphic",region:{x:0,y:.1,width:1,height:.4}}]});
    assert.equal(updated.status,200);assert.equal(updated.body.questions[0].pageStart,null);assert.equal(updated.body.questions[0].visualReferences[0].association,"manual");
    const standalone=structuredClone(review), standaloneId=randomUUID();standalone.documentId=standaloneId;standalone.origin.id=standaloneId;standalone.questions[0]!.id=standaloneId+"-q1";standalone.questions[0]!.prompt="Selecione a alternativa indicada no enunciado.";standalone.questions[0]!.pedagogy={};
    await saveReviewResultToDatabase(standalone);assert.equal((await searchQuestionBank({})).total,2,"BNCC and external identities must not block the native bank");
    const concurrent = structuredClone(standalone), concurrentId = randomUUID();
    concurrent.documentId = concurrentId; concurrent.origin.id = concurrentId;
    concurrent.questions = [1, 2].map(index => ({ ...structuredClone(standalone.questions[0]!), id: `${concurrentId}-q${index}`, status: "pending_review" as const }));
    await saveReviewResultToDatabase(concurrent);
    const concurrentUpdates = await Promise.all([1, 2].map(index => request(app)
      .patch(`/documents/${concurrentId}/review/questions/${concurrentId}-q${index}`)
      .send({ prompt: `Questão ${index} revisada simultaneamente?` })));
    assert.deepEqual(concurrentUpdates.map(response => response.status), [200, 200]);
    assert.deepEqual((await getReviewResultFromDatabase(concurrentId))!.questions.map(question => question.prompt), [
      "Questão 1 revisada simultaneamente?", "Questão 2 revisada simultaneamente?",
    ]);
    await t.test("separate backend processes preserve edits and reject a stale revision", async () => {
      const child = (question: number, changes: unknown) => promisify(execFile)(process.execPath, ["--import", "tsx", "test/helpers/distributed-process.ts", "review", concurrentId, `${concurrentId}-q${question}`, JSON.stringify(changes)], { env: process.env, timeout: 15000 });
      const separate = await Promise.all([child(1, { prompt: "Processo independente 1?" }), child(2, { prompt: "Processo independente 2?" })]);
      assert.ok(separate.every(item => JSON.parse(item.stdout.trim()).status === "saved"));
      const current = (await getReviewResult(concurrentId))!;
      assert.deepEqual(current.questions.map(q => q.prompt), ["Processo independente 1?", "Processo independente 2?"]);
      const expectedRevision = current.questions[0]!.revision;
      const conflicting = await Promise.all([child(1, { prompt: "Revisor A?", expectedRevision }), child(1, { prompt: "Revisor B?", expectedRevision })]);
      assert.deepEqual(conflicting.map(item => JSON.parse(item.stdout.trim()).status).sort(), ["ReviewConflictError", "saved"]);
      const conflict = await request(app).patch(`/documents/${concurrentId}/review/questions/${concurrentId}-q1`).send({ prompt: "Versão antiga", expectedRevision });
      assert.equal(conflict.status, 409);
      assert.equal(conflict.body.code, "REVIEW_CONFLICT");
      assert.notEqual((await getReviewResult(concurrentId))!.questions[0]!.prompt, "Versão antiga");
    });
    await t.test("durable queue recovers a crashed worker, keeps partials and cancels across processes", async () => {
      const previousModel = process.env.OLLAMA_MODEL;
      process.env.OLLAMA_MODEL = "modelo-ficticio";
      const run = () => promisify(execFile)(process.execPath, ["--import", "tsx", "test/helpers/distributed-process.ts", "worker"], { env: process.env, timeout: 15000 });
      const waitingWorker = () => {
        const child = spawn(process.execPath, ["--import", "tsx", "test/helpers/distributed-process.ts", "worker", "wait"], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
        let output = "";
        const finished = new Promise<void>((resolve, reject) => { child.once("error", reject); child.once("exit", () => resolve()); });
        const started = new Promise<void>((resolve, reject) => {
          const deadline = setTimeout(() => { child.kill(); reject(new Error("Mock model did not start")); }, 10000);
          child.stdout.on("data", chunk => { output += String(chunk); if (output.includes("model-started")) { clearTimeout(deadline); resolve(); } });
          child.once("exit", () => { clearTimeout(deadline); if (!output.includes("model-started")) reject(new Error("Worker exited before the model started")); });
        });
        return { child, started, finished };
      };
      try {
        const queued = await startClassification(concurrentId);
        assert.equal(queued!.status, "queued");
        assert.equal((await startClassification(concurrentId))!.sourceHash, queued!.sourceHash);
        const crashed = waitingWorker();
        try {
          await crashed.started;
          const blocked = await run();
          assert.equal(blocked.stdout.includes("model-request"), false, "Global worker lock must prevent a second model request");
        } finally { crashed.child.kill(); await crashed.finished; }
        const job = (await getClassification(concurrentId))!;
        job.suggestions = [{ questionIndex: 0, questionId: `${concurrentId}-q1`, discipline: "Matemática", area: "Matemática", questionType: "Objetiva", grade: "", topic: "Confirmado antes da queda", descriptor: "Somar números", difficulty: "easy" }];
        job.nextIndex = 1;
        await pool.query("UPDATE extrator.classification_jobs SET job=$2,lease_until=now()-interval '1 second' WHERE document_id=$1", [concurrentId, JSON.stringify(job)]);
        const resumed = await run();
        assert.equal(resumed.stdout.split("model-request").length - 1, 1);
        const completed = (await getClassification(concurrentId))!;
        assert.equal(completed.status, "completed"); assert.equal(completed.attempts, 2);
        assert.equal(await classificationIsStale(concurrentId, completed), false, "JSONB property order must not mark a fresh classification as stale");
        assert.equal((await request(app).get(`/documents/${concurrentId}/classification`).expect(200)).body.stale, false);
        assert.equal((await startClassification(concurrentId))!.status, "completed", "Fresh completed jobs must be cached after a database round trip");
        assert.equal(completed.suggestions[0]!.topic, "Confirmado antes da queda");
        assert.equal(completed.suggestions.length, 2);
        // Force a new input, then cancel from this process while the model runs in another.
        await request(app).patch(`/documents/${concurrentId}/review/questions/${concurrentId}-q1`).send({ prompt: "Outra pergunta para cancelar?" }).expect(200);
        await startClassification(concurrentId);
        const cancelled = waitingWorker();
        try { await cancelled.started; await cancelClassification(concurrentId); await cancelled.finished; }
        finally { cancelled.child.kill(); }
        assert.equal((await getClassification(concurrentId))!.status, "cancelled");
        assert.equal((await pool.query("SELECT lease_until FROM extrator.classification_jobs WHERE document_id=$1", [concurrentId])).rows[0].lease_until, null);
        await startClassification(concurrentId); await cancelClassification(concurrentId);
        await run(); assert.equal((await getClassification(concurrentId))!.status, "cancelled");
      } finally { if (previousModel === undefined) delete process.env.OLLAMA_MODEL; else process.env.OLLAMA_MODEL = previousModel; }
    });
    await t.test("assessment HTTP import is durable, idempotent, filtered and rejects conflicting imports", async () => {
      const imported = await request(app).post("/assessments").send(assessmentFixture).expect(201);
      const assessmentId = imported.body.id;
      assert.equal(imported.body.results.summary.percentage, 50);
      const duplicateAssessment = await request(app).post("/assessments").send(assessmentFixture).expect(200);
      assert.equal(duplicateAssessment.body.id, assessmentId);
      await request(app).post("/assessments").send({ ...assessmentFixture, title: "Dados diferentes" }).expect(409);
      const storedAssessment = await request(app).get(`/assessments/${assessmentId}`).expect(200);
      assert.equal(storedAssessment.body.results.students.length, 3);
      // Resultados gravados com a regra antiga são recalculados na inicialização.
      await getDatabasePool().query("UPDATE avaliacoes.aplicacoes SET results=results - 'version' || '{\"absentStudents\":0}' WHERE id=$1", [assessmentId]);
      assert.equal(await recalculateStoredAssessments(), 1);
      const recalculated = await request(app).get(`/assessments/${assessmentId}`).expect(200);
      assert.equal(recalculated.body.results.absentStudents, 1);
      assert.equal(recalculated.body.results.version, ASSESSMENT_RESULTS_VERSION);
      assert.equal(storedAssessment.body.questions[0].id, assessmentFixture.questions[0]!.id);
      assert.deepEqual(storedAssessment.body.questions[0].bnccSkills, assessmentFixture.questions[0]!.bnccSkills);
      assert.equal("students" in storedAssessment.body, false, "Dashboard must not expose the raw student answer payload");
      assert.equal((await request(app).get("/assessments").query({ classId: assessmentFixture.classId, from: "2026-11-01", to: "2026-11-30" }).expect(200)).body.total, 1);
      assert.equal((await request(app).get("/assessments").query({ schoolId: "outra-escola" }).expect(200)).body.total, 0);
      await request(app).get("/assessments").query({ from: "2026-02-30" }).expect(400);
      await request(app).get("/assessments").query({ page: 0 }).expect(400);
      const invalidAssessment = structuredClone(assessmentFixture); invalidAssessment.questions[0]!.answerKey = "Z";
      await request(app).post("/assessments").send(invalidAssessment).expect(400);
    });
    await t.test("student answers a class assessment without seeing its key and results update once", async () => {
      const payload = structuredClone(assessmentFixture);
      payload.externalId = `student-flow-${randomUUID()}`;
      const studentId = payload.students[2]!.id;
      const created = await request(app).post("/assessments").send(payload).expect(201);
      const url = `/assessments/${created.body.id}/student`;
      const opened = await request(app).get(url).query({ studentId }).expect(200);
      assert.equal(opened.body.submitted, false);
      assert.equal(opened.body.questions.length, payload.questions.length);
      assert.equal("answerKey" in opened.body.questions[0], false);
      assert.equal("answers" in opened.body, false, "Chosen answers only come back after submission");
      const answers = Object.fromEntries(payload.questions.map((question) => [question.id, question.answerKey]));
      const submitted = await request(app).post(url).send({ studentId, answers }).expect(200);
      assert.equal(submitted.body.result.summary.correct, payload.questions.length);
      assert.equal(submitted.body.result.summary.percentage, 100);
      assert.deepEqual(submitted.body.answers, answers);
      const reopened = await request(app).get(url).query({ studentId }).expect(200);
      assert.equal(reopened.body.submitted, true);
      assert.equal(reopened.body.result.summary.percentage, 100);
      assert.deepEqual(reopened.body.answers, answers);
      assert.equal(reopened.body.result.questions[0].answerKey, payload.questions[0]!.answerKey);
      await request(app).post(url).send({ studentId, answers }).expect(409);
      const dashboard = await request(app).get(`/assessments/${created.body.id}`).expect(200);
      assert.equal(dashboard.body.results.students.find((student: { id: string }) => student.id === studentId).correct, payload.questions.length);
    });
    await t.test("assessment edits preserve snapshots and settings reject stale writes", async () => {
      const first=await request(app).post("/assessments").send({...assessmentFixture,externalId:"editable-fixture"}).expect(201);
      const id=first.body.id;
      const initial=await request(app).get(`/assessments/${id}/edit`).expect(200);
      assert.equal(initial.body.revision,1);
      const changed=structuredClone(initial.body.payload);changed.questions[1].answerKey="B";
      const update={payload:changed,expectedRevision:1,reason:"Correção do gabarito"};
      const attempts=await Promise.all([request(app).put(`/assessments/${id}`).send(update),request(app).put(`/assessments/${id}`).send(update)]);
      assert.deepEqual(attempts.map(response=>response.status).sort(),[200,409]);
      const versions=await request(app).get(`/assessments/${id}/revisions`).expect(200);
      assert.deepEqual(versions.body.revisions.map((row:{revision:number})=>row.revision),[2,1]);
      assert.equal(versions.body.revisions[0].reason,"Correção do gabarito");
      assert.notDeepEqual(versions.body.revisions[0].summary,versions.body.revisions[1].summary);
      assert.deepEqual((await pool.query("SELECT payload FROM avaliacoes.revisoes WHERE application_id=$1 AND revision=1",[id])).rows[0].payload,initial.body.payload);
      await request(app).put(`/assessments/${id}`).send({...update,expectedRevision:2,reason:""}).expect(400);
      await request(app).put(`/assessments/${id}`).send({...update,expectedRevision:2,payload:{...changed,externalId:"changed"}}).expect(400);
      const history=await request(app).get(`/assessments/${id}/history`).expect(200);
      assert.equal(history.body.applications.filter((row:{id:string})=>row.id===id).length,1);
      assert.equal(new Set(history.body.applications.map((row:{questionSet:string})=>row.questionSet)).size,2);
      const configUrl="/assessments/settings/escola-configuravel";
      const defaults=await request(app).get(configUrl).expect(200);assert.equal(defaults.body.revision,0);
      const config={...defaults.body.config,minimumResponses:3};
      const settings=await Promise.all([request(app).put(configUrl).send({config,expectedRevision:0}),request(app).put(configUrl).send({config,expectedRevision:0})]);
      assert.deepEqual(settings.map(response=>response.status).sort(),[200,409]);
      assert.equal((await request(app).get(configUrl).expect(200)).body.config.minimumResponses,3);
      await request(app).put(configUrl).send({config:{...config,minimumResponses:0},expectedRevision:1}).expect(400);
      assert.equal((await request(app).get("/assessments/settings/outra-escola").expect(200)).body.revision,0);
      await assert.rejects(pool.query(await readFile("../../database/migrations/009_assessment_editing_and_settings.down.sql","utf8")));
    });
    const assessmentDocumentId = randomUUID();
    await t.test("saved assessment keeps its illustrated crop when reopened", async () => {
      const payload = structuredClone(assessmentFixture);
      payload.externalId = "illustrated-fixture";
      const illustrations = [{ documentId: assessmentDocumentId, page: 1, region: { x: .1, y: .2, width: .3, height: .4 } }];
      payload.questions[0]!.illustrations = illustrations;
      const { body } = await request(app).post("/assessments").send(payload).expect(201);
      const { body: editable } = await request(app).get(`/assessments/${body.id}/edit`).expect(200);
      assert.deepEqual(editable.payload.questions[0].illustrations, illustrations);
      assert.equal(editable.payload.questions[1].illustrations, undefined);
    });
    await t.test("extraction trash preserves bank publications, cancels jobs and restores safely",async()=>{
      const id=standaloneId;
      const before=(await request(app).get(`/documents/${id}/review`).expect(200)).body;
      const history=await request(app).get("/documents").query({q:id}).expect(200);
      assert.equal(history.body.total,1);assert.equal(history.body.extractions[0].questionCount,1);
      assert.equal("sourceText" in history.body.extractions[0],false);
      assert.equal((await request(app).get("/documents").query({q:"%"}).expect(200)).body.total,0,"Search wildcards must be literal");
      const historyFirst=(await request(app).get("/documents").query({pageSize:"1"}).expect(200)).body;
      const historySecond=(await request(app).get("/documents").query({pageSize:"1",page:"2"}).expect(200)).body;
      assert.notEqual(historyFirst.extractions[0].id,historySecond.extractions[0].id);
      const expectedRevisions=before.questions.map(({id,revision}:{id:string;revision:string})=>({id,revision}));
      const count=(await searchQuestionBank({})).total;
      const bankOrigin = async () => (await searchQuestionBank({})).questions
        .flatMap(question => question.sources).find(source => source.documentId === id);
      assert.equal((await bankOrigin())?.reviewState, "active");
      await request(app).delete(`/documents/${id}`).send({expectedRevisions:expectedRevisions.map((item:{id:string;revision:string})=>({...item,revision:"stale"}))}).expect(409);
      await pool.query("INSERT INTO extrator.classification_jobs(document_id,job,state) VALUES($1,$2,'queued') ON CONFLICT(document_id) DO UPDATE SET job=EXCLUDED.job,state='queued'",[id,JSON.stringify({documentId:id,status:"queued",suggestions:[]})]);
      await request(app).delete(`/documents/${id}`).send({expectedRevisions}).expect(200);
      await request(app).get(`/documents/${id}/review`).expect(404);
      assert.equal((await request(app).get("/documents").query({q:id}).expect(200)).body.total,0);
      const trash=await request(app).get("/documents").query({q:id,state:"deleted"}).expect(200);
      assert.equal(trash.body.total,1);assert.ok(trash.body.extractions[0].deletedAt);
      await request(app).patch(`/documents/${id}/review/questions/${id}-q1`).send({reviewedBy:"Should not change"}).expect(404);
      assert.equal((await searchQuestionBank({})).total,count);
      assert.equal((await bankOrigin())?.reviewState, "deleted");
      assert.equal((await pool.query("SELECT state FROM extrator.classification_jobs WHERE document_id=$1",[id])).rows[0].state,"cancelled");
      await assert.rejects(pool.query(await readFile("../../database/migrations/010_extraction_trash.down.sql","utf8")));
      await request(app).post(`/documents/${id}/restore`).expect(200);
      const restored=(await request(app).get(`/documents/${id}/review`).expect(200)).body;
      assert.deepEqual(restored.questions,before.questions);
      assert.equal((await bankOrigin())?.reviewState, "active");
      assert.equal((await request(app).get("/questions").expect(200)).headers["cache-control"],"no-store");
    });
    await deleteReviewResultFromDatabase(concurrentId);
    const firstPage=await searchQuestionBank({pageSize:"1"}),secondPage=await searchQuestionBank({pageSize:"1",page:"2"});
    assert.notEqual(firstPage.questions[0].id,secondPage.questions[0].id);assert.equal(secondPage.total,2);assert.equal((await searchQuestionBank({page:"3",pageSize:"1"})).questions.length,0);
    const directory=await mkdtemp(join(tmpdir(),"mentary-bank-retention-"));
    const previousRegistry=process.env.MENTARY_UPLOAD_REGISTRY, previousDocs=process.env.MENTARY_DOCUMENT_DIRECTORY;
    process.env.MENTARY_UPLOAD_REGISTRY=join(directory,"manifest.json");process.env.MENTARY_DOCUMENT_DIRECTORY=join(directory,"documents");
    try {
      const old="2000-01-01T00:00:00.000Z";await mkdir(process.env.MENTARY_DOCUMENT_DIRECTORY,{recursive:true});
      await writeFile(process.env.MENTARY_UPLOAD_REGISTRY,JSON.stringify([
        {...standalone.origin,uploadedAt:old},{...duplicate.origin,uploadedAt:old},
        {...standalone.origin,id:assessmentDocumentId,uploadedAt:old},
      ]));
      await writeFile(join(process.env.MENTARY_DOCUMENT_DIRECTORY,standaloneId+".pdf"),"fixture");await writeFile(join(process.env.MENTARY_DOCUMENT_DIRECTORY,duplicateId+".pdf"),"fixture");
      const assessmentOriginal = join(process.env.MENTARY_DOCUMENT_DIRECTORY, assessmentDocumentId+".pdf");
      await writeFile(assessmentOriginal, "assessment original");
      assert.equal(await cleanupExpiredDocuments(),1);assert.ok(await getReviewResultFromDatabase(standaloneId));assert.equal(await getReviewResultFromDatabase(duplicateId),undefined);
      assert.equal(await readFile(assessmentOriginal,"utf8"), "assessment original");
      assert.equal(JSON.parse(await readFile(process.env.MENTARY_UPLOAD_REGISTRY,"utf8")).length,2);
    } finally {
      if(previousRegistry===undefined)delete process.env.MENTARY_UPLOAD_REGISTRY;else process.env.MENTARY_UPLOAD_REGISTRY=previousRegistry;
      if(previousDocs===undefined)delete process.env.MENTARY_DOCUMENT_DIRECTORY;else process.env.MENTARY_DOCUMENT_DIRECTORY=previousDocs;
      assert.ok(directory.startsWith(join(tmpdir(),"mentary-bank-retention-")));await rm(directory,{recursive:true,force:true});
    }

  } finally {
    await closeDatabase();
    process.env.DATABASE_URL = originalUrl;
    try {
      if (created) await admin.query(`DROP DATABASE "${name}"`);
    } finally { await admin.end(); }
  }
});
