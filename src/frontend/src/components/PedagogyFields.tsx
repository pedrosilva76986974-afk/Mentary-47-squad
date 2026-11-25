import type { Question } from "../types/review.js";
import type { Ref } from "react";
import { BnccSkillEditor, type BnccSkillEditorHandle } from "./BnccSkills.js";

type Pedagogy = NonNullable<Question["pedagogy"]>;
type Props = {
  pedagogy: Pedagogy;
  onChange: (change: Partial<Pedagogy>) => void;
  bnccEditorRef: Ref<BnccSkillEditorHandle>;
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
