import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Alert, EmptyState, PageHeader, Panel, Skeleton } from "../components/ui.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";
import { readApiResponse } from "../utils/api-response.js";
import { Classes } from "./Classes.js";
import { plural } from "../utils/plural.js";

type Item = { id: string; name: string };
type SchoolClass = Item & { students: Item[] };
type School = Item & { classes: SchoolClass[] };
type Level = "schools" | "classes" | "students";

async function send(url: string, method: string, name?: string) {
  const response = await fetch(url, {
    method,
    ...(name === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }),
  });
  if (response.status !== 204) await readApiResponse(response);
}

function Column({ title, level, noun, items, parentId, selected, onSelect, count, run, warning, hint }: {
  title: string;
  level: Level;
  noun: string;
  items: Item[];
  parentId?: string | undefined;
  selected?: string | undefined;
  onSelect?: (id: string) => void;
  count?: (id: string) => string;
  run: (action: () => Promise<void>, done?: string) => Promise<boolean>;
  warning: string;
  hint?: string | undefined;
}) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<{ kind: "delete" | "rename"; item: Item } | null>(null);
  const [newName, setNewName] = useState("");
  const blocked = level !== "schools" && !parentId;

  async function add(event: FormEvent) {
    event.preventDefault();
    const name = draft.trim();
    if (!name || blocked || saving) return;
    setSaving(true);
    const url = level === "schools" ? "/schools" : `/schools/${level}/${parentId}`;
    if (await run(() => send(url, "POST", name), `${name} adicionado ao cadastro.`)) setDraft("");
    setSaving(false);
  }

  return (
    <Panel title={`${title} (${items.length})`} className="registry__column">
      <form className="registry__form" onSubmit={(event) => void add(event)}>
        <input
          aria-label={`Nome: ${noun}`}
          placeholder={`Nome ${level === "students" ? "do" : "da"} ${noun}`}
          maxLength={200}
          value={draft}
          disabled={blocked}
          onChange={({ currentTarget }) => setDraft(currentTarget.value)}
        />
        <button type="submit" className="button button--primary button--sm" disabled={blocked || saving || !draft.trim()}>
          Adicionar
        </button>
      </form>
      {!items.length ? (
        <p className="muted">{hint ?? "Nada cadastrado ainda."}</p>
      ) : (
        <ul className="registry__list">
          {items.map((item) => (
            <li key={item.id} className={item.id === selected ? "is-active" : ""}>
              {onSelect ? (
                <button type="button" className="registry__name" aria-pressed={item.id === selected} onClick={() => onSelect(item.id)}>
                  <strong>{item.name}</strong>
                  {count && <small>{count(item.id)}</small>}
                </button>
              ) : (
                <span className="registry__name"><strong>{item.name}</strong></span>
              )}
              <button
                type="button"
                className="link"
                aria-label={`Renomear ${item.name}`}
                onClick={() => { setNewName(item.name); setPending({ kind: "rename", item }); }}
              >
                Renomear
              </button>
              <button
                type="button"
                className="link registry__delete"
                aria-label={`Excluir ${item.name}`}
                onClick={() => setPending({ kind: "delete", item })}
              >
                Excluir
              </button>
            </li>
          ))}
        </ul>
      )}
      {pending?.kind === "delete" && (
        <ConfirmDialog
          title={`Excluir ${pending.item.name}?`}
          confirmLabel={saving ? "Excluindo…" : "Excluir"}
          tone="danger"
          busy={saving}
          onCancel={() => setPending(null)}
          onConfirm={async () => {
            setSaving(true);
            await run(() => send(`/schools/${level}/item/${pending.item.id}`, "DELETE"), `${pending.item.name} excluído do cadastro.`);
            setSaving(false);
            setPending(null);
          }}
        >
          {count && <p>Cadastro atual: <strong>{count(pending.item.id)}</strong>.</p>}
          <p>{warning} <strong>Não dá para desfazer.</strong></p>
        </ConfirmDialog>
      )}
      {pending?.kind === "rename" && (
        <ConfirmDialog
          title={`Renomear ${pending.item.name}`}
          confirmLabel={saving ? "Salvando…" : "Salvar nome"}
          busy={saving}
          confirmDisabled={!newName.trim() || newName.trim() === pending.item.name}
          onCancel={() => setPending(null)}
          onConfirm={async () => {
            setSaving(true);
            const ok = await run(() => send(`/schools/${level}/item/${pending.item.id}`, "PATCH", newName.trim()), `Nome alterado para ${newName.trim()}.`);
            setSaving(false);
            if (ok) setPending(null);
          }}
        >
          <label className="field">
            <span>Novo nome</span>
            <input autoFocus maxLength={200} value={newName} onChange={({ currentTarget }) => setNewName(currentTarget.value)} />
          </label>
        </ConfirmDialog>
      )}
    </Panel>
  );
}

function Registry() {
  const [schools, setSchools] = useState<School[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [classId, setClassId] = useState("");

  const load = useCallback(async () => {
    const payload = await readApiResponse<{ schools: School[] }>(await fetch("/schools"));
    setSchools(payload.schools);
  }, []);
  const fail = (reason: unknown) => setError(reason instanceof Error ? reason.message : "Não foi possível acessar o cadastro.");

  useEffect(() => {
    void load().catch(fail);
  }, [load]);

  async function run(action: () => Promise<void>, done?: string) {
    setError("");
    setNotice("");
    try {
      await action();
      await load();
      if (done) setNotice(done);
      return true;
    } catch (reason) {
      fail(reason);
      return false;
    }
  }

  const school = schools?.find((item) => item.id === schoolId) ?? schools?.[0];
  const schoolClass = school?.classes.find((item) => item.id === classId) ?? school?.classes[0];

  return (
    <>
      {/* Leitores de tela anunciam o resultado de adicionar, renomear ou excluir. */}
      <p className="sr-only" role="status">{notice}</p>
      {error && (
        <Alert tone="danger" title="Não foi possível concluir">
          {error} <button type="button" className="link" onClick={() => void run(async () => {})}>Atualizar</button>
        </Alert>
      )}
      {!schools ? (
        !error && <Panel><Skeleton lines={5} /></Panel>
      ) : (
        <>
          {!schools.length && <EmptyState icon="classes" title="Comece cadastrando uma escola">Depois adicione as turmas e os alunos de cada turma.</EmptyState>}
          <div className="registry">
            <Column
              title="Escolas" level="schools" noun="escola" items={schools} selected={school?.id} run={run}
              onSelect={(id) => { setSchoolId(id); setClassId(""); }}
              count={(id) => plural(schools.find((item) => item.id === id)?.classes.length ?? 0, "turma", "turmas")}
              warning="As turmas e os alunos dessa escola também serão excluídos."
            />
            <Column
              key={`classes-${school?.id}`}
              title="Turmas" level="classes" noun="turma" items={school?.classes ?? []} parentId={school?.id}
              selected={schoolClass?.id} onSelect={setClassId} run={run}
              count={(id) => plural(school?.classes.find((item) => item.id === id)?.students.length ?? 0, "aluno", "alunos")}
              warning="Os alunos dessa turma também serão excluídos."
              hint={school ? undefined : "Cadastre uma escola primeiro."}
            />
            <Column
              key={`students-${schoolClass?.id}`}
              title="Alunos" level="students" noun="aluno" items={schoolClass?.students ?? []} parentId={schoolClass?.id} run={run}
              warning="Essa ação não pode ser desfeita."
              hint={schoolClass ? undefined : "Cadastre uma turma primeiro."}
            />
          </div>
        </>
      )}
    </>
  );
}

export function Schools() {
  const [view, setView] = useState<"registry" | "performance">("registry");
  return (
    <div className="page">
      <PageHeader
        eyebrow="Gestão pedagógica"
        title="Escolas"
        description="Cadastre as escolas, as turmas de cada escola e os alunos de cada turma."
      />
      <div className="registry__tabs">
        <button type="button" className={`button button--sm ${view === "registry" ? "button--primary" : "button--secondary"}`} aria-pressed={view === "registry"} onClick={() => setView("registry")}>
          Cadastro
        </button>
        <button type="button" className={`button button--sm ${view === "performance" ? "button--primary" : "button--secondary"}`} aria-pressed={view === "performance"} onClick={() => setView("performance")}>
          Desempenho das aplicações
        </button>
      </div>
      {view === "registry" ? <Registry /> : <Classes />}
    </div>
  );
}
