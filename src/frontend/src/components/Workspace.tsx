import { useEffect, type ReactNode } from "react";
import { App } from "../pages/App.js";
import { Assessments } from "../pages/Assessments.js";
import { Schools } from "../pages/Schools.js";
import { Extractions } from "../pages/Extractions.js";
import { Dashboard } from "../pages/Dashboard.js";
import { LearningGaps, Performance } from "../pages/Performance.js";
import { QuestionBank } from "../pages/QuestionBank.js";
import { RecoveryPlans } from "../pages/RecoveryPlans.js";
import { StudentPractice } from "../pages/StudentPractice.js";
import { EmptyState } from "./ui.js";
import { Layout } from "./Layout.js";
import { Link, navigate, useLocation } from "../lib/router.js";

const titles: Record<string, string> = {
  "/": "Dashboard",
  "/extrator": "Extrator de questões",
  "/revisao": "Revisão de questões",
  "/banco": "Banco de questões",
  "/extracoes": "Revisão de questões",
  "/avaliacoes": "Avaliações",
  "/escolas": "Escolas",
  "/turmas": "Escolas",
  "/desempenho": "Desempenho",
  "/lacunas": "Lacunas de aprendizagem",
  "/planos": "Planos de recomposição",
  "/praticar": "Responder avaliação",
};

const pages: Record<string, () => ReactNode> = {
  "/": () => <Dashboard />,
  "/banco": () => <QuestionBank />,
  "/avaliacoes": () => <Assessments />,
  "/escolas": () => <Schools />,
  "/turmas": () => <Schools />,
  "/desempenho": () => <Performance />,
  "/lacunas": () => <LearningGaps />,
  "/planos": () => <RecoveryPlans />,
  "/praticar": () => <StudentPractice />,
};

/** Legacy query-string URLs (?bank, ?assessments, ?review) keep working. */
function redirectLegacy(path: string, search: URLSearchParams): boolean {
  // "Extrações e lixeira" virou parte da revisão de questões.
  if (path === "/extracoes") {
    const query = search.toString();
    navigate(`/revisao${query ? `?${query}` : ""}`, { replace: true });
    return true;
  }
  if (path !== "/") return false;
  const review = search.get("review");
  if (review) navigate(`/revisao?review=${encodeURIComponent(review)}`, { replace: true });
  else if (search.has("bank")) navigate("/banco", { replace: true });
  else if (search.has("assessments")) navigate("/avaliacoes", { replace: true });
  else return false;
  return true;
}

export function Workspace() {
  const { path: rawPath, search } = useLocation();
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
  const reviewId = search.get("review") ?? undefined;
  const legacy = path === "/extracoes" || (path === "/" && (search.has("review") || search.has("bank") || search.has("assessments")));

  useEffect(() => {
    redirectLegacy(path, search);
  }, [path, search]);

  const title = titles[path] ?? "Página não encontrada";
  useEffect(() => {
    // Com o extrator ativo (upload ou uma revisão aberta), o próprio App define o título.
    if (path !== "/extrator" && !(path === "/revisao" && reviewId)) document.title = `${title} | Mentary`;
  }, [path, title, reviewId]);

  const extractorMode = path === "/extrator" ? "upload" : path === "/revisao" && reviewId ? "review" : null;
  const page = pages[path];

  return (
    <Layout path={path} title={title} student={path === "/praticar"}>
      {/* The extractor stays mounted so an upload in progress and unsaved edits survive navigation. */}
      <div hidden={!extractorMode}>
        <App
          active={Boolean(extractorMode)}
          mode={extractorMode ?? "upload"}
          reviewId={reviewId}
          onExtracted={(id) => id && navigate(`/revisao?review=${encodeURIComponent(id)}`)}
        />
      </div>
      {path === "/revisao" && !reviewId && <Extractions />}
      {!extractorMode && path !== "/revisao" && !legacy && (page ? page() : (
        <EmptyState icon="info" title="Página não encontrada" action={<Link to="/" className="button button--primary">Voltar ao dashboard</Link>}>
          O endereço acessado não existe.
        </EmptyState>
      ))}
    </Layout>
  );
}
