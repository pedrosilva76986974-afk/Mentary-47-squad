import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AUTH_EVENT, logout } from "../lib/api.js";
import { Alert } from "./ui.js";
import { Icon } from "./Icon.js";

type Session = { enabled: boolean; authenticated: boolean; user?: string };

function LoginForm({ onDone, expired }: { onDone: (session: Session) => void; expired: boolean }) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ user, password }),
      });
      const body = await response.json().catch(() => ({})) as Session & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Não foi possível entrar.");
      setPassword("");
      onDone(body);
    } catch (reason) {
      setError(reason instanceof TypeError ? "Sem conexão com o servidor." : reason instanceof Error ? reason.message : "Não foi possível entrar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login-card" onSubmit={submit}>
      <img src="/assets/mentary-logo.png" alt="Mentary" className="login-card__logo" />
      <h1>{expired ? "Sua sessão terminou" : "Entrar"}</h1>
      <p>{expired ? "Entre de novo para continuar de onde parou." : "Use o usuário e a senha definidos para este computador."}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <label className="field">
        Usuário
        <input value={user} onChange={(event) => setUser(event.target.value)} autoComplete="username" autoFocus required />
      </label>
      <label className="field">
        Senha
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
      </label>
      <button type="submit" className="button button--primary" disabled={busy}>
        <Icon name="arrow" /> {busy ? "Entrando..." : "Entrar"}
      </button>
    </form>
  );
}

/**
 * Pede login antes de mostrar o sistema. Se a sessão expirar no meio do uso,
 * o login aparece por cima da tela, sem perder o que estava sendo editado.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [everIn, setEverIn] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () => fetch("/auth/session")
      .then((response) => response.json() as Promise<Session>)
      .then((value) => {
        if (!active) return;
        setOffline(false);
        setSession(value);
        if (value.authenticated) setEverIn(true);
      })
      .catch(() => active && setOffline(true));
    void check();
    const lost = () => setSession((current) => current && { ...current, authenticated: false });
    window.addEventListener(AUTH_EVENT, lost);
    return () => {
      active = false;
      window.removeEventListener(AUTH_EVENT, lost);
    };
  }, []);

  const loggedIn = (value: Session) => {
    setSession(value);
    setEverIn(true);
  };

  if (!session) {
    return offline
      ? <div className="login-screen"><Alert tone="danger" title="Sem conexão com o servidor">Verifique se a API está ligada e recarregue a página.</Alert></div>
      : null;
  }
  if (session.authenticated) return <>{children}</>;
  if (!everIn) return <div className="login-screen"><LoginForm onDone={loggedIn} expired={false} /></div>;
  return (
    <>
      <div inert>{children}</div>
      <div className="login-screen login-screen--overlay" role="dialog" aria-modal="true" aria-label="Entrar novamente">
        <LoginForm onDone={loggedIn} expired />
      </div>
    </>
  );
}

export function LogoutButton() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    fetch("/auth/session").then((response) => response.json() as Promise<Session>).then((value) => setEnabled(value.enabled)).catch(() => undefined);
  }, []);
  if (!enabled) return null;
  return (
    <button type="button" className="button button--ghost button--sm" onClick={() => void logout()}>
      Sair
    </button>
  );
}
