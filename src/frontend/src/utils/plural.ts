/** "1 questão", "3 questões", "1.250 questões": concorda a palavra com o número. */
export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;
}
