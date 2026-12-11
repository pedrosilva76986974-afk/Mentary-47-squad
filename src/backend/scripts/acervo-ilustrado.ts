import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const pageWidth = 595;
const pageHeight = 842;
export const letters = "ABCD";

const layouts = ["individual", "empilhado", "colunas"] as const;
export type Layout = (typeof layouts)[number];
export type Chart = "colunas" | "tabela" | "barras";

export function illustrationPlacement(layout: Layout, index: number) {
  const page = Math.floor(index / (layout === "individual" ? 1 : 2)) + 1;
  const x = layout === "colunas" && index % 2 ? 327 : 36;
  const width = layout === "colunas" ? 232 : 522;
  const height = { individual: 280, empilhado: 150, colunas: 135 }[layout];
  const y = layout === "empilhado" && index % 2 ? 390 : 753;
  const imageY = y - 75 - height;
  const region = { x: x / pageWidth, y: (pageHeight - y + 75) / pageHeight, width: width / pageWidth, height: height / pageHeight };
  return { page, x, y, width, height, imageY, region };
}

export type Illustration = ReturnType<typeof illustrationPlacement> & {
  number: number;
  prompt: string;
  choices: string[];
  answerKey: string;
  chart: Chart | "ficha histórica" | "cronologia";
  values: number[];
  card?: string[];
};

export type Collection = {
  theme: string;
  labels: readonly string[];
  layout: Layout;
  keyAtEnd: boolean;
  questions: Illustration[];
  filename: string;
  discipline?: string;
};
const themes = [
  ["feira de livros", "Romance", "Poesia", "Conto"],
  ["horta escolar", "Alface", "Couve", "Rúcula"],
  ["torneio esportivo", "Equipe A", "Equipe B", "Equipe C"],
  ["campanha de reciclagem", "Papel", "Metal", "Vidro"],
  ["festival de filmes", "Aventura", "Comédia", "Animação"],
  ["oficina de música", "Violão", "Teclado", "Flauta"],
  ["mostra de ciências", "Robótica", "Plantas", "Energia"],
  ["pesquisa de frutas", "Maçã", "Banana", "Pera"],
  ["programação cultural", "Teatro", "Dança", "Circo"],
] as const;

const operations = [
  ["Qual é o total das três categorias?", ([a, b, c]: number[]) => a! + b! + c!],
  ["Qual é a diferença entre o maior e o menor valor?", ([a, , c]: number[]) => c! - a!],
  ["Qual é a média dos três valores?", ([, b]: number[]) => b!],
  ["Quanto somam as duas menores quantidades?", ([a, b]: number[]) => a! + b!],
  ["Qual é a maior quantidade registrada?", ([, , c]: number[]) => c!],
] as const;

export const collections: Collection[] = themes.map(([theme, ...labels], index) => {
  const edition = index + 1;
  const layout = layouts[Math.floor(index / 3)]!;
  const keyAtEnd = edition % 3 !== 1;
  const questions = Array.from({ length: 20 }, (_, i) => {
    const number = i + 1;
    const ordered = [13 + edition + i, 17 + edition + i, 21 + edition + i];
    const values = labels.map((_, j) => ordered[(j + i) % 3]!);
    const chart = (["colunas", "tabela", "barras"] as const)[(i + index) % 3]!;
    const [ask, calculate] = operations[i % operations.length]!;
    const prompt = `No levantamento ${number} da ${theme}, consulte ${chart === "tabela" ? "a tabela" : "o gráfico"}. ${ask}`;
    const answer = calculate(ordered);
    const correctPosition = (i + index) % letters.length;
    const distractors = [answer - 2, answer + 3, answer + 5];
    const choices = Array.from({ length: letters.length }, (_, j) => String(j === correctPosition ? answer : distractors.shift()));
    return { number, prompt, choices, answerKey: letters[correctPosition]!, chart, values, ...illustrationPlacement(layout, i) };
  });
  return {
    theme, labels, layout, keyAtEnd, questions,
    filename: `mentary-acervo-${String(edition).padStart(2, "0")}-${layout}.pdf`,
  };
});

function wrap(text: string, width: number, font: PDFFont, size: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  return [...lines, line];
}

export function illustrationPng(labels: Collection["labels"], question: Illustration) {
  const canvas = createCanvas(780, question.height === 150 ? 230 : 410);
  const ctx = canvas.getContext("2d");
  const h = canvas.height;
  ctx.fillStyle = "#eef3fb";
  ctx.fillRect(0, 0, canvas.width, h);
  ctx.font = 'bold 28px Arial';
  ctx.fillStyle = "#172844";
  if (question.card) {
    ctx.fillText(question.chart === "cronologia" ? "Quadro cronológico" : "Ficha de contexto", 32, 43);
    const rows = question.card;
    const rowHeight = (h - 80) / rows.length;
    for (const [i, line] of rows.entries()) {
      const top = 62 + rowHeight * i;
      ctx.fillStyle = i % 2 ? "#ffffff" : "#dce7f6";
      ctx.fillRect(30, top, 720, rowHeight - 6);
      ctx.fillStyle = "#172844";
      ctx.font = "26px Arial";
      ctx.fillText(line, 50, top + rowHeight / 2 + 8, 680);
    }
    return canvas.toBuffer("image/png");
  }
  ctx.fillText(question.chart === "tabela" ? "Categoria                         Quantidade" : "Quantidade por categoria", 28, 38);
  const colors = ["#175388", "#64439b", "#006c60"];
  for (const [i, label] of labels.entries()) {
    const value = question.values[i]!;
    const rowHeight = (h - 64) / 3;
    const rowTop = 52 + i * rowHeight;
    if (question.chart === "colunas") {
      const x = 65 + i * 251;
      const barHeight = (h - 130) * value / Math.max(...question.values);
      ctx.fillStyle = colors[i]!;
      ctx.fillRect(x, h - 50 - barHeight, 137, barHeight);
      ctx.fillStyle = "#172844";
      ctx.fillText(String(value), x + 48, h - 58 - barHeight);
      ctx.fillText(label, x, h - 15);
      continue;
    }
    ctx.fillStyle = i % 2 ? "#ffffff" : "#dce7f6";
    ctx.fillRect(24, rowTop, 732, rowHeight - 4);
    const barWidth = 360 * value / Math.max(...question.values);
    if (question.chart === "barras") {
      ctx.fillStyle = colors[i]!;
      ctx.fillRect(213, rowTop + 8, barWidth, rowHeight - 20);
    }
    ctx.fillStyle = "#172844";
    ctx.fillText(label, 40, rowTop + rowHeight / 2 + 8);
    ctx.fillText(String(value), 625, rowTop + rowHeight / 2 + 8);
  }
  return canvas.toBuffer("image/png");
}

export async function makeCollectionPdf(collection: Collection) {
  const pdf = await PDFDocument.create();
  const date = new Date("2026-11-20T12:00:00Z");
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  pdf.setTitle(`Mentary - ${collection.theme}`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const heading = `Mentary | Atividade ilustrada: ${collection.theme}`;
  let page: PDFPage | undefined;
  for (const question of collection.questions) {
    if (pdf.getPageCount() < question.page) {
      page = pdf.addPage([pageWidth, pageHeight]);
      page.drawText(heading, { x: 36, y: 805, font: bold, size: 15, color: rgb(0.1, 0.2, 0.35) });
    }
    const { x, y, width, height, imageY } = question;
    const prompt = `Questão ${question.number}: ${question.prompt}`;
    wrap(prompt, width - 6, font, 12).forEach((line, index) =>
      page!.drawText(line, { x, y: y - 16 * index, font, size: 12 }),
    );
    const image = await pdf.embedPng(illustrationPng(collection.labels, question));
    page!.drawImage(image, { x, y: imageY, width, height });
    question.choices.forEach((choice, index) => {
      const marker = collection.layout === "empilhado" ? "." : ")";
      const option = `${letters[index]}${marker} ${choice}`;
      const size = collection.discipline ? Math.min(12, 12 * (width - 6) / font.widthOfTextAtSize(option, 12)) : 12;
      page!.drawText(option, { x, y: imageY - 21 - 17 * index, font, size });
    });
    if (!collection.keyAtEnd) {
      page!.drawText(`Gabarito: ${question.number}-${question.answerKey}`, { x, y: imageY - 93, font, size: 11 });
    }
  }
  if (collection.keyAtEnd) {
    const answers = pdf.addPage([pageWidth, pageHeight]);
    answers.drawText("Gabarito", { x: 36, y: 795, font: bold, size: 18 });
    for (let i = 0; i < collection.questions.length; i += 5) {
      answers.drawText(collection.questions.slice(i, i + 5).map(({ number, answerKey }) => `${number}-${answerKey}`).join("   "), {
        x: 36, y: 754 - i * 5, font, size: 13,
      });
    }
  }
  return Buffer.from(await pdf.save());
}
