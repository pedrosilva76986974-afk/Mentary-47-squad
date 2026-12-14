import { useEffect, useMemo, useState } from "react";

/**
 * Nomes do cadastro (escolas e turmas) para mostrar no lugar dos identificadores.
 * As aplicações importadas guardam o id do cadastro (um UUID) em schoolId/classId;
 * as criadas pelo editor guardam o próprio nome. Os dois casos ficam legíveis aqui.
 */
export type RegistrySchool = { id: string; name: string; classes: Array<{ id: string; name: string }> };
type Registry = { schools: Map<string, string>; classes: Map<string, string>; tree: RegistrySchool[] };
type SchoolsResponse = { schools: RegistrySchool[] };

const FRESH_MS = 15_000;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

let cache: { at: number; data: Promise<Registry> } | undefined;

function load(): Promise<Registry> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  const data = fetch("/schools")
    .then((response) => (response.ok ? (response.json() as Promise<SchoolsResponse>) : { schools: [] }))
    .catch(() => ({ schools: [] }))
    .then(({ schools }) => {
      const registry: Registry = { schools: new Map(), classes: new Map(), tree: schools };
      for (const school of schools) {
        registry.schools.set(school.id, school.name);
        for (const item of school.classes) registry.classes.set(item.id, item.name);
      }
      return registry;
    });
  cache = { at: Date.now(), data };
  return data;
}

/** Força a próxima leitura a buscar o cadastro de novo (depois de renomear ou excluir). */
export function refreshRegistry(): void {
  cache = undefined;
}

export type RegistryNames = {
  school: (value: string) => string;
  class: (value: string) => string;
  /** "5º ano A · Escola Municipal Bosque das Andorinhas" */
  classLabel: (schoolId: string, classId: string) => string;
  /** Troca qualquer código (UUID) dentro de um texto pelo nome da turma ou da escola. */
  text: (value: string) => string;
  /** Escolas cadastradas, com turmas (vazio até carregar). */
  tree: RegistrySchool[];
};

export function resolveName(map: Map<string, string> | undefined, value: string, fallback: string): string {
  if (!UUID.test(value)) return value;
  if (!map) return "…";
  return map.get(value) ?? fallback;
}

export function useRegistryNames(): RegistryNames {
  const [registry, setRegistry] = useState<Registry>();
  useEffect(() => {
    let active = true;
    void load().then((value) => active && setRegistry(value));
    return () => {
      active = false;
    };
  }, []);
  return useMemo(() => {
    const school = (value: string) => resolveName(registry?.schools, value, "Escola não cadastrada");
    const className = (value: string) => resolveName(registry?.classes, value, "Turma não cadastrada");
    return {
      school,
      class: className,
      classLabel: (schoolId, classId) => `${className(classId)} · ${school(schoolId)}`,
      text: (value) => value.replace(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi, (id) => registry?.classes.get(id) ?? registry?.schools.get(id) ?? id),
      tree: registry?.tree ?? [],
    };
  }, [registry]);
}
