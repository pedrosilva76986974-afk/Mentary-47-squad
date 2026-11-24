import assert from "node:assert/strict";
import { after, test } from "node:test";
import { extractDocument } from "../src/services/document-extraction.service.js";
import { identifyQuestionsDetailed } from "../src/services/question-identification.service.js";
import { closeOcrWorker } from "../src/services/ocr.service.js";
import { makeOcrCorpus } from "./fixtures/ocr-corpus.js";
after(closeOcrWorker);
test("real Portuguese OCR recovers objective questions, alternatives and answer keys from PNG JPEG and scanned PDF",{skip:process.env.MENTARY_OCR_TEST!=="1",timeout:120000},async t=>{
 for(const sample of await makeOcrCorpus())await t.test(sample.name,async()=>{
   const extraction=await extractDocument(sample.buffer,sample.mime);
   const result=await identifyQuestionsDetailed(extraction.pageTexts);
   assert.equal(result.questions.length,2,extraction.text);
   assert.deepEqual(result.questions.map(q=>q.alternatives?.length),[3,3],extraction.text);
   assert.deepEqual(result.questions.map(q=>q.answerKey),["B","B"]);
   assert.equal(extraction.questionRegions?.length,2);
 });
});
