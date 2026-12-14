/**
 * Detecta enunciados que dependem de um elemento visual ("consulte o gráfico", "a tabela abaixo").
 * Serve para avisar quando a questão cita a figura mas nenhuma imagem está vinculada a ela.
 */
const NOUN = String.raw`gr[aá]fico|tabela|figura|imagem|mapa|ilustra[cç][aã]o|charge|tirinha|quadrinho|infogr[aá]fico|diagrama|esquema|planta|cartaz`;
const VERB = String.raw`consulte|observe|analise|veja|leia|examine|use|utilize|de acordo com|com base n[oa]s?|conforme|segundo|a partir d[oa]s?|considerando`;
// Sem \b depois do nome: em JavaScript, \b não reconhece letras acentuadas.
const DIRECT = new RegExp(String.raw`(?:^|[^\p{L}])(?:${VERB})\s+(?:[oa]s?\s+|n[oa]s?\s+|est[ea]s?\s+)?(${NOUN})(?![\p{L}])`, "iu");
const POSITIONED = new RegExp(String.raw`(?:^|[^\p{L}])(${NOUN})s?\s+(?:abaixo|acima|a seguir|seguinte|ao lado)(?![\p{L}])`, "iu");

/** Devolve o nome do elemento citado (ex.: "gráfico"), ou null se o enunciado não depende de figura. */
export function citedFigure(prompt: string): string | null {
  const match = DIRECT.exec(prompt) ?? POSITIONED.exec(prompt);
  return match ? match[1]!.toLocaleLowerCase("pt-BR") : null;
}

/** A questão cita uma figura e não tem nenhuma imagem para mostrar. */
export function missingFigure(prompt: string, figureCount: number): string | null {
  return figureCount > 0 ? null : citedFigure(prompt);
}
