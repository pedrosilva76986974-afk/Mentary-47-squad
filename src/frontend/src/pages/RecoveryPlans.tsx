import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, EmptyState, PageHeader, Panel, Skeleton, percent } from "../components/ui.js";
import { errorText, getJson } from "../lib/api.js";
import { GAP_THRESHOLD, classKey, mergeGroups, useAssessmentData } from "../lib/assessments.js";
import { Link } from "../lib/router.js";
import { useRegistryNames } from "../lib/registry.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";

const REVIEWER_KEY = "mentary:plan-reviewer";
function rememberedReviewer(): string {
  try {
    return localStorage.getItem(REVIEWER_KEY) ?? "";
  } catch {
    return "";
  }
}
import { readApiResponse } from "../utils/api-response.js";

type Focus = { kind: "skill" | "descriptor" | "question"; id: string; percentage: number };
type Activity = { focus: string; title: string; objective: string; description: string; duration: string };
type Plan = {
  id: string; schoolId: string; classId: string; title: string; focus: Focus[]; activities: Activity[];
  status: "pending" | "approved" | "rejected"; reviewer: string | null; reviewNote: string | null;
  revision: number; createdAt: string; reviewedAt: string | null;
};

const statusLabel = { pending: "Aguardando aprovação", approved: "Aprovado", rejected: "Rejeitado" } as const;
const statusTone = { pending: "warning", approved: "success", rejected: "danger" } as const;

async function send<T>(path: string, method: string, body: unknown): Promise<T> {
  return readApiResponse<T>(await fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

export function RecoveryPlans() {
  const { details, error, retry } = useAssessmentData(true);
  const names = useRegistryNames();
  const [queue, setQueue] = useState<Plan[] | null>(null);
  const [queueError, setQueueError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    getJson<{ plans: Plan[] }>("/recovery-plans?status=pending", controller.signal)
      .then((data) => setQueue(data.plans))
      .catch((e: unknown) => !controller.signal.aborted && setQueueError(errorText(e, "Não foi possível consultar os planos pendentes.")));
    return () => controller.abort();
  }, []);
  const classes = useMemo(() => {
    const map = new Map<string, { schoolId: string; classId: string }>();
    for (const detail of details ?? []) map.set(classKey(detail), { schoolId: detail.schoolId, classId: detail.classId });
    // Turmas com plano pendente entram mesmo sem aplicação carregada, para o plano poder ser aberto.
    for (const plan of queue ?? []) map.set(classKey(plan), { schoolId: plan.schoolId, classId: plan.classId });
    return [...map.entries()].sort((a, b) => names.classLabel(a[1].schoolId, a[1].classId).localeCompare(names.classLabel(b[1].schoolId, b[1].classId), "pt-BR"));
  }, [details, names, queue]);
  const [selectedClass, setSelectedClass] = useState("");
  // Plano a destacar depois que a lista da turma carregar (vindo da fila ou de ?plano= no endereço).
  const [focusPlan, setFocusPlan] = useState(() => new URLSearchParams(window.location.search).get("plano") ?? "");
  const focusApplied = useRef(false);
  useEffect(() => {
    if (focusApplied.current || !focusPlan || !queue) return;
    const plan = queue.find((item) => item.id === focusPlan);
    focusApplied.current = true;
    if (plan) setSelectedClass(classKey(plan));
  }, [focusPlan, queue]);
  function openPlan(plan: Plan) {
    focusApplied.current = true;
    setSelectedClass(classKey(plan));
    setFocusPlan(plan.id);
  }
  function updateQueue(plan: Plan) {
    setQueue((list) => {
      const rest = (list ?? []).filter((item) => item.id !== plan.id);
      return plan.status === "pending" ? [plan, ...rest].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : rest;
    });
  }
  const current = classes.find(([key]) => key === selectedClass)?.[1] ?? classes[0]?.[1];
  const currentKey = current ? classKey(current) : "";

  const gaps = useMemo<Focus[]>(() => {
    const own = (details ?? []).filter((detail) => classKey(detail) === currentKey);
    const below = (kind: Focus["kind"], groups: ReturnType<typeof mergeGroups>) =>
      groups.filter((group) => group.total > 0 && group.percentage < GAP_THRESHOLD).map((group) => ({
        kind,
        // Questões entram pelo enunciado, que diz à IA qual conteúdo trabalhar.
        id: kind === "question" ? (group.prompt ?? group.id).replace(/\s+/g, " ").trim().slice(0, 240) : group.id,
        percentage: Math.round(group.percentage * 100) / 100,
      }));
    const themes = [
      ...below("skill", mergeGroups(own.flatMap((detail) => detail.results.skills))),
      ...below("descriptor", mergeGroups(own.flatMap((detail) => detail.results.descriptors))),
    ];
    const questions = below("question", mergeGroups(own.flatMap((detail) => detail.results.questions)));
    return [...themes, ...questions.filter((item) => !themes.some((theme) => theme.id === item.id))].sort((a, b) => a.percentage - b.percentage);
  }, [details, currentKey]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  useEffect(() => setChosen(new Set(gaps.slice(0, 4).map((gap) => `${gap.kind}:${gap.id}`))), [gaps]);

  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [plansError, setPlansError] = useState("");
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState("");
  const [generateNotice, setGenerateNotice] = useState("");
  const generation = useRef<AbortController | null>(null);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!generating) return;
    const start = Date.now();
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [generating]);
  // Sair da tela cancela a geração no servidor (a rota para o pedido ao Ollama quando a conexão fecha).
  useEffect(() => () => generation.current?.abort(), []);
  useEffect(() => {
    if (!current) return;
    const controller = new AbortController();
    setPlans(null);
    setPlansError("");
    getJson<{ plans: Plan[] }>(`/recovery-plans?${new URLSearchParams({ schoolId: current.schoolId, classId: current.classId })}`, controller.signal)
      .then((data) => setPlans(data.plans))
      .catch((e: unknown) => !controller.signal.aborted && setPlansError(errorText(e, "Não foi possível consultar os planos.")));
    return () => controller.abort();
  }, [current?.schoolId, current?.classId]);
  useEffect(() => {
    if (!focusPlan || !plans?.some((plan) => plan.id === focusPlan)) return;
    // Os cartões só aparecem depois que os resultados das avaliações carregam.
    const element = document.getElementById(`plano-${focusPlan}`);
    if (!element) return;
    element.scrollIntoView({ block: "start" });
    element.focus({ preventScroll: true });
    setFocusPlan("");
  }, [plans, focusPlan, details]);

  async function generate() {
    if (!current || generating) return;
    const controller = new AbortController();
    generation.current = controller;
    setGenerating(true);
    setGenerateError("");
    setGenerateNotice("");
    try {
      const focus = gaps.filter((gap) => chosen.has(`${gap.kind}:${gap.id}`));
      const plan = await readApiResponse<Plan>(await fetch("/recovery-plans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ schoolId: current.schoolId, classId: current.classId, title: `Plano de recomposição · ${names.class(current.classId)}`, focus }),
        signal: controller.signal,
      }));
      setPlans((list) => [plan, ...(list ?? [])]);
      updateQueue(plan);
      setFocusPlan(plan.id);
    } catch (e) {
      if (controller.signal.aborted) setGenerateNotice("Geração cancelada. Nenhum plano foi criado.");
      else setGenerateError(errorText(e, "Não foi possível gerar o plano."));
    } finally {
      if (generation.current === controller) generation.current = null;
      setGenerating(false);
    }
  }

  const selectedCount = gaps.filter((gap) => chosen.has(`${gap.kind}:${gap.id}`)).length;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Inteligência avaliativa"
        title="Planos de recomposição"
        description="A IA sugere atividades para as lacunas da turma. O plano só vale depois de revisado e aprovado pelo professor ou pela equipe pedagógica."
        actions={classes.length > 1 && (
          <label className="field field--inline">
            <span>Turma</span>
            <select value={currentKey} disabled={generating} onChange={(event) => setSelectedClass(event.currentTarget.value)}>
              {classes.map(([key, value]) => <option key={key} value={key}>{names.classLabel(value.schoolId, value.classId)}</option>)}
            </select>
          </label>
        )}
      />
      {queueError && <Alert tone="danger">{queueError}</Alert>}
      {!!queue?.length && (
        <Panel title={`Aguardando aprovação (${queue.length})`} description="Planos gerados que ainda precisam da revisão de uma pessoa, de todas as turmas.">
          <ul className="row-list">
            {queue.map((plan) => (
              <li key={plan.id}>
                <button type="button" className="row-list__item row-list__button" onClick={() => openPlan(plan)}>
                  <span className="row-list__main">
                    <strong>{names.classLabel(plan.schoolId, plan.classId)}</strong>
                    <span>{names.text(plan.title)} · criado em {new Date(plan.createdAt).toLocaleDateString("pt-BR")}</span>
                  </span>
                  <Badge tone="warning">Revisar</Badge>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {error ? (
        <Alert tone="danger" title="Não foi possível carregar os resultados">{error} <button type="button" className="link" onClick={retry}>Tentar novamente</button></Alert>
      ) : !details ? (
        <Panel><Skeleton lines={5} /></Panel>
      ) : !current ? (
        <Panel>
          <EmptyState icon="chart" title="Nenhuma avaliação importada" action={<Link to="/avaliacoes" className="button button--secondary">Importar aplicação</Link>}>
            Os planos partem das lacunas encontradas nos resultados das avaliações.
          </EmptyState>
        </Panel>
      ) : (
        <>
          <Panel title="Lacunas da turma" description={`Habilidades, descritores e questões com menos de ${GAP_THRESHOLD}% de acertos. Escolha até 6 para o plano.`}>
            {!gaps.length ? <p className="muted">Esta turma não tem lacunas abaixo do limite.</p> : (
              <>
                <ul className="plan-gaps">
                  {gaps.map((gap) => {
                    const key = `${gap.kind}:${gap.id}`;
                    const checked = chosen.has(key);
                    return (
                      <li key={key}>
                        <label>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!checked && selectedCount >= 6}
                            onChange={() => setChosen((set) => {
                              const next = new Set(set);
                              if (next.has(key)) next.delete(key);
                              else next.add(key);
                              return next;
                            })}
                          />
                          <span>{gap.id}</span>
                          <small>{gap.kind === "skill" ? "Habilidade BNCC" : gap.kind === "descriptor" ? "Descritor" : "Questão com baixo acerto"} · {percent(gap.percentage)} de acertos</small>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <div className="plan-actions">
                  {generating ? (
                    <div className="plan-progress" role="status">
                      <span className="plan-progress__spinner" aria-hidden="true" />
                      <div className="plan-progress__text">
                        <strong>Gerando o plano com a IA local… <span className="plan-progress__time">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span></strong>
                        <span>Costuma levar de 30 segundos a 2 minutos. Se sair desta tela, a geração é cancelada.</span>
                      </div>
                      <button type="button" className="button button--secondary" onClick={() => generation.current?.abort()}>Cancelar</button>
                    </div>
                  ) : (
                    <button type="button" className="button button--primary" disabled={!selectedCount} onClick={() => void generate()}>Gerar plano com IA</button>
                  )}
                </div>
                {generateError && <p className="feedback error" role="alert">{generateError}</p>}
                {generateNotice && <p className="muted" role="status">{generateNotice}</p>}
              </>
            )}
          </Panel>
          <Alert tone="ai" title="Revisão obrigatória">As atividades são sugestões da IA. Ajuste o que for preciso e aprove antes de aplicar em sala.</Alert>
          {plansError && <Alert tone="danger">{plansError}</Alert>}
          {!plans && !plansError ? <Panel><Skeleton lines={4} /></Panel> : plans?.length === 0 ? (
            <Panel><p className="muted">Nenhum plano para esta turma ainda.</p></Panel>
          ) : plans?.map((plan) => (
            <div key={plan.id} id={`plano-${plan.id}`} tabIndex={-1} className="plan-anchor">
              <PlanCard plan={plan} onChange={(next) => {
                setPlans((list) => list?.map((item) => item.id === next.id ? next : item) ?? null);
                updateQueue(next);
              }} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function PlanCard({ plan, onChange }: { plan: Plan; onChange: (plan: Plan) => void }) {
  const names = useRegistryNames();
  const [activities, setActivities] = useState(plan.activities);
  // Quem decidiu da última vez já vem preenchido; o nome fica só neste navegador.
  const [reviewer, setReviewer] = useState(() => plan.reviewer ?? rememberedReviewer());
  const [note, setNote] = useState(plan.reviewNote ?? "");
  const [confirming, setConfirming] = useState(false);
  const [noteError, setNoteError] = useState("");
  const noteInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; message: string } | null>(null);
  useEffect(() => setActivities(plan.activities), [plan.revision]);
  const dirty = JSON.stringify(activities) !== JSON.stringify(plan.activities);

  function update(index: number, field: keyof Activity, value: string) {
    setActivities((list) => list.map((activity, position) => position === index ? { ...activity, [field]: value } : activity));
  }

  async function save(status?: Plan["status"]) {
    setSaving(true);
    setFeedback(null);
    try {
      const next = await send<Plan>(`/recovery-plans/${encodeURIComponent(plan.id)}`, "PATCH", {
        expectedRevision: plan.revision,
        ...(dirty ? { activities } : {}),
        ...(status ? { status, reviewer, reviewNote: note } : {}),
      });
      onChange(next);
      setConfirming(false);
      if (status === "approved" || status === "rejected") {
        try {
          localStorage.setItem(REVIEWER_KEY, reviewer.trim());
        } catch {
          // Sem armazenamento local, o nome só não fica lembrado.
        }
      }
      setFeedback({ kind: "success", message: status === "approved" ? "Plano aprovado." : status === "rejected" ? "Plano rejeitado." : status === "pending" ? "Plano reaberto para revisão." : "Alterações salvas. O plano volta para aprovação." });
    } catch (e) {
      setConfirming(false);
      setFeedback({ kind: "error", message: errorText(e, "Não foi possível salvar o plano.") });
    } finally {
      setSaving(false);
    }
  }

  function reject() {
    if (!note.trim()) {
      setNoteError("Escreva o motivo da rejeição. Ele orienta a próxima versão do plano.");
      noteInput.current?.focus();
      return;
    }
    void save("rejected");
  }

  return (
    <Panel
      className="plan-card"
      title={names.text(plan.title)}
      description={`Criado em ${new Date(plan.createdAt).toLocaleString("pt-BR")}${plan.reviewedAt && plan.reviewer ? ` · ${statusLabel[plan.status]} por ${plan.reviewer} em ${new Date(plan.reviewedAt).toLocaleString("pt-BR")}` : ""}`}
      actions={<Badge tone={statusTone[plan.status]}>{statusLabel[plan.status]}</Badge>}
    >
      <p className="muted">Lacunas: {plan.focus.map((item) => `${item.id} (${percent(item.percentage)})`).join(" · ")}</p>
      {plan.reviewNote && plan.status !== "pending" && <p className="muted">Observação: {plan.reviewNote}</p>}
      <ol className="plan-activities">
        {activities.map((activity, index) => (
          <li key={index} className="plan-activity">
            <div className="plan-activity__head">
              <label className="field">
                <span>Atividade {index + 1}</span>
                <input value={activity.title} maxLength={120} onChange={(event) => update(index, "title", event.currentTarget.value)} />
              </label>
              <label className="field">
                <span>Duração</span>
                <input value={activity.duration} maxLength={60} onChange={(event) => update(index, "duration", event.currentTarget.value)} />
              </label>
            </div>
            {activity.focus && <small className="muted">Lacuna atendida: {activity.focus}</small>}
            <label className="field">
              <span>Objetivo</span>
              <textarea rows={2} maxLength={300} value={activity.objective} onChange={(event) => update(index, "objective", event.currentTarget.value)} />
            </label>
            <label className="field">
              <span>Como fazer</span>
              <textarea rows={4} maxLength={1500} value={activity.description} onChange={(event) => update(index, "description", event.currentTarget.value)} />
            </label>
            {activities.length > 1 && (
              <button type="button" className="button button--ghost button--sm" onClick={() => setActivities((list) => list.filter((_, position) => position !== index))}>
                Remover atividade
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="plan-review">
        <label className="field">
          <span>Responsável pela decisão</span>
          <input value={reviewer} maxLength={200} onChange={(event) => setReviewer(event.currentTarget.value)} placeholder="Nome do professor ou da coordenação" />
        </label>
        <label className="field">
          <span>Observação (obrigatória para rejeitar)</span>
          <input
            ref={noteInput}
            value={note}
            maxLength={1000}
            aria-invalid={noteError ? true : undefined}
            aria-describedby={noteError ? `nota-${plan.id}` : undefined}
            onChange={(event) => { setNote(event.currentTarget.value); setNoteError(""); }}
            placeholder="Ex.: atividades longas demais para uma aula"
          />
          {noteError && <small id={`nota-${plan.id}`} className="field__error" role="alert">{noteError}</small>}
        </label>
      </div>
      <div className="plan-actions">
        {dirty && <button type="button" className="button button--secondary" disabled={saving} onClick={() => void save()}>Salvar alterações</button>}
        {plan.status !== "approved" && <button type="button" className="button button--primary" disabled={saving || !reviewer.trim()} onClick={() => setConfirming(true)}>Aprovar plano</button>}
        {plan.status !== "rejected" && <button type="button" className="button button--danger" disabled={saving || !reviewer.trim()} onClick={reject}>Rejeitar</button>}
        {plan.status !== "pending" && !dirty && <button type="button" className="button button--ghost" disabled={saving} onClick={() => void save("pending")}>Reabrir revisão</button>}
      </div>
      {feedback && <p className={`feedback ${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}>{feedback.message}</p>}
      {confirming && (
        <ConfirmDialog
          title="Aprovar este plano?"
          confirmLabel={saving ? "Aprovando…" : "Aprovar plano"}
          busy={saving}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void save("approved")}
        >
          <p>
            <strong>{activities.length} {activities.length === 1 ? "atividade" : "atividades"}</strong> para a turma{" "}
            <strong>{names.classLabel(plan.schoolId, plan.classId)}</strong>, aprovadas em nome de <strong>{reviewer.trim()}</strong>.
          </p>
          <ul className="confirm-dialog__list">
            {activities.map((activity, index) => <li key={index}>{activity.title || `Atividade ${index + 1}`}{activity.duration ? ` · ${activity.duration}` : ""}</li>)}
          </ul>
          {dirty && <p>As mudanças feitas nas atividades também serão salvas.</p>}
          <p>Depois de aprovado, o plano pode ser aplicado em sala. Se precisar mudar algo, use "Reabrir revisão".</p>
        </ConfirmDialog>
      )}
    </Panel>
  );
}
