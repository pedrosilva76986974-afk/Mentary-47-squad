import { useEffect, useState } from "react";
import type { Question } from "../types/review.js";
import { Icon } from "./Icon.js";

type Props = {
  documentId: string;
  pages: number;
  pageStart: number | null;
  pageEnd: number | null;
  visualReferences?: Question["visualReferences"];
  questionLabel: string;
  compact?: boolean;
};

/** Full-page view of the original document beside the review form, with the question's origin highlighted. */
export function SourceViewer({ documentId, pages, pageStart, pageEnd, visualReferences, questionLabel, compact = false }: Props) {
  const initial = pageStart ?? 1;
  const [page, setPage] = useState(initial);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [expanded, setExpanded] = useState(!compact);
  useEffect(() => setPage(pageStart ?? 1), [documentId, pageStart]);
  useEffect(() => setStatus("loading"), [documentId, page]);

  const total = Math.max(1, pages);
  const inQuestion = pageStart !== null && page >= pageStart && page <= (pageEnd ?? pageStart);
  const regions = (visualReferences ?? []).filter((ref) => ref.page === page && ref.region);
  const src = `/documents/${encodeURIComponent(documentId)}/preview?${new URLSearchParams({ page: String(page), x: "0", y: "0", width: "1", height: "1" })}`;

  return (
    <section className={`source-viewer${compact ? " source-viewer--compact" : ""}`} aria-label="Documento original">
      <div className="source-viewer__bar">
        <div className="source-viewer__title">
          <Icon name="file" size={16} />
          <strong>Documento original</strong>
        </div>
        <nav className="source-viewer__pager" aria-label="Páginas do documento">
          <button type="button" className="icon-button" aria-label="Página anterior" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            <span aria-hidden="true">‹</span>
          </button>
          <span aria-live="polite">Página {page} de {total}</span>
          <button type="button" className="icon-button" aria-label="Próxima página" disabled={page >= total} onClick={() => setPage((p) => p + 1)}>
            <span aria-hidden="true">›</span>
          </button>
        </nav>
      </div>

      <p className={`source-viewer__origin${inQuestion ? " is-match" : ""}`}>
        {pageStart === null
          ? `Página de origem da ${questionLabel.toLowerCase()} não identificada.`
          : inQuestion
            ? `${questionLabel} está nesta página.`
            : `${questionLabel} está na página ${pageStart}${pageEnd && pageEnd !== pageStart ? `–${pageEnd}` : ""}.`}
        {pageStart !== null && !inQuestion && (
          <button type="button" className="link" onClick={() => setPage(pageStart)}>Ir para a origem</button>
        )}
      </p>

      {compact && inQuestion && regions.length > 0 && (
        <ul className="source-viewer__detected" aria-label="Elementos visuais desta questão">
          {regions.map((ref, index) => (
            <li key={index}>{ref.kind === "graphic" ? "Gráfico" : "Imagem"} detectado na página</li>
          ))}
        </ul>
      )}

      {compact && (
        <button className="source-viewer__toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          {expanded ? "Recolher documento" : "Expandir documento original"}
        </button>
      )}
      {expanded && <div className="source-viewer__canvas">
        {status === "loading" && <div className="source-viewer__loading" aria-hidden="true" />}
        {status === "error" ? (
          <div className="source-viewer__error" role="alert">
            Prévia indisponível. O arquivo original pode ter expirado.
          </div>
        ) : (
          <div className="source-viewer__page" hidden={status !== "ready"}>
            <img
              key={src}
              src={src}
              alt={`Página ${page} do documento original`}
              onLoad={() => setStatus("ready")}
              onError={() => setStatus("error")}
            />
            {regions.map((ref, index) => (
              <span
                key={index}
                className="source-viewer__region"
                style={{
                  left: `${ref.region!.x * 100}%`,
                  top: `${ref.region!.y * 100}%`,
                  width: `${ref.region!.width * 100}%`,
                  height: `${ref.region!.height * 100}%`,
                }}
                title={ref.kind === "graphic" ? "Gráfico vinculado à questão" : "Imagem vinculada à questão"}
              />
            ))}
          </div>
        )}
      </div>}

      <a className="source-viewer__open" href={`/documents/${encodeURIComponent(documentId)}/source${pageStart === null ? "" : `#page=${page}`}`} target="_blank" rel="noreferrer">
        Abrir documento completo em nova aba
      </a>
    </section>
  );
}
