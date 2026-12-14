import { useEffect, useState } from "react";
import { readApiResponse } from "../utils/api-response.js";

type ImageEntry = {
  key: string;
  kind: "embedded" | "rendered" | "original";
  width?: number;
  height?: number;
};
type Gallery = { images: ImageEntry[]; warnings: string[] };
const labels = {
  embedded: "Imagem incorporada · PNG",
  rendered: "Página renderizada · PNG",
  original: "Imagem original enviada",
};

export function ExtractedImages({
  documentId,
  page,
  pages,
  questions,
}: {
  documentId: string;
  page: number;
  pages: number;
  questions: Array<{ number: number | null; pageStart: number | null; pageEnd: number | null }>;
}) {
  const [requestedPage, setPage] = useState<number | null>(null);
  const currentPage = requestedPage ?? Math.max(1, Math.min(page, pages));
  const [gallery, setGallery] = useState<Gallery | null>(null);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const url = `/documents/${encodeURIComponent(documentId)}/images/${currentPage}`;
  useEffect(() => {
    const controller = new AbortController();
    setGallery(null);
    setError("");
    void fetch(url, { signal: controller.signal })
      .then(readApiResponse<Gallery>)
      .then((value) => {
        if (!controller.signal.aborted) setGallery(value);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error ? error.message : "Não foi possível consultar as imagens.",
          );
      });
    return () => controller.abort();
  }, [url, attempt]);
  const related = questions.flatMap((q, i) =>
    q.pageStart !== null &&
    q.pageEnd !== null &&
    currentPage >= q.pageStart &&
    currentPage <= q.pageEnd
      ? [q.number ?? i + 1]
      : [],
  );
  return (
    <div className="extracted-images">
      <label>
        Página{" "}
        <select
          value={currentPage}
          onChange={(event) => setPage(Number(event.currentTarget.value))}
        >
          {Array.from({ length: pages }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      </label>
      {related.length > 0 && <p>Questões na página: {related.join(", ")}.</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Tentar novamente
          </button>
        </p>
      )}
      {!gallery && !error && <p role="status">Buscando imagens…</p>}
      {gallery?.warnings.map((warning) => (
        <p key={warning} role="status">
          {warning}
        </p>
      ))}
      <div className="extracted-image-grid">
        {gallery?.images.map((entry) => (
          <ImageCard key={url + entry.key} src={`${url}/${entry.key}`} entry={entry} />
        ))}
      </div>
    </div>
  );
}

function ImageCard({ src, entry }: { src: string; entry: ImageEntry }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure>
      {failed ? (
        <p>Prévia indisponível. Consulte o documento original.</p>
      ) : (
        <img loading="lazy" src={src} alt={labels[entry.kind]} onError={() => setFailed(true)} />
      )}
      <figcaption>
        {labels[entry.kind]}
        {entry.width && entry.height ? ` · ${entry.width} × ${entry.height}` : ""}
      </figcaption>
      {!failed && (
        <a href={src + "?download=1"} download>
          Baixar imagem
        </a>
      )}
    </figure>
  );
}
