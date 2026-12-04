import { useEffect, useState } from "react";
import { Alert, Badge, PageHeader, Panel } from "../components/ui.js";
import { API_URL, errorText, getJson } from "../lib/api.js";

type Check = { state: "checking" | "ok" | "error"; message: string };

export function Settings() {
  const [health, setHealth] = useState<Check>({ state: "checking", message: "Verificando…" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setHealth({ state: "checking", message: "Verificando…" });
    const started = performance.now();
    getJson<{ status: string }>("/health", controller.signal)
      .then((data) => setHealth({ state: data.status === "ok" ? "ok" : "error", message: `Respondeu em ${Math.round(performance.now() - started)} ms` }))
      .catch((e: unknown) => !controller.signal.aborted && setHealth({ state: "error", message: errorText(e) }));
    return () => controller.abort();
  }, [attempt]);

  const capabilities: Array<[string, boolean, string]> = [
    ["Upload e extração (PDF, PNG, JPG até 20 MB)", true, "POST /documents"],
    ["Revisão e aprovação de questões", true, "GET/PATCH /documents/:id/review"],
    ["Classificação pedagógica com IA local (Ollama)", true, "/documents/:id/classification"],
    ["Banco de questões com filtros", true, "GET /questions"],
    ["Importação e correção de aplicações", true, "POST /assessments"],
    ["Autenticação de usuários", false, "/auth/* não implementado"],
    ["Cadastro de turmas e estudantes", false, "/classes, /students não implementados"],
    ["Planos de recomposição por IA", false, "/recovery-plans não implementado"],
  ];

  return (
    <div className="page">
      <PageHeader eyebrow="Conta" title="Configurações" description="Conexão com a API e recursos disponíveis nesta instalação." />
      <div className="grid grid--2">
        <Panel title="Conexão com a API" actions={<button type="button" className="button button--secondary button--sm" onClick={() => setAttempt((n) => n + 1)}>Testar novamente</button>}>
          <dl className="definition">
            <dt>Endereço</dt>
            <dd><code>{API_URL || `${window.location.origin} (mesma origem)`}</code></dd>
            <dt>Status</dt>
            <dd>
              <Badge tone={health.state === "ok" ? "success" : health.state === "error" ? "danger" : "neutral"}>
                {health.state === "ok" ? "Conectada" : health.state === "error" ? "Indisponível" : "Verificando"}
              </Badge>{" "}
              <span className="muted">{health.message}</span>
            </dd>
          </dl>
          <p className="muted">Para usar outra API, defina <code>VITE_API_URL</code> no arquivo <code>.env</code> do frontend e reinicie o servidor de desenvolvimento.</p>
        </Panel>
        <Panel title="Privacidade e IA">
          <ul className="plain-list">
            <li>A classificação pedagógica roda em um modelo local (Ollama) configurado no backend; nenhuma chave de IA é exposta no navegador.</li>
            <li>Rascunhos de revisão só ficam no navegador quando você ativa essa opção na tela de revisão.</li>
            <li>O histórico de documentos importados fica apenas neste navegador.</li>
          </ul>
        </Panel>
      </div>
      <Panel title="Recursos da API" description="Levantamento feito a partir do código do backend.">
        <ul className="capability-list">
          {capabilities.map(([label, available, endpoint]) => (
            <li key={label}>
              <span>{label}</span>
              <code>{endpoint}</code>
              <Badge tone={available ? "success" : "neutral"}>{available ? "Disponível" : "Não implementado"}</Badge>
            </li>
          ))}
        </ul>
      </Panel>
      <Alert tone="info" title="Perfil e sessão">O backend atual não possui autenticação. Login, perfil e saída serão habilitados quando os endpoints <code>/auth</code> e <code>/users/me</code> existirem.</Alert>
    </div>
  );
}
