import type { Question } from "../types/review.js";
import { useId, useState, type KeyboardEvent } from "react";

type Pedagogy = NonNullable<Question["pedagogy"]>;
type Props = {
  pedagogy: Pedagogy;
  onChange: (change: Partial<Pedagogy>) => void;
};

const primaryFields = [
  { key: "area", label: "Área do conhecimento" },
  { key: "questionType", label: "Tipo de questão" },
] as const;

const detailFields = [
  { key: "discipline", label: "Disciplina" },
  { key: "grade", label: "Ano/série" },
  { key: "topic", label: "Tema" },
] as const;

export function PedagogyFields({ pedagogy, onChange }: Props) {
  const bnccHelpId = useId();
  const [bnccText, setBnccText] = useState("");
  const skills = [...new Set((pedagogy.bnccSkills ?? []).map(code => code.trim()).filter(Boolean))];
  function addSkills(value: string) {
    const incoming = value.split(",").map(code => code.trim()).filter(Boolean);
    if (!incoming.length) return;
    onChange({ bnccSkills: [...new Set([...skills, ...incoming])] });
    setBnccText("");
  }
  function handleBnccKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    addSkills(bnccText);
  }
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
        <fieldset className="bncc-field">
          <legend>Habilidades BNCC</legend>
          {skills.length > 0 && (
            <ul className="bncc-field__list" aria-label="Habilidades BNCC selecionadas">
              {skills.map(code => (
                <li className="bncc-field__item" key={code}>
                  <span>{code}</span>
                  <button
                    type="button"
                    aria-label={`Remover habilidade ${code}`}
                    onClick={() => onChange({ bnccSkills: skills.filter(skill => skill !== code) })}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="question-edit-field">
            <span>Adicionar código BNCC</span>
            <input
              value={bnccText}
              placeholder="Ex.: EF05MA07"
              aria-describedby={bnccHelpId}
              onChange={event => {
                const value = event.currentTarget.value;
                const parts = value.split(",");
                if (parts.length > 1) {
                  addSkills(parts.slice(0, -1).join(","));
                  setBnccText(parts[parts.length - 1]?.trimStart() ?? "");
                } else {
                  setBnccText(value);
                }
              }}
              onKeyDown={handleBnccKeyDown}
              onBlur={() => {
                if (bnccText.trim()) addSkills(bnccText);
              }}
            />
          </label>
          <p className="bncc-field__help" id={bnccHelpId}>Pressione Enter ou use vírgulas para adicionar mais de um código.</p>
          <p className="bncc-field__status" role="status">{skills.length} {skills.length === 1 ? "habilidade adicionada" : "habilidades adicionadas"}</p>
        </fieldset>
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
        </label>
      </div>
    </>
  );
}
