import type { Question } from "../types/review.js";
import { useEffect, useState } from "react";
import { readApiResponse } from "../utils/api-response.js";

type Pedagogy = NonNullable<Question["pedagogy"]>;
type Props = {
  pedagogy: Pedagogy;
  onChange: (change: Partial<Pedagogy>) => void;
};
type Skill = { code: string; description: string; component: string; stage: string; years: string };

function BnccLookup({ selected, onSelect }: { selected: string[]; onSelect: (code: string) => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ skills: Skill[]; error?: string }>();
  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetch(`/bncc?${new URLSearchParams({ q: term })}`, { signal: controller.signal })
        .then(readApiResponse<{ skills: Skill[] }>)
        .then(data => { if (!controller.signal.aborted) setResult(data); })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ skills: [], error: "Catálogo da BNCC indisponível." });
        });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term]);

  return (
    <div className="question-edit-field bncc-lookup">
      <label>
        <span>Pesquisar no catálogo da BNCC</span>
        <input type="search" value={query} maxLength={120} onChange={event => {
          const value = event.currentTarget.value;
          setQuery(value);
          if (value.trim() !== term) setResult(undefined);
        }} />
      </label>
      {term.length >= 2 && (
        result?.skills.length ? (
          <ul aria-label="Habilidades encontradas">
            {result.skills.map(skill => (
              <li key={skill.code}>
                <button type="button" disabled={selected.includes(skill.code) || selected.length >= 20}
                  onClick={() => onSelect(skill.code)}>
                  {skill.code} · {skill.component} · {skill.stage} {skill.years}
                </button>
                <p>{skill.description}</p>
              </li>
            ))}
          </ul>
        ) : <p role="status">{result?.error ?? (result ? "Nenhuma habilidade encontrada." : "Pesquisando…")}</p>
      )}
    </div>
  );
}

const primaryFields = [
  { key: "area", label: "Área do conhecimento" },
  { key: "questionType", label: "Tipo de questão" },
] as const;

const detailFields = [
  { key: "discipline", label: "Disciplina" },
  { key: "grade", label: "Ano/série" },
  { key: "topic", label: "Tema" },
] as const;

function parseBnccText(value: string): string[] {
  return value.split(",").map(item => item.trim()).filter(Boolean);
}

export function PedagogyFields({ pedagogy, onChange }: Props) {
  // Preserve a comma while typing the next code; normalize only on blur or save.
  const [bnccText, setBnccText] = useState(() => pedagogy.bnccSkills?.join(", ") ?? "");
  useEffect(() => {
    const stored = pedagogy.bnccSkills ?? [];
    if (JSON.stringify(stored) !== JSON.stringify(parseBnccText(bnccText))) {
      setBnccText(stored.join(", "));
    }
  }, [pedagogy.bnccSkills, bnccText]);
  function textField(field: { key: Exclude<keyof Pedagogy, "bnccSkills" | "difficulty">; label: string }) {
    return (
      <label className="question-edit-field" key={field.key}>
        <span>{field.label}</span>
        <input
          value={pedagogy[field.key] ?? ""}
          onChange={(event) => onChange({ [field.key]: event.currentTarget.value })}
        />
      </label>
    );
  }

  return (
    <>
      {primaryFields.map(textField)}
      <div className="pedagogy-fields">
        {detailFields.map(textField)}
        <label className="question-edit-field">
          <span>Habilidades BNCC (separadas por vírgula)</span>
          <input
            value={bnccText}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setBnccText(value);
              onChange({ bnccSkills: parseBnccText(value) });
            }}
            onBlur={() => setBnccText(pedagogy.bnccSkills?.join(", ") ?? "")}
          />
        </label>
        <BnccLookup selected={parseBnccText(bnccText)} onSelect={code => {
          const bnccSkills = [...parseBnccText(bnccText), code];
          setBnccText(bnccSkills.join(", "));
          onChange({ bnccSkills });
        }} />
        {textField({ key: "descriptor", label: "Descritor" })}
        <label className="question-edit-field">
          <span>Dificuldade</span>
          <select
            value={pedagogy.difficulty ?? "unknown"}
            onChange={(event) =>
              onChange({
                difficulty: event.currentTarget.value as Pedagogy["difficulty"],
              })
            }
          >
            <option value="unknown">Não definida</option>
            <option value="easy">Fácil</option>
            <option value="medium">Média</option>
            <option value="hard">Difícil</option>
          </select>
          <small>A dificuldade sugerida pela IA é uma estimativa. Confirme conforme a turma e as etapas de resolução.</small>
        </label>
      </div>
    </>
  );
}
