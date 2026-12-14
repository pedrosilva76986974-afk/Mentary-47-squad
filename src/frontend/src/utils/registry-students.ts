type Student = { id: string; answers: Record<string, { answer: string | null; durationMs?: number }> };

const answered = (student: Student) =>
  Object.values(student.answers).some((entry) => entry.answer !== null || entry.durationMs !== undefined);

/**
 * Leva os alunos da turma para a avaliação sem perder respostas: quem ainda não
 * respondeu nada dá lugar à turma; quem já respondeu é mantido.
 */
export function studentsFromClass(current: Student[], names: string[]): Student[] {
  const seen = new Map<string, number>();
  const ids = names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    // Homônimos precisam de identificadores diferentes.
    return count === 1 ? name : `${name} (${count})`;
  });
  const kept = current.filter(answered);
  const known = new Map(current.map((student) => [student.id, student]));
  return [
    ...kept,
    ...ids.filter((id) => !kept.some((student) => student.id === id)).map((id) => known.get(id) ?? { id, answers: {} }),
  ];
}
