import { getDatabasePool } from "./database.service.js";

type Stage = "EF" | "EM";
export type BnccCandidate = { code: string; description: string; stage: Stage; years: string; component: string };

const components: Record<string, string[]> = {
  matematica: ["Matemática", "Matemática e suas Tecnologias"],
  ciencias: ["Ciências", "Ciências da Natureza e suas Tecnologias"],
  fisica: ["Ciências", "Ciências da Natureza e suas Tecnologias"],
  quimica: ["Ciências", "Ciências da Natureza e suas Tecnologias"],
  biologia: ["Ciências", "Ciências da Natureza e suas Tecnologias"],
  historia: ["História", "Ciências Humanas e Sociais Aplicadas"],
  geografia: ["Geografia", "Ciências Humanas e Sociais Aplicadas"],
  filosofia: ["Ciências Humanas e Sociais Aplicadas"],
  sociologia: ["Ciências Humanas e Sociais Aplicadas"],
  portugues: ["Língua Portuguesa", "Linguagens e suas Tecnologias"],
  "lingua portuguesa": ["Língua Portuguesa", "Linguagens e suas Tecnologias"],
  literatura: ["Língua Portuguesa", "Linguagens e suas Tecnologias"],
  ingles: ["Língua Inglesa", "Linguagens e suas Tecnologias"],
  "lingua inglesa": ["Língua Inglesa", "Linguagens e suas Tecnologias"],
  arte: ["Arte", "Linguagens e suas Tecnologias"],
  artes: ["Arte", "Linguagens e suas Tecnologias"],
  "educacao fisica": ["Educação Física", "Linguagens e suas Tecnologias"],
  "ensino religioso": ["Ensino Religioso"],
  "ciencias da natureza e suas tecnologias": ["Ciências da Natureza e suas Tecnologias"],
  "ciencias humanas e sociais aplicadas": ["Ciências Humanas e Sociais Aplicadas"],
  "linguagens e suas tecnologias": ["Linguagens e suas Tecnologias"],
  "matematica e suas tecnologias": ["Matemática e suas Tecnologias"],
};

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

function componentNames(discipline: string): string[] {
  const key = normalize(discipline);
  return Object.hasOwn(components, key) ? components[key]! : [];
}

function gradeValue(stage: Stage, years: string): string {
  const values = years.match(/[1-9]º/g) ?? [];
  const level = stage === "EF" ? "Ensino Fundamental" : "Ensino Médio";
  if (values.length < 2) return values.length ? `${values[0]} ano do ${level}` : level;
  return `${values[0]} ao ${values.at(-1)} ano do ${level}`;
}

export async function findBnccCandidates(prompt: string, grade: string, discipline: string): Promise<BnccCandidate[]> {
  const normalizedGrade = normalize(grade);
  if (/ensino superior|educacao infantil/.test(normalizedGrade)) return [];

  const years = [...normalizedGrade.matchAll(/\b([1-9])\s*[º°ªo]?\s*(?:ano|serie)\b/g)];
  const year = years.length === 1 && !normalizedGrade.includes(" ao ") ? years[0]![1]! : "";
  const stage = /ensino medio/.test(normalizedGrade) ? "EM"
    : /ensino fundamental/.test(normalizedGrade) || (year && Number(year) > 3) ? "EF" : "";
  const text = normalize(prompt);
  const knownDiscipline = normalize(discipline);
  if (/^(?:computacao|informatica|programacao|ciencia da computacao)$/.test(knownDiscipline)
    || (!knownDiscipline && /\barquitetura (?:de |do |dos )?(?:um )?computador(?:es)?\b|\bunidade logica e aritmetica\b/.test(text)))
    return [];

  const simpleAddition = /^(?:(?:quanto e|calcule|some|resolva)\s+)?\d{1,2}\s*\+\s*\d{1,2}\s*[?.=]?$/u.test(text);
  const hypotenuse = /\bhipotenusa\b/.test(text);
  const numericalHypotenuse = hypotenuse && /\b(?:valor|comprimento|medida|calcule)\b/.test(text) && !/\b(?:demonstre|prove|justifique)\b/.test(text);
  const electricity = /\blei de ohm\b|\bcircuitos? eletricos?\b/.test(text);
  const wordClass = text.match(/\bqual palavra (?:e|funciona como) (?:um |uma )?(verbo|substantivo|adjetivo|adverbio)\b/)?.[1];
  const relevantDiscipline = discipline || (simpleAddition || hypotenuse ? "Matemática"
    : electricity ? "Física" : wordClass && !/\b(?:ingles|espanhol)\b/.test(text) ? "Língua Portuguesa" : "");
  const terms = (wordClass ? "" : prompt).replace(/^atividade[^:]*\b[1-9][º°ª]\s*(?:ano|série)[^:]*:/i, "")
    .match(/\p{L}{3,}/gu)?.slice(0, 160).join(" ") ?? "";
  // Include the curricular terms when a prompt only gives the operation or figure.
  const concepts = [
    hypotenuse ? "aplicação teorema de Pitágoras triângulo retângulo" : "",
    simpleAddition ? "fatos básicos adição cálculo" : "",
    electricity ? "energia elétrica condução dispositivos elétricos" : "",
    wordClass ? `identificar diferenciar classe gramatical ${wordClass}` : "",
  ].join(" ");

  const query = {
    text: `
      WITH terms AS (
        SELECT unnest(tsvector_to_array(to_tsvector('portuguese', $1))) AS term
      ), matched AS (
        SELECT skill.code, terms.term, count(*) OVER (PARTITION BY terms.term) AS frequency
        FROM extrator.bncc_skills skill
        CROSS JOIN LATERAL unnest(tsvector_to_array(to_tsvector('portuguese', skill.description))) AS lexeme(term)
        JOIN terms USING (term)
        WHERE ($2 = '' OR skill.stage = $2)
          AND ($3 = '' OR strpos(skill.years, $3 || 'º') > 0)
          AND (cardinality($4::text[]) = 0 OR skill.component = ANY($4))
          AND (NOT $5::boolean OR (skill.stage = 'EF' AND skill.years IN ('1º', '2º')))
          AND (NOT $6::boolean OR skill.description !~* '^(demonstrar|provar) ')
      ), ranked AS (
        SELECT code, sum(1.0 / sqrt(frequency::double precision)) AS score
        FROM matched GROUP BY code
      )
      SELECT skill.code, skill.description, skill.stage, skill.years, skill.component
      FROM ranked JOIN extrator.bncc_skills skill USING (code)
      ORDER BY ranked.score DESC, skill.code
      LIMIT 6
    `,
    values: [`${terms} ${concepts}`, stage, year, componentNames(relevantDiscipline), simpleAddition && !year && !stage, numericalHypotenuse],
    query_timeout: 2000,
  };
  const { rows } = await getDatabasePool().query<BnccCandidate>(query);
  return rows;
}

export function resolveBnccSelection(candidates: BnccCandidate[], selection: unknown, discipline: string) {
  if (!Array.isArray(selection)) return;
  const allowed = componentNames(discipline);
  const selected = [...new Set(selection.slice(0, 2))]
    .filter(index => Number.isInteger(index) && index >= 1 && index <= candidates.length)
    .map(index => candidates[index - 1]!)
    .filter(skill => allowed.includes(skill.component));
  const primary = selected[0];
  if (!primary) return;
  const grade = gradeValue(primary.stage, primary.years);
  const bnccSkills = selected.filter(skill => gradeValue(skill.stage, skill.years) === grade).map(skill => skill.code);
  return { grade, bnccSkills };
}
