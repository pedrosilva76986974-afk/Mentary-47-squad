import { useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon.js";
import { Link } from "../lib/router.js";
import { getJson } from "../lib/api.js";

export type NavItem = { path: string; label: string; icon: IconName; badge?: string };
export const navigation: Array<{ title: string; items: NavItem[] }> = [
  { title: "Visão geral", items: [{ path: "/", label: "Dashboard", icon: "dashboard" }] },
  {
    title: "Gestão pedagógica",
    items: [
      { path: "/extrator", label: "Extrator de questões", icon: "upload" },
      { path: "/revisao", label: "Revisão de questões", icon: "review" },
      { path: "/banco", label: "Banco de questões", icon: "bank" },
      { path: "/avaliacoes", label: "Avaliações", icon: "assessment" },
      { path: "/escolas", label: "Escolas", icon: "classes" },
    ],
  },
  {
    title: "Área do aluno",
    items: [{ path: "/praticar", label: "Responder avaliação", icon: "assessment" }],
  },
  {
    title: "Inteligência avaliativa",
    items: [
      { path: "/desempenho", label: "Desempenho", icon: "chart" },
      { path: "/lacunas", label: "Lacunas de aprendizagem", icon: "gap" },
      { path: "/planos", label: "Planos de recomposição", icon: "plan" },
    ],
  },
];

function isActive(current: string, path: string): boolean {
  return path === "/" ? current === "/" : current === path || current.startsWith(`${path}/`);
}

function ApiStatus() {
  const [state, setState] = useState<"checking" | "online" | "offline">("checking");
  useEffect(() => {
    let cancelled = false;
    const check = () =>
      getJson<{ status: string }>("/health")
        .then((data) => !cancelled && setState(data.status === "ok" ? "online" : "offline"))
        .catch(() => !cancelled && setState("offline"));
    void check();
    const timer = window.setInterval(check, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  // Só aparece quando o servidor não responde.
  if (state !== "offline") return null;
  const label = "Sem conexão com o servidor";
  return (
    <span className={`api-status api-status--${state}`} role="status" title={label}>
      <i aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

/** `student` esconde a navegação da equipe: o aluno só vê a própria atividade. */
export function Layout({ path, title, student = false, children }: { path: string; title: string; student?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  return (
    <div className={`app-shell${open ? " is-nav-open" : ""}${student ? " app-shell--student" : ""}`}>
      <a className="skip-link" href="#conteudo">Pular para o conteúdo</a>
      <aside className="sidebar" aria-label="Menu principal" hidden={student}>
        <div className="sidebar__brand">
          <Link to="/" aria-label="Mentary — Dashboard">
            <img src="/assets/mentary-logo.png" alt="Mentary" />
          </Link>
          <button type="button" className="icon-button sidebar__close" aria-label="Fechar menu" onClick={() => setOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <nav className="sidebar__nav">
          {navigation.map((group) => (
            <div className="sidebar__group" key={group.title}>
              <p className="sidebar__title">{group.title}</p>
              <ul>
                {group.items.map((item) => {
                  const active = isActive(path, item.path);
                  return (
                    <li key={item.path}>
                      <Link to={item.path} className={`sidebar__link${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
                        <Icon name={item.icon} />
                        <span>{item.label}</span>
                        {item.badge && <em>{item.badge}</em>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="sidebar__footer">
          <p>Squad 47 · Residência UNIT / Porto Digital</p>
        </div>
      </aside>
      <button type="button" className="sidebar-backdrop" aria-label="Fechar menu" tabIndex={-1} onClick={() => setOpen(false)} />
      <div className="app-main">
        <header className="topbar">
          <button type="button" className="icon-button topbar__menu" aria-label="Abrir menu" aria-expanded={open} onClick={() => setOpen(true)}>
            <Icon name="menu" />
          </button>
          {student && <img className="topbar__logo" src="/assets/mentary-logo.png" alt="Mentary" />}
          <p className="topbar__title">{title}</p>
          <div className="topbar__end">
            <ApiStatus />
          </div>
        </header>
        <main id="conteudo" className="content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
