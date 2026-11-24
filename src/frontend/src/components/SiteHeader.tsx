const destinations = [
  { view: "upload", href: "/", label: "Enviar material" },
  { view: "extractions", href: "/?extractions=1", label: "Extrações" },
  { view: "bank", href: "/?bank=1", label: "Banco de questões" },
  { view: "assessments", href: "/?assessments=1", label: "Avaliações" },
] as const;

export type WorkspaceView = (typeof destinations)[number]["view"];
export type PreviewMode = "full" | "mobile";

export function SiteHeader({
  active,
  preview,
  onPreviewChange,
}: {
  active: WorkspaceView;
  preview: PreviewMode;
  onPreviewChange: (mode: PreviewMode) => void;
}) {
  return (
    <header className="topbar">
      <a className="skip-link" href="#main-content">Ir para o conteúdo</a>
      <a className="brand" href="/" aria-label="Mentary, enviar material">
        <img src="/assets/mentary-logo.png" alt="Mentary" />
      </a>
      <nav aria-label="Navegação principal">
        {destinations.map(({ view, href, label }) => (
          <a key={view} href={href} aria-current={active === view ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
      <div className="preview-options" role="group" aria-label="Formato da visualização">
        <button type="button" aria-pressed={preview === "full"} onClick={() => onPreviewChange("full")}>
          Tela inteira
        </button>
        <button type="button" aria-pressed={preview === "mobile"} onClick={() => onPreviewChange("mobile")}>
          Celular
        </button>
      </div>
    </header>
  );
}
