import { Extractions } from "../pages/Extractions.js";
import type { AssessmentInput } from "../types/assessment.js";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { App } from "../pages/App.js";
import { QuestionBank } from "../pages/QuestionBank.js";
import { Assessments } from "../pages/Assessments.js";
import { SiteHeader, type PreviewMode, type WorkspaceView } from "./SiteHeader.js";

function currentView(): WorkspaceView {
  const query = new URLSearchParams(window.location.search);
  return query.has("extractions")
    ? "extractions"
    : query.has("assessments")
      ? "assessments"
      : query.has("bank")
        ? "bank"
        : "upload";
}

/** Keep the upload/review mounted while navigating so files, requests and edits survive. */
export function Workspace() {
  const [displayMode, setDisplayMode] = useState<PreviewMode>("full");
  const [view, setView] = useState(currentView);
  const previousView = useRef(view);
  const [draftAssessment, setDraftAssessment] = useState<AssessmentInput | null>(null);
  const [reviewId, setReviewId] = useState<string | undefined>(
    () => new URLSearchParams(window.location.search).get("review") ?? undefined,
  );
  useEffect(() => {
    if (view === "assessments") document.title = "Avaliações e dashboards | Mentary";
    else if (view === "extractions") document.title = "Extrações e lixeira | Mentary";
    else if (view === "bank") document.title = "Banco de questões | Mentary";
    else {
      const current = new URLSearchParams(window.location.search);
      const question = current.get("review") === reviewId ? current.get("question") : null;
      const params = new URLSearchParams();
      if (reviewId) params.set("review", reviewId);
      if (question) params.set("question", question);
      window.history.replaceState(null, "", params.size ? `/?${params}` : "/");
    }
  }, [view, reviewId]);
  useEffect(() => {
    if (view === previousView.current) return;
    previousView.current = view;
    window.scrollTo(0, 0);
    const content = document.getElementById("main-content");
    if (content && !content.contains(document.activeElement)) content.focus({ preventScroll: true });
  }, [view]);
  useEffect(() => {
    const update = () => {
      setView(currentView());
    };
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  function navigate(event: MouseEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const anchor = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (!anchor || anchor.target || anchor.hasAttribute("download")) return;
    const href = anchor.getAttribute("href");
    if (
      href !== "/" &&
      href !== "/?bank=1" &&
      href !== "/?assessments=1" &&
      href !== "/?extractions=1"
    )
      return;
    event.preventDefault();
    const destination =
      href === "/" && reviewId ? `/?review=${encodeURIComponent(reviewId)}` : href;
    window.history.pushState(null, "", destination);
    setView(currentView());
  }
  return (
    <div
      className={`demo-preview${displayMode === "mobile" ? " demo-preview--mobile" : ""}`}
      onClick={navigate}
    >
      <SiteHeader active={view} preview={displayMode} onPreviewChange={setDisplayMode} />
      <div className="workspace-body">
        <div className="workspace-view" hidden={view !== "upload"}>
          <App active={view === "upload"} onReviewChange={setReviewId} />
        </div>
        {view === "extractions" && (
          <div key="extractions" className="workspace-view">
            <Extractions />
          </div>
        )}
        {view === "bank" && (
          <div key="bank" className="workspace-view">
            <QuestionBank
              onCreateAssessment={(input) => {
                setDraftAssessment(input);
                window.history.pushState(null, "", "/?assessments=1");
                setView("assessments");
              }}
            />
          </div>
        )}
        {view === "assessments" && (
          <div key="assessments" className="workspace-view">
            <Assessments
              initialDraft={draftAssessment}
              onDraftConsumed={() => setDraftAssessment(null)}
            />
          </div>
        )}
      </div>
      <footer className="workspace-footer">
        <a href="https://mentary.com.br/">Site da Mentary <span aria-hidden="true">↗</span></a>
      </footer>
    </div>
  );
}
