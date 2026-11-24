export function SiteHeader({
  active = "upload",
}: {
  active?: "upload" | "bank" | "assessments" | "extractions";
}) {
  return (
    <header className="topbar">
      <a className="brand" href="https://mentary.com.br/" aria-label="Mentary, site institucional">
        <img src="/assets/mentary-logo.png" alt="Mentary" />
      </a>
      <nav aria-label="Navegação principal">
        <a href="https://mentary.com.br/">
          Site principal <span aria-hidden="true">↗</span>
        </a>
        <a
          href="/"
          aria-current={active === "upload" ? "page" : undefined}
          className={active === "upload" ? "active" : ""}
        >
          Enviar material
        </a>
        <a
          href="/?extractions=1"
          aria-current={active === "extractions" ? "page" : undefined}
          className={active === "extractions" ? "active" : ""}
        >
          Extrações
        </a>
        <a
          href="/?bank=1"
          aria-current={active === "bank" ? "page" : undefined}
          className={active === "bank" ? "active" : ""}
        >
          Banco de questões
        </a>
        <a
          href="/?assessments=1"
          aria-current={active === "assessments" ? "page" : undefined}
          className={active === "assessments" ? "active" : ""}
        >
          Avaliações
        </a>
      </nav>
    </header>
  );
}
