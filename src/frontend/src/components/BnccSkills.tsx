import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref, type RefObject } from "react";
import { readApiResponse } from "../utils/api-response.js";
import { BrandIcon } from "./BrandIcon.js";

type Skill = { code: string; description: string; component: string; stage: "EF" | "EM"; years: string };

const MAX_SKILLS = 20;
const MAX_CODE_LENGTH = 100;
const DESCRIPTION_PREVIEW_LENGTH = 96;
const codeSeparators = /[,\r\n]+/;

function uniqueCodes(codes: string[]) {
  return [...new Set(codes.map((code) => code.trim().toUpperCase()).filter(Boolean))];
}

export function BnccCodeList({ selected }: { selected: string[] }) {
  const codes = uniqueCodes(selected);
  if (!codes.length) return null;

  return (
    <ul className="bncc-code-list" aria-label="Habilidades BNCC">
      {codes.map((code) => <li key={code}>{code}</li>)}
    </ul>
  );
}

function SkillBadge({ code, skill }: { code: string; skill?: Skill }) {
  const years = skill?.years.split(/[;,]/).map((year) => year.trim()).filter(Boolean).join(", ");
  return (
    <span className="bncc-skill-badge">
      <strong>{code}</strong>
      {skill && (
        <span className="bncc-skill-meta">
          <span>{skill.component}</span>
          <span>{skill.stage}{years && ` ${years}`}</span>
        </span>
      )}
    </span>
  );
}

function SkillDescription({ description }: { description: string }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const text = description.trim();
  if (text.length <= DESCRIPTION_PREVIEW_LENGTH) return <p>{text}</p>;

  const end = text.lastIndexOf(" ", DESCRIPTION_PREVIEW_LENGTH);
  const preview = text.slice(0, end > 0 ? end : DESCRIPTION_PREVIEW_LENGTH);
  return (
    <div className="bncc-skill-description">
      <p id={id}>{expanded ? text : `${preview}…`}</p>
      <button
        type="button"
        className="bncc-description-toggle"
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {expanded ? "Mostrar menos" : "Ver descrição completa"}
      </button>
    </div>
  );
}

export function BnccSkillList({ selected, onRemove }: { selected: string[]; onRemove?: (code: string) => void }) {
  const codes = uniqueCodes(selected);
  const lookupCodes = codes.filter((code) => code.length <= MAX_CODE_LENGTH).slice(0, MAX_SKILLS);
  const lookup = lookupCodes.join(",");
  const [result, setResult] = useState<{ lookup: string; skills: Skill[]; failed?: boolean }>();

  useEffect(() => {
    if (!lookup) return;
    const controller = new AbortController();
    void fetch(`/bncc?${new URLSearchParams({ codes: lookup })}`, { signal: controller.signal })
      .then(readApiResponse<{ skills: Skill[] }>)
      .then(({ skills }) => {
        if (!controller.signal.aborted) setResult({ lookup, skills });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult((previous) => ({ lookup, skills: previous?.skills ?? [], failed: true }));
        }
      });
    return () => controller.abort();
  }, [lookup]);

  if (!codes.length) return null;

  return (
    <>
      <ul className="bncc-selected" aria-label="Habilidades selecionadas">
        {codes.map((code) => {
          const skill = result?.skills.find((item) => item.code === code);
          const notFound = result?.lookup === lookup && !result.failed && lookupCodes.includes(code);
          return (
            <li className="bncc-skill" key={code}>
              <SkillBadge code={code} skill={skill} />
              {onRemove && (
                <button
                  className="bncc-remove"
                  type="button"
                  aria-label={`Remover ${code}`}
                  onClick={(event) => {
                    const row = event.currentTarget.closest("li");
                    (row?.nextElementSibling ?? row?.previousElementSibling)
                      ?.querySelector<HTMLButtonElement>(".bncc-remove")?.focus();
                    onRemove(code);
                  }}
                >
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {skill ? <SkillDescription description={skill.description} /> : notFound && <p>Código ausente no catálogo da BNCC.</p>}
            </li>
          );
        })}
      </ul>
      <div className="bncc-catalog-status" role="status">
        {result?.lookup === lookup && result.failed && "As descrições da BNCC estão indisponíveis."}
      </div>
    </>
  );
}

function BnccLookup({ selected, atLimit, onSelect, searchInput }: {
  selected: string[];
  atLimit: boolean;
  onSelect: (code: string) => void;
  searchInput: RefObject<HTMLInputElement | null>;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ term: string; skills: Skill[]; failed?: boolean }>();
  const term = query.trim();
  const current = result?.term === term ? result : undefined;

  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetch(`/bncc?${new URLSearchParams({ q: term })}`, { signal: controller.signal })
        .then(readApiResponse<{ skills: Skill[] }>)
        .then(({ skills }) => {
          if (!controller.signal.aborted) setResult({ term, skills });
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ term, skills: [], failed: true });
        });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, attempt]);

  return (
    <div className="bncc-lookup">
      <label className="bncc-field-label">
        <span>Pesquisar no catálogo da BNCC</span>
        <span className="search-field">
          <BrandIcon name="search" />
          <input
            ref={searchInput}
            type="search"
            placeholder="Ex.: EF01CI01 ou materiais"
            value={query}
            maxLength={120}
            aria-describedby={`${id}-help`}
            onChange={({ currentTarget }) => setQuery(currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
            }}
          />
        </span>
      </label>
      <p className="bncc-help" id={`${id}-help`}>Busque pelo código, componente curricular ou palavra-chave.</p>
      <div className="bncc-catalog-status" role="status">
        {term.length >= 2 && (
          !current ? "Pesquisando no catálogo…"
            : current.failed ? "Catálogo da BNCC indisponível. Você pode adicionar pelo código."
              : current.skills.length === 0 ? "Nenhuma habilidade encontrada. Tente outro termo."
                : current.skills.length === 1 ? "1 habilidade encontrada." : `${current.skills.length} habilidades encontradas.`
        )}
      </div>
      {term.length >= 2 && current?.failed && (
        <button type="button" onClick={() => { setResult(undefined); setAttempt((value) => value + 1); searchInput.current?.focus(); }}>
          Tentar novamente
        </button>
      )}
      {term.length >= 2 && !!current?.skills.length && (
        <ul className="bncc-results" aria-label="Habilidades encontradas">
          {current.skills.map((skill) => {
            const added = selected.includes(skill.code);
            const unavailable = added || atLimit;
            return (
              <li className="bncc-skill bncc-result" key={skill.code}>
                <SkillBadge code={skill.code} skill={skill} />
                <SkillDescription description={skill.description} />
                <button
                  type="button"
                  aria-label={`${added ? "Adicionada" : "Adicionar"} ${skill.code}`}
                  aria-disabled={unavailable || undefined}
                  onClick={() => { if (!unavailable) onSelect(skill.code); }}
                >
                  {added ? "Adicionada" : "Adicionar"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export type BnccSkillEditorHandle = { commitPendingCodes: () => string[] | null | undefined };

export function BnccSkillEditor({ selected, onChange, ref }: {
  selected: string[];
  onChange: (codes: string[]) => void;
  ref?: Ref<BnccSkillEditorHandle>;
}) {
  const id = useId();
  const codes = uniqueCodes(selected);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const atLimit = selected.length >= MAX_SKILLS;

  function addCodes(value: string) {
    const incoming = uniqueCodes(value.split(codeSeparators));
    const additions = incoming.filter((code) => !codes.includes(code));
    setError("");
    if (!incoming.length) return undefined;
    if (additions.some((code) => code.length > MAX_CODE_LENGTH)) {
      setError(`Use até ${MAX_CODE_LENGTH} caracteres por código.`);
      return null;
    }
    if (additions.length && selected.length + additions.length > MAX_SKILLS) {
      setError(`O limite é de ${MAX_SKILLS} habilidades por questão. Remova uma ou adicione menos códigos.`);
      return null;
    }
    if (!additions.length) {
      setNotice(incoming.length === 1 ? `${incoming[0]} já está na lista.` : "Esses códigos já estão na lista.");
      return undefined;
    }
    const next = [...selected, ...additions];
    onChange(next);
    setNotice(additions.length === 1 ? `${additions[0]} adicionada.` : `${additions.length} habilidades adicionadas.`);
    return next;
  }

  function commitDraft(value: string) {
    const next = addCodes(value);
    if (next !== null) setDraft("");
    return next;
  }

  useImperativeHandle(ref, () => ({
    commitPendingCodes() {
      if (!draft.trim()) return undefined;
      const next = commitDraft(draft);
      if (next === null) {
        const disclosure = codeInput.current?.closest("details");
        if (disclosure) disclosure.open = true;
        codeInput.current?.focus();
      }
      return next;
    },
  }));

  return (
    <fieldset className="bncc-editor">
      <legend>Habilidades BNCC</legend>
      <BnccSkillList selected={selected} onRemove={(code) => {
        if (codes.length === 1) searchInput.current?.focus();
        onChange(selected.filter((value) => value.trim().toUpperCase() !== code));
        setError("");
        setNotice(`${code} removida.`);
      }} />
      {atLimit && <p className="bncc-help">Limite de {MAX_SKILLS} habilidades por questão atingido.</p>}
      <p className="bncc-notice" role="status">{notice}</p>
      <BnccLookup selected={codes} atLimit={atLimit} onSelect={addCodes} searchInput={searchInput} />
      <details className="bncc-manual">
        <summary>Adicionar por código</summary>
        <label className="bncc-field-label" htmlFor={`${id}-code`}>Códigos BNCC</label>
        <div className="bncc-code-entry">
          <input
            ref={codeInput}
            id={`${id}-code`}
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="Ex.: EF01CI01, EF01CI02"
            aria-describedby={error ? `${id}-code-help ${id}-code-error` : `${id}-code-help`}
            aria-invalid={error ? true : undefined}
            value={draft}
            onChange={({ currentTarget }) => {
              const value = currentTarget.value;
              setDraft(value);
              setError("");
              const parts = value.split(codeSeparators);
              const trailing = parts.pop() ?? "";
              if (parts.some((part) => part.trim()) && addCodes(parts.join(",")) !== null) setDraft(trailing.trimStart());
            }}
            onPaste={(event) => {
              const input = event.currentTarget;
              const text = event.clipboardData.getData("text");
              if (!codeSeparators.test(text)) return;
              event.preventDefault();
              const value = `${draft.slice(0, input.selectionStart ?? 0)}${text}${draft.slice(input.selectionEnd ?? draft.length)}`;
              setDraft(value.replace(/[\r\n]+/g, ", "));
              commitDraft(value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                commitDraft(event.currentTarget.value);
              }
            }}
            onBlur={(event) => {
              const target = event.relatedTarget;
              // Let action buttons commit the code without moving before the click.
              if (draft.trim() && target instanceof Element && !target.closest("[data-commit-bncc]")) {
                commitDraft(draft);
              }
            }}
          />
          <button
            data-commit-bncc=""
            type="button"
            disabled={!draft.trim()}
            onClick={() => { commitDraft(draft); codeInput.current?.focus(); }}
          >
            Adicionar códigos
          </button>
        </div>
        <p className="bncc-help" id={`${id}-code-help`}>Separe vários códigos por vírgula ou pressione Enter para adicionar.</p>
        {error && <p className="feedback error" id={`${id}-code-error`} role="alert">{error}</p>}
      </details>
    </fieldset>
  );
}
