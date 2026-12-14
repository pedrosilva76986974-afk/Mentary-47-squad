import { illustrationPlacement, letters, type Chart, type Collection, type Layout } from "./acervo-ilustrado.js";

const themes = [
  ["biblioteca comunitária", "Jornal", "Revista", "Livro"],
  ["padaria do bairro", "Pão", "Bolo", "Torta"],
  ["estação de metrô", "Manhã", "Tarde", "Noite"],
  ["feira de artesanato", "Argila", "Tecido", "Madeira"],
  ["cooperativa de costura", "Camisa", "Calça", "Saia"],
  ["papelaria da escola", "Lápis", "Caneta", "Régua"],
  ["mostra de fotografia", "Retrato", "Paisagem", "Esporte"],
  ["campanha de agasalhos", "Casaco", "Meias", "Touca"],
  ["gincana da escola", "Equipe A", "Equipe B", "Equipe C"],
  ["oficina de pintura", "Vermelho", "Verde", "Azul"],
  ["sorveteria da praça", "Baunilha", "Morango", "Cacau"],
  ["feira de agricultura", "Batata", "Cenoura", "Abóbora"],
  ["loja de esportes", "Bola", "Corda", "Raquete"],
  ["campanha de leitura", "Abril", "Maio", "Junho"],
  ["oficina de teatro", "Roteiro", "Ensaio", "Cena"],
  ["central de doações", "Cestas", "Roupas", "Livros"],
  ["mostra de brinquedos", "Carrinho", "Boneca", "Bambolê"],
  ["feira de jardinagem", "Rosa", "Violeta", "Cravo"],
  ["cozinha comunitária", "Arroz", "Feijão", "Sopa"],
  ["escola de dança", "Samba", "Forró", "Frevo"],
  ["loja de informática", "Mouse", "Teclado", "Monitor"],
  ["mostra audiovisual", "Curta", "Série", "Animação"],
  ["feira de alimentos", "Queijo", "Iogurte", "Manteiga"],
  ["oficina de cerâmica", "Prato", "Vaso", "Xícara"],
  ["copa de jogos de mesa", "Xadrez", "Damas", "Dominó"],
] as const;

type Values = [number, number, number];
type Operation = (ordered: Values, values: Values, labels: readonly string[]) => [string, number];

const operations: Operation[] = [
  ([a, b, c]) => ["Qual é o total registrado nas três categorias?", a + b + c],
  ([a, , c]) => ["Qual é a diferença entre o maior e o menor valor?", c - a],
  ([a, b, c]) => ["Qual é a média aritmética dos três valores?", (a + b + c) / 3],
  ([a, b]) => ["Qual é a soma dos dois menores valores?", a + b],
  ([, b, c]) => ["Qual é a soma dos dois maiores valores?", b + c],
  ([a, , c]) => ["Quanto falta ao menor valor para alcançar o dobro do maior?", 2 * c - a],
  ([, b]) => ["Ao ordenar os valores, qual fica no meio?", b],
  ([a, b, c]) => ["Se todas as quantidades dobrarem, qual será o novo total?", 2 * (a + b + c)],
  ([a, b, c]) => ["Com mais dez unidades em cada categoria, qual será o total?", a + b + c + 30],
  ([a, b, c]) => ["Se forem retiradas duas unidades de cada categoria, quantas sobram ao todo?", a + b + c - 6],
  ([, b, c]) => ["Quantas unidades devem ser somadas à segunda maior quantidade para alcançar a maior?", c - b],
  ([a, b]) => ["Em quantas unidades o valor intermediário supera o menor?", b - a],
  ([, , c], [first], [label]) => [`Quantas unidades faltam a ${label} para atingir o maior valor?`, c - first],
  ([a, , c]) => ["Se o menor valor aumentar em 5 e o maior cair em 3, qual será a diferença entre esses dois valores?", c - a - 8],
  ([, , c]) => ["Se a maior quantidade receber outras 15 unidades, qual será o novo valor dessa categoria?", c + 15],
  ([a, b, c]) => ["Se o total for dividido igualmente entre três grupos, quantas unidades vão para cada um?", (a + b + c) / 3],
];

const layouts: Layout[] = ["individual", "empilhado", "colunas"];
const charts: Chart[] = ["tabela", "barras", "colunas"];
const orderings = [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [1, 0, 2], [2, 1, 0]] as const;

export const volume2: Collection[] = themes.map(([theme, ...labels], index) => {
  const edition = String(index + 1).padStart(2, "0");
  const layout = layouts[index % layouts.length]!;
  return {
    theme,
    labels,
    layout,
    keyAtEnd: index % 5 !== 0,
    filename: `mentary-acervo-v2-${edition}-${layout}${index === 0 ? "-revisado" : ""}.pdf`,
    questions: Array.from({ length: 40 }, (_, i) => {
      const number = i + 1;
      const offset = 12 + (index * 23 + i * 17) % 61;
      const gap = 5 + (i + index) % 12;
      const ordered: Values = [offset, offset + gap, offset + 2 * gap + 3 * (1 + (i * 7 + index) % 6)];
      const order = orderings[(i * 5 + index) % orderings.length]!;
      const values: Values = [ordered[order[0]], ordered[order[1]], ordered[order[2]]];
      const chart = charts[(Math.floor(index / layouts.length) + i) % charts.length]!;
      const operation = (i * 7 + index) % operations.length;
      const calculate = operation === 12 && values[0] === ordered[2] ? operations[11]! : operations[operation]!;
      const [ask, answer] = calculate(ordered, values, labels);
      const near = answer + 3 + i % 4;
      const far = Math.max(near + 1, answer + 6 + index % 5);
      const distractors = [Math.max(1, answer - 2), near, far];
      const correctPosition = (i * 3 + Math.floor(index / 2)) % letters.length;
      const wrongOrder = orderings[(i + index * 3) % orderings.length]!;
      const wrongChoices = wrongOrder.map((position) => distractors[position]!);
      const choices = Array.from({ length: letters.length }, (_, j) => String(j === correctPosition ? answer : wrongChoices.shift()));
      return {
        number,
        prompt: `No registro ${number} da ${theme}, consulte ${chart === "tabela" ? "a tabela" : "o gráfico"}. ${ask}`,
        choices,
        answerKey: letters[correctPosition]!,
        chart,
        values,
        ...illustrationPlacement(layout, i),
      };
    }),
  };
});
