import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts } from "pdf-lib";

export const illustratedFileName = "mentary-graficos-e-tabelas-01.pdf";
export const illustratedQuestions = [
  {
    labels: ["Seg", "Ter", "Qua"],
    values: [8, 12, 10],
    prompt: "Quantos livros foram emprestados nos três dias juntos?",
    choices: ["20", "30", "32"],
    key: "B",
    descriptor: "Somar valores de um gráfico de colunas",
  },
  {
    labels: ["Turma A", "Turma B", "Turma C"],
    values: [14, 9, 11],
    prompt: "Qual é a diferença entre a maior e a menor quantidade de mudas?",
    choices: ["3", "4", "5"],
    key: "C",
    descriptor: "Comparar valores de um gráfico de colunas",
  },
  {
    labels: ["Maçã", "Banana", "Pera"],
    values: [12, 6, 8],
    prompt: "Qual fruta recebeu metade dos votos da maçã?",
    choices: ["Banana", "Pera", "Maçã"],
    key: "A",
    descriptor: "Identificar a metade de um valor",
  },
  {
    labels: ["Azul", "Verde", "Vermelho"],
    values: [4, 8, 12],
    prompt: "Se os cartões forem divididos igualmente em três caixas, quantos ficam em cada caixa?",
    choices: ["6", "7", "8"],
    key: "C",
    descriptor: "Dividir igualmente uma quantidade obtida de um gráfico",
  },
  {
    labels: ["Abril", "Maio", "Junho"],
    values: [10, 15, 20],
    prompt: "Qual é a média mensal da quantidade de visitantes?",
    choices: ["10", "15", "20"],
    key: "B",
    descriptor: "Calcular a média de valores apresentados em tabela",
    table: true,
  },
  {
    labels: ["Norte", "Sul", "Leste"],
    values: [18, 10, 12],
    prompt: "Quantas unidades foram coletadas nas regiões Sul e Leste juntas?",
    choices: ["22", "28", "30"],
    key: "A",
    descriptor: "Somar valores de uma tabela",
    table: true,
  },
];

export async function makeIllustratedPdf() {
  const pdf = await PDFDocument.create();
  const date = new Date("2026-11-20T12:00:00Z");
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const [index, question] of illustratedQuestions.entries()) {
    const page = pdf.addPage([595, 842]);
    page.drawText("Mentary | Leitura de gráficos e tabelas", {
      x: 48,
      y: 785,
      font: bold,
      size: 20,
    });
    const prefix = `Questão ${index + 1}: `;
    const words = (prefix + question.prompt).split(" ");
    let line = "",
      y = 730;
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, 15) > 490) {
        page.drawText(line, { x: 48, y, font, size: 15 });
        y -= 23;
        line = word;
      } else line = next;
    }
    page.drawText(line, { x: 48, y, font, size: 15 });
    const graphic = createCanvas(1000, 540);
    const ctx = graphic.getContext("2d");
    ctx.fillStyle = "#f6f2fc";
    ctx.fillRect(0, 0, 1000, 540);
    ctx.font = "bold 34px Arial";
    ctx.fillStyle = "#261b52";
    ctx.fillText(
      question.table ? "Categoria                 Quantidade" : "Quantidade por categoria",
      54,
      65,
    );
    for (const [i, label] of question.labels.entries()) {
      const value = question.values[i]!;
      if (question.table) {
        const y = 107 + i * 120;
        ctx.fillStyle = i % 2 === 0 ? "#e7ddf8" : "#ffffff";
        ctx.fillRect(42, y, 916, 105);
        ctx.fillStyle = "#261b52";
        ctx.fillText(label, 62, y + 65);
        ctx.fillText(String(value), 650, y + 65);
      } else {
        const x = 108 + i * 300,
          height = (value / Math.max(...question.values)) * 290;
        ctx.fillStyle = ["#6543a9", "#1376a2", "#a8426c"][i]!;
        ctx.fillRect(x, 425 - height, 175, height);
        ctx.fillStyle = "#261b52";
        ctx.fillText(String(value), x + 60, 406 - height);
        ctx.fillText(label, x, 493);
      }
    }
    const image = await pdf.embedPng(graphic.toBuffer("image/png"));
    page.drawImage(image, { x: 48, y: 382, width: 499, height: 269.46 });
    for (const [i, choice] of question.choices.entries())
      page.drawText(`${"ABC"[i]}) ${choice}`, { x: 48, y: 337 - i * 32, font, size: 15 });
    page.drawText(`Gabarito: ${index + 1}-${question.key}`, { x: 48, y: 125, font, size: 12 });
  }
  return Buffer.from(await pdf.save());
}
