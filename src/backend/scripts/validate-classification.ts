import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { classifyPedagogy } from "../src/services/ollama.service.js";
import type { ParsedQuestion } from "../src/services/question-parser.service.js";
import { isUsefulDescriptor } from "../src/services/pedagogical-fields.service.js";

const samples = [
  { id: "porcentagem", expected: ["matematica"], area: "Matemática", prompt: "Qual é o resultado de 20% de 150?", alternatives: ["15", "30", "50", "75"] },
  { id: "independencia", expected: ["historia"], area: "Ciências Humanas", prompt: "Qual acontecimento marcou a independência política do Brasil em 1822?", alternatives: ["Proclamação da República", "Grito do Ipiranga", "Abolição da escravidão", "Inconfidência Mineira"] },
  { id: "verbo", expected: ["portugues", "lingua portuguesa"], area: "Linguagens", prompt: "Na frase 'As crianças brincavam no parque', qual palavra é um verbo?", alternatives: ["crianças", "brincavam", "parque", "As"] },
  { id: "celula", expected: ["biologia", "ciencias"], area: "Ciências da Natureza", prompt: "Qual organela celular é responsável pela maior parte da produção de ATP na respiração aeróbica?", alternatives: ["Lisossomo", "Mitocôndria", "Ribossomo", "Complexo golgiense"] },
  { id: "cpu", expected: ["informatica", "computacao", "ciencia da computacao"], area: "Computação", prompt: "Na arquitetura de um computador, qual componente da CPU executa operações aritméticas e lógicas?", alternatives: ["Unidade de Controle", "Registrador de Instrução", "Unidade Lógica e Aritmética", "Memória cache"] },
  { id: "ohm", expected: ["fisica"], area: "Ciências da Natureza", prompt: "Em um circuito elétrico, qual relação expressa a Lei de Ohm entre tensão, resistência e corrente?", alternatives: ["V = R × I", "P = V × I", "E = m × c²", "F = m × a"] },
  { id: "transformacao", expected: ["quimica", "ciencias"], area: "Ciências da Natureza", prompt: "Qual característica identifica uma transformação química?", alternatives: ["Formação de novas substâncias", "Mudança de posição", "Divisão de um objeto em partes", "Mudança apenas do formato"] },
  { id: "cartografia", expected: ["geografia"], area: "Ciências Humanas", prompt: "O que as curvas de nível representam em um mapa topográfico?", alternatives: ["Pontos de mesma altitude", "Limites políticos", "Ventos predominantes", "Fusos horários"] },
  { id: "ingles", expected: ["ingles", "lingua inglesa"], area: "Linguagens", prompt: "Na Língua Inglesa, qual alternativa completa corretamente: 'Yesterday she ___ to school'?", alternatives: ["went", "go", "goes", "going"] },
  { id: "etica", expected: ["filosofia"], area: "Ciências Humanas", prompt: "Na Filosofia, qual campo investiga os critérios utilizados para avaliar moralmente as ações humanas?", alternatives: ["Ética", "Geometria", "Botânica", "Cartografia"] },
  { id: "socializacao", expected: ["sociologia"], area: "Ciências Humanas", prompt: "Na Sociologia, o conceito de socialização refere-se a qual processo?", alternatives: ["Aprendizagem de normas e valores sociais", "Divisão celular", "Movimento de translação da Terra", "Transformação de energia elétrica"] },
  { id: "serie-explicita", expected: ["matematica"], area: "Matemática", grade: "5º ano", prompt: "Atividade de Matemática do 5º ano: qual fração é equivalente a 1/2?", alternatives: ["2/4", "1/3", "3/4", "2/3"] },
];
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
const model = process.argv[2] ?? process.env.OLLAMA_MODEL;
if (!model) throw new Error("Configure OLLAMA_MODEL ou informe o modelo como argumento.");
process.env.OLLAMA_MODEL = model;
const officialCodes = new Set<string>(
  (JSON.parse(await readFile("../../database/bncc-mec.json", "utf8")) as { code: string }[]).map(skill => skill.code),
);
const results = [];
const originalFetch = globalThis.fetch;
let modelOutput: unknown;
globalThis.fetch = async (input, init) => {
  const response = await originalFetch(input, init);
  const raw = await response.clone().json() as { message?: { content?: string }; done_reason?: string };
  modelOutput = { content: raw.message?.content, doneReason: raw.done_reason };
  return response;
};
const selected = process.argv[3]?.split(",");
for (const sample of samples.filter(sample => !selected || selected.includes(sample.id))) {
  modelOutput = undefined;
  const question: ParsedQuestion = { number: 1, text: sample.prompt, prompt: sample.prompt, responseType: "multiple_choice", alternatives: sample.alternatives.map((text, index) => ({ label: String.fromCharCode(65 + index), text })), pageStart: 1, pageEnd: 1, confidence: "high" };
  const original = JSON.stringify(question);
  const started = performance.now();
  try {
    const [suggestion] = await classifyPedagogy([question], AbortSignal.timeout(60000));
    if (!suggestion) throw new Error("Nenhuma sugestão recebida");
    const checks = {
      discipline: sample.expected.includes(normalize(suggestion.discipline)), area: suggestion.area === sample.area,
      topic: Boolean(suggestion.topic.trim()), descriptor: isUsefulDescriptor(suggestion.descriptor, question.alternatives),
      grade: sample.grade ? normalize(suggestion.grade) === normalize(sample.grade) : Boolean(suggestion.grade) === Boolean(suggestion.bnccSkills?.length),
      officialBncc: (suggestion.bnccSkills ?? []).every(code => officialCodes.has(code)), objectiveType: suggestion.questionType === "Múltipla escolha", originalPreserved: JSON.stringify(question) === original,
    };
    const row = { id: sample.id, prompt: sample.prompt, expectedDiscipline: sample.expected, expectedArea: sample.area, durationMs: Math.round(performance.now() - started), checks, passed: Object.values(checks).every(Boolean), suggestion, modelOutput };
    results.push(row); console.log(JSON.stringify(row));
  } catch (error) {
    const row = { id: sample.id, durationMs: Math.round(performance.now() - started), passed: false, error: error instanceof Error ? error.message : String(error), modelOutput };
    results.push(row); console.log(JSON.stringify(row));
  }
}
const report = { model, date: new Date().toISOString(), scope: "Questões sintéticas; disciplina/área e regras de preservação. Tema/descritor ainda exigem leitura semântica. Dificuldade não é homologada por este script.", summary: { cases: results.length, passed: results.filter(row => row.passed).length, failed: results.filter(row => !row.passed).length }, results };
const directory = resolve("../../docs/benchmarks"); await mkdir(directory, { recursive: true });
await writeFile(resolve(directory, "validacao-classificacao-2026-11-12.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report.summary));
if (report.summary.failed) process.exitCode = 1;
