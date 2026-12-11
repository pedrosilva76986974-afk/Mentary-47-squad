import type { Question } from "../types/review.js";
import type { Ref } from "react";
import { useSaebLevels } from "../utils/saeb.js";
import { BnccSkillEditor, type BnccSkillEditorHandle } from "./BnccSkills.js";

type Pedagogy = NonNullable<Question["pedagogy"]>;
type Props = {
  bnccEditorRef?: Ref<BnccSkillEditorHandle>;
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

export function PedagogyFields({ pedagogy, onChange, bnccEditorRef }: Props) {
  const saeb = useSaebLevels(pedagogy.discipline, pedagogy.grade);
  const chosen = saeb.find((level) => level.id === pedagogy.saebLevel);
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
        <BnccSkillEditor
          ref={bnccEditorRef}
          selected={pedagogy.bnccSkills ?? []}
          onChange={(bnccSkills) => onChange({ bnccSkills })}
        />
        {textField({ key: "descriptor", label: "Descritor" })}
        {saeb.length ? (
          <label className="question-edit-field">
            <span>Nível SAEB</span>
            <select
              value={chosen?.id ?? ""}
              onChange={(event) => onChange({ saebLevel: event.currentTarget.value })}
            >
              <option value="">Não definido</option>
              {saeb.map((level) => (
                <option key={level.id} value={level.id}>
                  Nível {level.level} — {level.skills[0]?.slice(0, 70)}
                </option>
              ))}
            </select>
            {chosen && (
              <details>
                <summary>Desempenho {chosen.range}: habilidades do nível</summary>
                <ul>{chosen.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>
              </details>
            )}
          </label>
        ) : (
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
        )}
      </div>
    </>
  );
}
