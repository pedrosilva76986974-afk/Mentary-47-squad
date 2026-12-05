import { illustrationPlacement, letters, type Collection, type Illustration, type Layout } from "./acervo-ilustrado.js";
import { historia } from "./historia-marcos.js";

type Marco = { ano: number; titulo: string; relato: string; referencia: string };
type Item = Pick<Illustration, "prompt" | "card" | "chart"> & { correta: string; erradas: string[] };
const posicoes = ["I", "II", "III"] as const;
const ordens = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
] as const;

function lerMarco(linha: string): Marco {
  const [ano, titulo, relato, referencia] = linha.split("|");
  if (!ano || !titulo || !relato || !referencia || !Number.isInteger(Number(ano))) {
    throw new Error(`Marco histórico inválido: ${linha}`);
  }
  return {
    ano: Number(ano),
    titulo: titulo.replace(/\bD\. /g, "Dom "),
    relato,
    referencia: referencia.replace(/\bD\. /g, "Dom "),
  };
}

function formatarAno(ano: number) {
  return ano < 0 ? `${-ano} antes da Era Comum` : String(ano);
}

function criarItens(marcos: Marco[], tema: string, indice: number): Item[] {
  const marco = marcos[indice]!;
  const [outro, terceiro, quarto] = [1, 3, 5].map((passo) => marcos[(indice + passo) % marcos.length]!);
  const opcoes = [outro!, terceiro!, quarto!];
  const cronologia = [marco, terceiro!, outro!];
  const ordem = (indices: readonly number[]) => indices.map((i) => posicoes[i]).join(", ");
  const indices = [0, 1, 2].sort((a, b) => cronologia[a]!.ano - cronologia[b]!.ano);
  const ordemCorreta = ordem(indices);
  const contexto = `Tema: ${tema}`;
  const abertura = `No tema "${tema}",`;
  return [
    {
      prompt: `${abertura} qual acontecimento corresponde a este relato? ${marco.relato}.`,
      correta: marco.titulo,
      erradas: opcoes.map(({ titulo }) => titulo),
      chart: "ficha histórica",
      card: [contexto, `Ano do acontecimento: ${formatarAno(marco.ano)}`],
    },
    {
      prompt: `${abertura} qual referência a ficha destaca para o marco "${marco.titulo}"?`,
      correta: marco.referencia,
      erradas: opcoes.map(({ referencia }) => referencia),
      chart: "ficha histórica",
      card: [contexto, `Marco: ${marco.titulo}`, `Referência: ${marco.referencia}`],
    },
    {
      prompt: `${abertura} qual afirmação descreve corretamente o marco "${marco.titulo}"?`,
      correta: marco.relato,
      erradas: opcoes.map(({ relato }) => relato),
      chart: "ficha histórica",
      card: [contexto, `Ano do marco: ${formatarAno(marco.ano)}`, `Referência: ${marco.referencia}`],
    },
    {
      prompt: `${abertura} em que ano se situa o marco "${marco.titulo}"?`,
      correta: formatarAno(marco.ano),
      erradas: opcoes.map(({ ano }) => formatarAno(ano)),
      chart: "ficha histórica",
      card: [contexto, `Marco: ${marco.titulo}`, `Referência: ${marco.referencia}`],
    },
    {
      prompt: `${abertura} em que ordem, do mais antigo ao mais recente, ocorreram os marcos do quadro? ${cronologia.map(({ titulo }, i) => `${posicoes[i]}: ${titulo}`).join(" / ")}.`,
      correta: ordemCorreta,
      erradas: ordens.map(ordem).filter((opcao) => opcao !== ordemCorreta).slice(indice % 3, indice % 3 + 3),
      chart: "cronologia",
      card: cronologia.map(({ ano, titulo }, i) => `${posicoes[i]}. ${titulo} | ${formatarAno(ano)}`),
    },
  ];
}

export const historico: Collection[] = historia.split(/^# /m).filter(Boolean).map((bloco, indice) => {
  const [tema, ...linhas] = bloco.trim().split("\n");
  const marcos = linhas.map(lerMarco);
  if (!tema || marcos.length !== 8 || new Set(marcos.map(({ ano }) => ano)).size !== 8) {
    throw new Error(`Tema sem oito marcos em anos distintos: ${tema}`);
  }
  const layout: Layout = indice % 3 === 0 ? "individual" : "empilhado";
  const secoes = marcos.map((_, i) => criarItens(marcos, tema, i));
  const itens = Array.from({ length: 5 }, (_, tipo) => secoes.map((secao) => secao[tipo]!)).flat();
  return {
    theme: tema,
    labels: [],
    discipline: "História",
    layout,
    keyAtEnd: indice % 4 !== 0,
    filename: `mentary-historia-${String(indice + 1).padStart(2, "0")}-${layout}.pdf`,
    questions: itens.map(({ correta, erradas, ...item }, i) => {
      const posicao = (i * 3 + Math.floor(indice / 2)) % letters.length;
      const erradasOrdenadas = ordens[(i + indice) % ordens.length]!.map((j) => erradas[j]!);
      const choices = Array.from({ length: letters.length }, (_, j) => j === posicao ? correta : erradasOrdenadas.shift()!);
      return {
        ...item, number: i + 1, choices, answerKey: letters[posicao]!, values: [],
        ...illustrationPlacement(layout, i),
      };
    }),
  };
});
