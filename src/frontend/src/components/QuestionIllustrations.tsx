import { useState } from "react";
import { illustrationUrl, type QuestionIllustration } from "../utils/question-illustrations.js";

function Illustration({ url, page, imageClassName }: { url: string; page: number; imageClassName?: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <p>Ilustração indisponível. Consulte o documento de origem.</p>
  ) : (
    <img className={imageClassName} src={url} alt={`Elemento visual vinculado, página ${page}`}
      loading="lazy" onError={() => setFailed(true)} />
  );
}

export function QuestionIllustrations({ figures, imageClassName }: {
  figures: readonly QuestionIllustration[];
  imageClassName?: string;
}) {
  if (!figures.length) return null;
  return (
    <div className="question-illustrations">
      {figures.map((figure, index) => {
        const url = illustrationUrl(figure);
        return <Illustration key={`${url}-${index}`} url={url} page={figure.page} imageClassName={imageClassName} />;
      })}
    </div>
  );
}
