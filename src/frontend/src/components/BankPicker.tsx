import { useEffect, useState, type KeyboardEvent } from "react";
import { SaebFilter } from "./SaebFilter.js";
import { readApiResponse } from "../utils/api-response.js";
import { assessmentFromBank } from "../utils/assessment-from-bank.js";
import type { AssessmentInput } from "../types/assessment.js";
import { plural } from "../utils/plural.js";

type BankSeed = Parameters<typeof assessmentFromBank>[0][number];
type Item = BankSeed & { pedagogy?: { discipline?: string; grade?: string; topic?: string } };
type Result = { questions: Item[]; total: number; page: number; pages: number };

const textFilters = [
  ["q", "Palavras do enunciado"],
  ["discipline", "Disciplina"],
  ["grade", "Ano/série"],
  ["bncc", "Código BNCC"],
] as const;

/** Consulta o banco de questões sem sair do editor de avaliação. */
export function BankPicker({ usedIds, remaining, onAdd }: {
  usedIds: Set<string>;
  remaining: number;
  onAdd: (questions: AssessmentInput["questions"]) => void;
}) {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState({ query: "", page: 1 });
  const [result, setResult] = useState<Result | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const limit = Math.min(100, remaining);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetch(`/questions?${search.query}&page=${search.page}&pageSize=10`, { signal: controller.signal })
      .then((response) => readApiResponse<Result>(response))
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setError(reason instanceof Error ? reason.message : "Não foi possível consultar o banco.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [search]);

  function apply() {
    const values = Object.entries(filters).filter(([, value]) => value.trim());
    setSearch({ query: new URLSearchParams(values).toString(), page: 1 });
  }

  // O seletor fica dentro do formulário da avaliação: Enter deve pesquisar, não salvar.
  function searchOnEnter(event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    apply();
  }

  async function addSelected() {
    setAdding(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/questions/selection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selected }),
      });
      const data = await readApiResponse<{ questions: Item[] }>(response);
      const { questions } = assessmentFromBank(data.questions);
      onAdd(questions);
      setSelected([]);
      setNotice(questions.length === 1 ? "1 questão adicionada." : `${questions.length} questões adicionadas.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível adicionar as questões.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="bank-picker">
      <div className="assessment-form-grid">
        {textFilters.map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              value={filters[key] ?? ""}
              onKeyDown={searchOnEnter}
              onChange={({ currentTarget }) => {
                const value = currentTarget.value;
                setFilters((current) => ({ ...current, [key]: value }));
              }}
            />
          </label>
        ))}
        <label>
          Dificuldade
          <select
            value={filters.difficulty ?? ""}
            onChange={({ currentTarget }) => {
              const value = currentTarget.value;
              setFilters((current) => ({ ...current, difficulty: value }));
            }}
          >
            <option value="">Todas</option>
            <option value="easy">Fácil</option>
            <option value="medium">Média</option>
            <option value="hard">Difícil</option>
          </select>
        </label>
        <label>
          Nível SAEB
          <SaebFilter value={filters.saebLevel ?? ""} onChange={(value) => setFilters((current) => ({ ...current, saebLevel: value }))} />
        </label>
      </div>
      <div className="dashboard-actions">
        <button type="button" onClick={apply}>Pesquisar no banco</button>
        <button
          type="button"
          className="filter-primary"
          disabled={!selected.length || adding}
          onClick={() => void addSelected()}
        >
          {adding ? "Adicionando…" : `Adicionar selecionadas (${selected.length})`}
        </button>
      </div>
      <p role="status">
        {loading ? "Consultando o banco…" : result && plural(result.total, "questão encontrada", "questões encontradas")}
      </p>
      {notice && <p role="status" className="feedback success">{notice}</p>}
      {error && <p role="alert" className="feedback error">{error}</p>}
      {!loading && result && (
        <>
          <ul className="bank-picker__list">
            {result.questions.map((item) => {
              const used = usedIds.has(item.id);
              const checked = selected.includes(item.id);
              return (
                <li key={item.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={used || checked}
                      disabled={used || (!checked && selected.length >= limit)}
                      onChange={() =>
                        setSelected((current) =>
                          checked ? current.filter((id) => id !== item.id) : [...current, item.id],
                        )
                      }
                    />
                    <span>
                      <small>
                        {[item.pedagogy?.discipline, item.pedagogy?.grade, ...(item.pedagogy?.bnccSkills ?? [])]
                          .filter(Boolean)
                          .join(" · ") || "Sem classificação"}
                        {used && " · já está na avaliação"}
                      </small>
                      {item.prompt}
                    </span>
                  </label>
                  <details>
                    <summary>Ver alternativas e gabarito</summary>
                    <ul>
                      {item.alternatives.map((option) => (
                        <li key={option.label}>
                          {option.label}) {option.text}
                          {option.label === item.answerKey && <strong> (gabarito)</strong>}
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              );
            })}
          </ul>
          {result.pages > 1 && (
            <nav className="bank-pagination" aria-label="Paginação do banco">
              <button
                type="button"
                disabled={result.page <= 1}
                onClick={() => setSearch((current) => ({ ...current, page: result.page - 1 }))}
              >
                Página anterior
              </button>
              <span>Página {result.page} de {result.pages}</span>
              <button
                type="button"
                disabled={result.page >= result.pages}
                onClick={() => setSearch((current) => ({ ...current, page: result.page + 1 }))}
              >
                Próxima página
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
