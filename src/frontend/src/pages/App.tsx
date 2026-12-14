import { ExtractedImages } from "../components/ExtractedImages.js";
import { DeleteExtractionDialog } from "../components/DeleteExtractionDialog.js";
import { ReviewChecklist, ReviewConflict } from "../components/ReviewAssistance.js";
import type { BnccSkillEditorHandle } from "../components/BnccSkills.js";
import { useQuestionStructure } from "../hooks/useQuestionStructure.js";
import { notifyQuestionBankChanged } from "../utils/bank-updates.js";
import { rebaseDraftAfterStructure } from "../utils/review-draft.js";
import { releaseSuggestions, SCHOOL_YEARS } from "../utils/school-years.js";
import { classificationProgress, CLASSIFICATION_VERSION, shouldRestartClassification } from "../utils/classification-progress.js";
import type { Question, ReviewUpdate, UploadResult, Feedback, PedagogicalJob } from "../types/review.js";
import { clearSavedDraft, createQuestionDraft, draftStorageKey, serializeReviewDraft, parseReviewDraft, recoverableDrafts, type SavedReviewDraft } from "../utils/review-draft.js";
import { PedagogyFields } from "../components/PedagogyFields.js";
import { PageHeader } from "../components/ui.js";
import { Icon } from "../components/Icon.js";
import { Link, navigate } from "../lib/router.js";
import { recordDocument, useDocumentHistory } from "../lib/document-history.js";
import { VisualSourceEditor } from "../components/VisualSourceEditor.js";
import { QuestionIllustrations } from "../components/QuestionIllustrations.js";
import { questionIllustrations } from "../utils/question-illustrations.js";
import { SourceViewer } from "../components/SourceViewer.js";
import { fillEmptyPedagogy } from "../utils/pedagogy-filling.js";
import { QuestionContentEditor } from "../components/QuestionContentEditor.js";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { getMissingAnswerMessage, getResponseTypeLabel } from "../utils/question-presentation.js";
import { readApiResponse } from "../utils/api-response.js";
import { plural } from "../utils/plural.js";

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const supportedFormats = {
  ".pdf": {
    mime: "application/pdf",
    signature: [0x25, 0x50, 0x44, 0x46, 0x2d],
  },
  ".png": {
    mime: "image/png",
    signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  },
  ".jpg": { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
  ".jpeg": { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
} as const;

function isMobilePhone(): boolean {
  if (typeof navigator === "undefined") return false;
  const userAgentData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (userAgentData?.mobile === true) return true;
  if (/Android.*Mobile|iPhone|iPod|Windows Phone|Mobile/i.test(navigator.userAgent)) return true;
  if (typeof window === "undefined") return false;
  const smallTouchScreen = navigator.maxTouchPoints > 0
    && window.matchMedia("(pointer: coarse)").matches
    && Math.min(window.screen.width, window.screen.height) <= 600;
  return userAgentData?.mobile !== false && smallTouchScreen;
}

/** Checks the file's extension, browser MIME type, size, and real file signature before upload. */
async function validateFile(file: File): Promise<void> {
  const extension = `.${file.name.split(".").pop()?.toLowerCase() ?? ""}`;
  const format = supportedFormats[extension as keyof typeof supportedFormats];
  if (!format || file.type !== format.mime) {
    throw new Error("Formato não suportado. Escolha um arquivo PDF, PNG, JPG ou JPEG.");
  }
  if (file.size > MAX_FILE_SIZE) throw new Error("O arquivo excede o limite de 20 MB.");

  const bytes = new Uint8Array(await file.slice(0, extension === ".pdf" ? 1024 : 8).arrayBuffer());
  const hasSignature =
    extension === ".pdf"
      ? bytes.some((_, index) => format.signature.every((byte, offset) => bytes[index + offset] === byte))
      : format.signature.every((byte, index) => bytes[index] === byte);
  if (!hasSignature) throw new Error("O conteúdo do arquivo não corresponde à extensão informada.");
}

function errorMessage(error: unknown): string {
  if (error instanceof TypeError) {
    return "Falha de conexão. Verifique se o servidor está ativo e tente novamente.";
  }
  return error instanceof Error ? error.message : "Falha no envio. Tente novamente.";
}

type AppProps = {
  active?: boolean;
  /** "upload" shows the extractor; "review" shows the review of `reviewId`. */
  mode?: "upload" | "review";
  reviewId?: string;
  onExtracted?: (documentId: string | undefined) => void;
};

function App({ active = true, mode = "upload", reviewId, onExtracted }: AppProps) {
  const history = useDocumentHistory();
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [mobilePhone] = useState(isMobilePhone);
  const uploadCancellation = useRef<AbortController | null>(null);
  useEffect(() => () => uploadCancellation.current?.abort(), []);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  useEffect(() => {
    if (result?.origin.id) recordDocument(result);
  }, [result]);
  useEffect(() => {
    if (active) document.title = mode === "review" ? "Revisão de questões | Mentary" : "Extrator de questões | Mentary";
  }, [active, mode]);
  const [selectedQuestion, setSelectedQuestion] = useState(0);
  useEffect(() => setFeedback(null), [selectedQuestion]);
  useEffect(() => setSelectedQuestion(0), [result?.origin.id]);
  // Atalhos da revisão: Ctrl/⌘+S salva a questão aberta; Alt+PgDn/PgUp troca de questão.
  const shortcuts = useRef<(event: KeyboardEvent) => void>(() => {});
  shortcuts.current = (event) => {
    if (!active || mode !== "review" || !result?.questions.length || document.querySelector("dialog[open]")) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      const question = result.questions[selectedQuestion];
      if (question) void saveQuestion(question);
    } else if (event.altKey && !event.ctrlKey && !event.metaKey && (event.key === "PageDown" || event.key === "PageUp")) {
      event.preventDefault();
      const last = result.questions.length - 1;
      setSelectedQuestion((n) => Math.min(Math.max(n + (event.key === "PageDown" ? 1 : -1), 0), last));
    }
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcuts.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  const [busy, setBusy] = useState(false);
  const [showProcessingHint, setShowProcessingHint] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, ReviewUpdate>>({});
  const [keepDrafts, setKeepDrafts] = useState(false);
  const [savedDraft, setSavedDraft] = useState<SavedReviewDraft | null>(null);
  const [draftWarning, setDraftWarning] = useState("");
  const draftDocument = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = result?.origin.id;
    if (!id || draftDocument.current === id) return;
    draftDocument.current = id;
    setKeepDrafts(false);
    setQuestionDrafts({});
    try {
      const saved = parseReviewDraft(localStorage.getItem(draftStorageKey(id)), id);
      setSavedDraft(saved);
      if (!saved) localStorage.removeItem(draftStorageKey(id));
    } catch { setDraftWarning("O navegador não permitiu consultar rascunhos locais."); }
  }, [result?.origin.id]);
  useEffect(() => {
    const id = result?.origin.id;
    if (!id || !keepDrafts || savedDraft) return;
    try {
      const content = serializeReviewDraft(id, questionDrafts);
      if (content.length > 1000000) throw new Error("Limite local excedido");
      if (Object.keys(questionDrafts).length) localStorage.setItem(draftStorageKey(id), content);
      else localStorage.removeItem(draftStorageKey(id));
    } catch { setDraftWarning("Não foi possível guardar o rascunho neste navegador. Salve a revisão no servidor."); }
  }, [questionDrafts, keepDrafts, savedDraft, result?.origin.id]);
  const [savingQuestion, setSavingQuestion] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Question | null>(null);
  useEffect(() => setConflict(null), [result?.origin.id]);
  const [showImages, setShowImages] = useState(false);
  useEffect(() => setShowImages(false), [result?.origin.id]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletionError, setDeletionError] = useState("");
  const [removedExtraction, setRemovedExtraction] = useState<{ id: string; fileName: string } | null>(null);
  const bnccEditor = useRef<BnccSkillEditorHandle>(null);
  const { structure } = useQuestionStructure(result?.origin.id, result?.structureProgress);
  useEffect(() => {
    if (!result || !structure?.changes.length || savingQuestion || deleting) return;
    const changes = new Map(structure.changes.map(change => [change.question.id, change]));
    const originals = result.questions.filter(question => (
      question.id !== conflict?.id && question.revision &&
      changes.get(question.id)?.beforeRevision === question.revision
    ));
    const existingIds = new Set(result.questions.map(question => question.id));
    const recovered = structure.changes.filter(change => !change.beforeRevision && !existingIds.has(change.question.id));
    if (!originals.length && !recovered.length) return;
    const updates = new Map(originals.map(question => [question.id, changes.get(question.id)!.question]));
    const rebaseDrafts = (drafts: Record<string, ReviewUpdate>) => {
      let next = drafts;
      for (const question of originals) {
        const draft = drafts[question.id];
        if (!draft) continue;
        const rebased = rebaseDraftAfterStructure(draft, question, updates.get(question.id)!);
        if (rebased !== draft) next = { ...next, [question.id]: rebased };
      }
      return next;
    };
    setQuestionDrafts(rebaseDrafts);
    setSavedDraft(current => {
      if (!current || current.documentId !== result.origin.id) return current;
      const drafts = rebaseDrafts(current.drafts);
      return drafts === current.drafts ? current : { ...current, drafts };
    });
    setResult(current => {
      if (!current || current.origin.id !== result.origin.id) return current;
      const questions = current.questions.map(question => (
        question.revision === changes.get(question.id)?.beforeRevision
          ? updates.get(question.id) ?? question
          : question
      ));
      const knownIds = new Set(questions.map(question => question.id));
      for (const { question } of recovered) {
        if (knownIds.has(question.id)) continue;
        knownIds.add(question.id);
        questions.push(question);
      }
      if (questions.length > current.questions.length) {
        const unknown = Number.MAX_SAFE_INTEGER;
        questions.sort((a, b) =>
          ((a.pageStart ?? unknown) - (b.pageStart ?? unknown)) || ((a.number ?? unknown) - (b.number ?? unknown)),
        );
        return { ...current, status: "pending_review", questionCount: questions.length, questions };
      }
      return questions.some((question, i) => question !== current.questions[i]) ? { ...current, questions } : current;
    });
  }, [result, structure, savingQuestion, deleting, conflict?.id]);

  const [classification, setClassification] = useState<PedagogicalJob | null>(null);
  const [analysisAttempt, setAnalysisAttempt] = useState(0);
  // undefined mantém a série já usada no servidor.
  const [examGrade, setExamGrade] = useState<string>();
  useEffect(() => setExamGrade(undefined), [result?.origin.id]);
  const appliedClassifications = useRef(new Set<string>());
  useEffect(() => {
    if (!result || !classification || classification.version !== CLASSIFICATION_VERSION) return;
    // Sem a lista por questão (API antiga), uma alteração invalida a análise inteira.
    if (classification.stale && !classification.staleQuestionIds) return;
    const outdated = new Set(classification.staleQuestionIds ?? []);
    const pending = classification.suggestions.filter(
      (s) =>
        !outdated.has(s.questionId) &&
        !appliedClassifications.current.has(
          `${result.origin.id}:${classification.sourceHash}:${s.questionId}`,
        ),
    );
    if (!pending.length) return;
    pending.forEach((s) =>
      appliedClassifications.current.add(`${result.origin.id}:${classification.sourceHash}:${s.questionId}`),
    );
    setQuestionDrafts((current) => {
      const next = { ...current };
      for (const suggestion of pending) {
        const question = result.questions.find((q) => q.id === suggestion.questionId);
        if (!question) continue;
        const draft = current[question.id] ?? createQuestionDraft(question);
        if (
          draft.prompt !== (question.prompt ?? question.text) ||
          JSON.stringify(draft.alternatives) !== JSON.stringify(question.alternatives ?? []) ||
          draft.pedagogy.grade !== question.pedagogy?.grade ||
          draft.pedagogy.discipline !== question.pedagogy?.discipline
        )
          continue;
        next[question.id] = {
          ...draft,
          pedagogy: fillEmptyPedagogy(draft.pedagogy, suggestion),
        };
      }
      return next;
    });
  }, [classification, result]);

  useEffect(() => {
    const id = result?.origin.id;
    setClassification(null);
    if (!id || result?.questionCount === 0 || result?.questions.length === 0) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const url = `/documents/${encodeURIComponent(id)}/classification`;
    // Só o primeiro POST de um clique em "Classificar novamente" força uma nova análise.
    let force = analysisAttempt > 0;
    let active = false;
    let failures = 0;
    const poll = async (start = false): Promise<void> => {
      try {
        const forced = start && force;
        if (forced) force = false;
        const response = await fetch(url, {
          method: start ? "POST" : "GET",
          signal: controller.signal,
          ...(forced
            ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ force: true, grade: examGrade }) }
            : {}),
        });
        if (!start && response.status === 404) {
          await poll(true);
          return;
        }
        // A organização das questões ainda usa o Ollama: espera ela terminar e tenta de novo.
        if (start && response.status === 409) {
          if (forced) force = true;
          if (controller.signal.aborted) return;
          setClassification((current) => ({ ...current, status: "queued", suggestions: current?.suggestions ?? [] }));
          timer = setTimeout(() => void poll(true), 3000);
          return;
        }
        const payload = await readApiResponse<PedagogicalJob>(response);
        if (!start && shouldRestartClassification(payload)) {
          await poll(true);
          return;
        }
        if (controller.signal.aborted) return;
        setClassification(payload);
        failures = 0;
        active = ["queued", "running"].includes(payload.status);
        if (active) timer = setTimeout(() => void poll(), 2000);
      } catch (e) {
        if (controller.signal.aborted) return;
        // A análise continua no servidor; uma falha passageira (API reiniciando) não a interrompe.
        if (active && ++failures <= 30) {
          timer = setTimeout(() => void poll(), 3000);
          return;
        }
        setClassification((current) => ({
          ...current,
          status: "failed",
          suggestions: current?.suggestions ?? [],
          error: errorMessage(e),
        }));
      }
    };
    void poll(analysisAttempt > 0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [result?.origin.id, analysisAttempt]);

  const [loadingReview, setLoadingReview] = useState(false);
  useEffect(() => {
    if (!reviewId || reviewId === result?.origin.id) return;
    let cancelled = false;
    setLoadingReview(true);
    setResult(null);
    void fetch(`/documents/${encodeURIComponent(reviewId)}/review`)
      .then(async (response) => {
        const payload = await readApiResponse<UploadResult & { sourceText?: string }>(response);

        if (!cancelled) {
          setResult({
            ...payload,
            questionCount: payload.questions.length,
            text: payload.sourceText ?? "",
            reviewUrl: `/documents/${encodeURIComponent(reviewId)}/review`,

          });
          setFeedback(null);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setFeedback({ message: errorMessage(error), kind: "error" });
      })
      .finally(() => {
        if (!cancelled) setLoadingReview(false);
      });
    return () => {
      cancelled = true;
    };
    // result is intentionally omitted: only a new reviewId triggers a reload.
  }, [reviewId]);

  async function chooseFile(file: File | undefined): Promise<void> {
    setFeedback(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }

    try {
      await validateFile(file);
      setSelectedFile(file);
    } catch (error) {
      setSelectedFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setFeedback({ message: errorMessage(error), kind: "error" });
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    void chooseFile(file);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setDragging(false);
    void chooseFile(event.dataTransfer.files[0]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!selectedFile || busy) return;

    setBusy(true);
    setShowProcessingHint(false);
    setFeedback(null);
    const processingHintTimer = window.setTimeout(() => setShowProcessingHint(true), 5000);
    const cancellation = new AbortController();
    uploadCancellation.current = cancellation;
    try {
      const body = new FormData();
      body.append("document", selectedFile);
      const response = await fetch("/documents", {
        method: "POST",
        body,
        signal: cancellation.signal,
      });
      const payload = await readApiResponse<UploadResult>(response);

      cancellation.signal.throwIfAborted();
      setResult(payload);
      setFeedback({
        message: `${payload.message} Origem registrada: ${payload.origin.fileName}.`,
        kind: payload.questionCount > 0 ? "success" : "warning",
      });
      setSelectedFile(null);
      if (fileInput.current) fileInput.current.value = "";
      if (payload.questions.length > 0) onExtracted?.(payload.origin.id);
    } catch (error) {
      setFeedback({
        message: cancellation.signal.aborted ? "Envio e processamento cancelados." : errorMessage(error),
        kind: cancellation.signal.aborted ? "warning" : "error",
      });
    } finally {
      uploadCancellation.current = null;
      window.clearTimeout(processingHintTimer);
      setBusy(false);
      setShowProcessingHint(false);
    }
  }

  /** "edited": o revisor mudou algo; "ai": só a classificação automática preencheu campos; null: igual ao salvo. */
  function draftKind(question: Question): "ai" | "edited" | null {
    const draft = questionDrafts[question.id];
    if (!draft) return null;
    const base = createQuestionDraft(question);
    if (JSON.stringify(draft) === JSON.stringify(base)) return null;
    const fromAi = [...appliedClassifications.current].some((key) => key.endsWith(`:${question.id}`));
    return fromAi && JSON.stringify({ ...draft, pedagogy: base.pedagogy }) === JSON.stringify(base) ? "ai" : "edited";
  }

  function questionDraft(question: Question): ReviewUpdate {
    return questionDrafts[question.id] ?? createQuestionDraft(question);
  }

  async function saveQuestion(question: Question, status?: Question["status"]): Promise<void> {
    if (!result || savingQuestion || deleting || busy) return;
    const pendingSkills = bnccEditor.current?.commitPendingCodes();
    if (pendingSkills === null) return;
    const base = questionDraft(question);
    const draft = pendingSkills ? { ...base, pedagogy: { ...base.pedagogy, bnccSkills: pendingSkills } } : base;
    setSavingQuestion(question.id);
    try {
      const response = await fetch(`${result.reviewUrl}/questions/${encodeURIComponent(question.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...draft,
          ...(status ? { status } : {}),
        }),
      });
      if (response.status === 409) {
        const current = await fetch(result.reviewUrl).then((res) => readApiResponse<UploadResult>(res));
        const remote = current.questions.find((item) => item.id === question.id);
        if (remote) setConflict(remote);
      }
      const payload = await readApiResponse<{
        questions?: Question[];
        publishedQuestionIds?: string[];
      }>(response);

      notifyQuestionBankChanged();
      const classified = classification?.suggestions.find((s) => s.questionId === question.id);
      if (
        draft.prompt !== (question.prompt ?? question.text) ||
        JSON.stringify(draft.alternatives) !== JSON.stringify(question.alternatives ?? []) ||
        (draft.pedagogy.grade !== question.pedagogy?.grade && draft.pedagogy.grade !== classified?.grade) ||
        (draft.pedagogy.discipline !== question.pedagogy?.discipline &&
          draft.pedagogy.discipline !== classified?.discipline)
      ) {
        setClassification((current) => (current ? { ...current, stale: true } : current));
      }
      if (payload.questions)
        setResult((current) =>
          current
            ? {
                ...current,
                questions: payload.questions!,
                publishedQuestionIds: payload.publishedQuestionIds,
              }
            : current,
        );
      setQuestionDrafts((current) => {
        const remaining = clearSavedDraft(current, question.id, draft);
        const revision = payload.questions?.find(item => item.id === question.id)?.revision;
        return remaining[question.id] && revision ? { ...remaining, [question.id]: { ...remaining[question.id]!, expectedRevision: revision } } : remaining;
      });
      setFeedback({
        message:
          status === "approved"
            ? payload.publishedQuestionIds?.includes(question.id)
              ? "Questão aprovada e publicada no banco."
              : "Questão aprovada e salva."
            : status === "rejected"
              ? "Questão rejeitada e salva."
              : status === "pending_review"
                ? "Questão mantida em revisão."
                : "Alterações da questão salvas.",
        kind: "success",
      });
    } catch (error) {
      setFeedback({ message: errorMessage(error), kind: "error" });
    } finally {
      setSavingQuestion(null);
    }
  }

  async function deleteExtraction() {
    if (!result?.origin.id || deleting || savingQuestion || busy) return;
    const { id, fileName } = result.origin;
    setDeleting(true);
    setDeletionError("");
    try {
      const response = await fetch(`/documents/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevisions: result.questions.map(({ id, revision }) => ({ id, revision })) }),
      });
      await readApiResponse(response);
      setRemovedExtraction({ id, fileName });
      setConfirmDelete(false);
      setResult(null);
      setQuestionDrafts({});
      setSelectedFile(null);
      setClassification(null);
      navigate("/extrator", { replace: true });
      notifyQuestionBankChanged();
      try { localStorage.removeItem(draftStorageKey(id)); } catch {}
      setFeedback(null);
    } catch (error) {
      setDeletionError(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  }

  async function undoDeletion() {
    if (!removedExtraction || deleting || busy) return;
    setDeleting(true);
    setFeedback(null);
    const documentUrl = `/documents/${encodeURIComponent(removedExtraction.id)}`;
    const reviewUrl = `${documentUrl}/review`;
    try {
      await fetch(`${documentUrl}/restore`, { method: "POST" }).then(readApiResponse);
      const response = await fetch(reviewUrl);
      const payload = await readApiResponse<UploadResult & { sourceText?: string }>(response);
      setResult({ ...payload, text: payload.sourceText ?? payload.text, questionCount: payload.questions.length, reviewUrl });
      setRemovedExtraction(null);
      navigate(`/revisao?review=${encodeURIComponent(payload.origin.id ?? "")}`);
      setFeedback({ kind: "success", message: "Extração restaurada." });
      notifyQuestionBankChanged();
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      setDeleting(false);
    }
  }
  const progress = classificationProgress(classification, result?.questions.length ?? 0);

  return (
    <div className={`extractor extractor--${mode}`}>
      {mode === "upload" && (
        <PageHeader
          eyebrow="Gestão pedagógica"
          title="Extrator de questões"
          description="Importe provas, listas e atividades. As questões são separadas e seguem para revisão antes de entrar no banco."
        />
      )}
      {!result && removedExtraction && (
        <section className="extraction-undo upload-notice">
          <div role="status"><strong>Extração excluída</strong><p>{removedExtraction.fileName} · As questões publicadas continuam no banco.</p></div>
          <button type="button" disabled={deleting || busy} onClick={() => void undoDeletion()}>{deleting ? "Restaurando…" : "Desfazer exclusão"}</button>
        </section>
      )}
      {result && confirmDelete && <DeleteExtractionDialog fileName={result.origin.fileName} busy={deleting} error={deletionError} onCancel={() => setConfirmDelete(false)} onConfirm={() => void deleteExtraction()} />}
      {mode === "review" && !result && (
        <div className="review-empty">
          {loadingReview ? (
            <p className="muted" role="status">Carregando revisão do documento…</p>
          ) : feedback ? (
            <div className={`feedback ${feedback.kind}`} role="alert">{feedback.message}</div>
          ) : null}
        </div>
      )}
      {mode === "review" && result && <section className="draft-recovery" aria-label="Rascunhos da revisão">
        <label><input type="checkbox" checked={keepDrafts} onChange={event => {
          setKeepDrafts(event.currentTarget.checked);
          if (!event.currentTarget.checked && result.origin.id) {
            try { localStorage.removeItem(draftStorageKey(result.origin.id)); setSavedDraft(null); }
            catch { setDraftWarning("Não foi possível remover o rascunho local."); }
          }
        }} /> Guardar rascunhos neste navegador por até 7 dias</label>
        <p>Use em um dispositivo pessoal. A aprovação só acontece ao salvar no servidor.</p>
        {savedDraft && <div role="status">
          <p>Existe um rascunho recuperável. Apenas questões cuja versão não mudou serão restauradas.</p>
          <button type="button" disabled={!Object.keys(recoverableDrafts(savedDraft, result.questions)).length} onClick={() => {
            setQuestionDrafts(recoverableDrafts(savedDraft, result.questions)); setKeepDrafts(true); setSavedDraft(null);
          }}>Recuperar rascunho compatível</button>
          <button type="button" onClick={() => {
            const url = URL.createObjectURL(new Blob([JSON.stringify(savedDraft, null, 2)], { type: "application/json" }));
            const link = document.createElement("a"); link.href = url; link.download = "rascunho-revisao.json"; link.click(); URL.revokeObjectURL(url);
          }}>Baixar rascunho para conciliar</button>
          <button type="button" onClick={() => {
            try { localStorage.removeItem(draftStorageKey(savedDraft.documentId)); setSavedDraft(null); }
            catch { setDraftWarning("Não foi possível descartar o rascunho."); }
          }}>Descartar rascunho</button>
        </div>}
        {draftWarning && <p role="alert">{draftWarning}</p>}
      </section>}

      <div className={`extractor-layout extractor-layout--${mode}`}>
        <section
          className="upload-card"
          aria-labelledby="upload-title"
          hidden={mode !== "upload"}
        >
          <div className="card-heading">
            <div className="card-icon" aria-hidden="true">
              <span>↑</span>
            </div>
            <div>
              <p className="card-kicker">NOVO MATERIAL</p>
              <h2 id="upload-title">Enviar documento</h2>
            </div>
          </div>
          <p className="card-intro">Selecione uma prova ou atividade para começar.</p>

          <form onSubmit={handleSubmit}>
            <label
              className={`drop-area${dragging ? " is-dragging" : ""}`}
              htmlFor="document-file"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <span className="file-icon" aria-hidden="true">
                ↑
              </span>
              <span className="drop-title">
                {selectedFile ? "Arquivo selecionado" : "Escolha um arquivo"}
              </span>
              <span className="drop-subtitle">ou clique aqui para procurar no dispositivo</span>
              <input
                ref={fileInput}
                id="document-file"
                name="document"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                onChange={handleFileChange}
              />
            </label>

            {mobilePhone && (
              <div className="mobile-camera-option">
                <input
                  ref={cameraInput}
                  className="camera-file-input"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  aria-hidden="true"
                  tabIndex={-1}
                  onChange={handleFileChange}
                />
                <div className="mobile-camera-copy">
                  <span className="mobile-camera-icon" aria-hidden="true">
                    <Icon name="camera" size={20} />
                  </span>
                  <div>
                    <strong>Prefere usar a câmera?</strong>
                    <p>Fotografe a página da questão. A imagem será enviada para extração e revisão.</p>
                  </div>
                </div>
                <button
                  className="camera-capture-button"
                  type="button"
                  disabled={busy}
                  onClick={() => cameraInput.current?.click()}
                >
                  <Icon name="camera" size={18} />
                  Tirar foto da página
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            )}

            {selectedFile && (
              <div className="file-details" role="status">
                {selectedFile.name} · {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
              </div>
            )}
            <button className="submit-button" type="submit" disabled={!selectedFile || busy}>
              {busy ? "Enviando e processando…" : selectedFile?.type.startsWith("image/") ? "Extrair imagem" : "Enviar material"}
              {!busy && <span aria-hidden="true">→</span>}
            </button>
            {busy && (
              <button
                className="cancel-upload-button"
                type="button"
                onClick={() => uploadCancellation.current?.abort()}
              >
                Cancelar envio e processamento
              </button>
            )}
            {busy && showProcessingHint && (
              <p className="processing-hint" role="status" aria-live="polite">
                Ainda estamos lendo o documento. Arquivos escaneados podem demorar mais. Você pode cancelar o
                processamento a qualquer momento.
              </p>
            )}
          </form>

          {mode === "upload" && feedback && (
            <div className={`feedback ${feedback.kind}`} role="status" aria-live="polite">
              {feedback.message}
              {result && result.questions.length > 0 && result.origin.id && (
                <>
                  {" "}
                  <Link to={`/revisao?review=${encodeURIComponent(result.origin.id)}`}>Abrir revisão</Link>
                </>
              )}
            </div>
          )}
          {mode === "upload" && result && result.questions.length === 0 && result.text && (
            <details className="source-preview">
              <summary>Consultar texto extraído do documento</summary>
              <pre>{result.text}</pre>
            </details>
          )}
          <p className="privacy-note">
            <Icon name="check" size={14} /> Nenhuma questão é aprovada automaticamente.
          </p>
        </section>

        {mode === "upload" && (
          <aside className="history-card" aria-labelledby="history-title">
            <div className="history-card__header">
              <h2 id="history-title">Documentos importados</h2>
              <span className="muted">Neste navegador</span>
            </div>
            {history.length === 0 ? (
              <p className="muted">Nenhum documento importado ainda. Os envios feitos aqui aparecerão nesta lista.</p>
            ) : (
              <ul className="history-list">
                {history.slice(0, 8).map((entry) => (
                  <li key={entry.id}>
                    <Link to={`/revisao?review=${encodeURIComponent(entry.id)}`} className="history-item">
                      <span className="history-item__icon"><Icon name="file" size={16} /></span>
                      <span className="history-item__body">
                        <strong title={entry.fileName}>{entry.fileName}</strong>
                        <span>
                          {plural(entry.questionCount, "questão", "questões")} · {entry.pages} pág.
                        </span>
                      </span>
                      {entry.pending > 0 ? (
                        <span className="badge badge--warning">{plural(entry.pending, "pendente", "pendentes")}</span>
                      ) : entry.questionCount > 0 ? (
                        <span className="badge badge--success">Revisado</span>
                      ) : (
                        <span className="badge badge--neutral">Sem questões</span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}

        {mode === "review" && result && (
          <section className="review-panel" aria-labelledby="review-title">
            <div className="review-heading">
              <div>
                <p className="card-kicker">Revisão de questões</p>
                <h1 id="review-title">{result.origin.fileName}</h1>
                <div className="review-progress">
                  <span>{result.questions.filter((q) => q.status === "approved").length} aprovadas</span>
                  <span>
                    {result.questions.filter((q) => q.status === "pending_review").length} em revisão
                  </span>
                  <span>{result.questions.filter((q) => q.status === "rejected").length} rejeitadas</span>
                </div>
                <Link to="/extrator" className="new-document-button">
                  Importar outro documento
                </Link>
                <button type="button" className="extraction-delete-button" disabled={busy || !!savingQuestion || deleting} onClick={() => { setDeletionError(""); setConfirmDelete(true); }}>Excluir extração</button>
                <p className="review-summary">
                  {result.questionCount === 0
                    ? "Não encontramos questões neste documento."
                    : `${plural(result.questionCount, "questão encontrada", "questões encontradas")} · ${plural(result.pages, "página", "páginas")}`}
                </p>
              </div>
            </div>

            {feedback && (
              <div className={`feedback ${feedback.kind}`} role="status">
                {feedback.message}
              </div>
            )}
            {result.questions.length > 0 && <ReviewChecklist questions={result.questions} drafts={questionDrafts} selected={selectedQuestion} onSelect={setSelectedQuestion} />}
            {result.questions.length > 0 ? (
              <div className="questions-list">
                <nav className="question-navigation" aria-label="Navegar pelas questões">
                  <button
                    type="button"
                    disabled={selectedQuestion === 0}
                    aria-keyshortcuts="Alt+PageUp"
                    onClick={() => setSelectedQuestion((n) => n - 1)}
                  >
                    Anterior
                  </button>
                  <label>
                    Questão
                    <select
                      value={selectedQuestion}
                      onChange={(event) => setSelectedQuestion(Number(event.currentTarget.value))}
                    >
                      {result.questions.map((q, i) => (
                        <option key={q.id} value={i}>
                          Questão {q.number ?? i + 1} —{" "}
                          {q.status === "approved"
                            ? "Aprovada"
                            : q.status === "rejected"
                              ? "Rejeitada"
                              : "Em revisão"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span>
                    {selectedQuestion + 1} de {result.questions.length}
                  </span>
                  <button
                    type="button"
                    disabled={selectedQuestion === result.questions.length - 1}
                    aria-keyshortcuts="Alt+PageDown"
                    onClick={() => setSelectedQuestion((n) => n + 1)}
                  >
                    Próxima
                  </button>
                </nav>
                <p className="question-navigation__keys">
                  Atalhos: <kbd>Ctrl</kbd>+<kbd>S</kbd> salva · <kbd>Alt</kbd>+<kbd>PgDn</kbd> / <kbd>Alt</kbd>+<kbd>PgUp</kbd> troca de questão
                </p>
                {result.questions
                  .map((question, index) => ({ question, index }))
                  .filter(({ index }) => index === selectedQuestion)
                  .map(({ question, index }) => (
                    <article className="question-item" key={question.id}>
                      {conflict?.id===question.id && <ReviewConflict key={conflict.revision} remote={conflict} local={questionDraft(question)} onResolve={draft=>{
                        const remote=conflict;
                        setResult(current=>current?{...current,questions:current.questions.map(item=>item.id===remote.id?remote:item)}:current);
                        setQuestionDrafts(current=>{const remaining={...current};if(draft)remaining[remote.id]=draft;else delete remaining[remote.id];return remaining;});
                        setConflict(null);setFeedback({kind:"warning",message:draft?"Conciliação preparada. Confira os campos e salve novamente.":"Versão salva carregada."});
                      }}/>}
                      <div className="question-meta">
                        <span className="question-label">Questão {question.number ?? index + 1}</span>
                        {draftKind(question) === "edited" && <span className="unsaved-badge">Alterações não salvas</span>}
                        {draftKind(question) === "ai" && (
                          <span className="unsaved-badge unsaved-badge--ai" title="A IA preencheu a classificação pedagógica. Confira e salve.">Classificação da IA para conferir</span>
                        )}
                        <span className="question-page">
                          {question.pageStart === null
                            ? "Página desconhecida"
                            : question.pageStart === question.pageEnd
                              ? `Página ${question.pageStart}`
                              : `Páginas ${question.pageStart}–${question.pageEnd}`}
                        </span>
                      </div>
                      <div className="review-split">
                      {result.origin.id && (
                        <SourceViewer
                          documentId={result.origin.id}
                          pages={result.pages}
                          pageStart={questionDraft(question).pageStart}
                          pageEnd={questionDraft(question).pageEnd}
                          visualReferences={questionDraft(question).visualReferences}
                          questionLabel={`Questão ${question.number ?? index + 1}`}
                          compact
                        />
                      )}
                      <div className="question-columns">
                        <div className="question-content">
                          {result.origin.id && (
                            <VisualSourceEditor
                              documentId={result.origin.id}
                              pages={result.pages}
                              content={questionDraft(question)}
                              onChange={(change) =>
                                setQuestionDrafts((current) => ({
                                  ...current,
                                  [question.id]: {
                                    ...questionDraft(question),
                                    ...change,
                                  },
                                }))
                              }
                            />
                          )}
                          <span className="question-type">{getResponseTypeLabel()}</span>
                          <section className="question-section">
                            <h3>Enunciado</h3>
                            <p className="question-text">{question.prompt ?? question.text}</p>
                            <QuestionIllustrations
                              figures={questionIllustrations([{ documentId: result.origin.id ?? "", visualReferences: questionDraft(question).visualReferences }])}
                            />
                            {question.missingComponents?.includes("prompt") && (
                              <p className="question-answer-empty">
                                Enunciado não identificado com segurança; revise o texto completo.
                              </p>
                            )}
                          </section>
                          {question.missingComponents?.some((component) => component !== "prompt") && (
                            <p className="question-answer-empty">
                              {question.missingComponents.includes("alternatives") &&
                                "Alternativas incompletas ou com sequência a conferir. "}
                              {question.missingComponents.includes("answer") &&
                                "Gabarito não identificado no documento."}
                            </p>
                          )}
                          <section className="question-section">
                            <h3>Alternativas</h3>
                            {question.alternatives && question.alternatives.length > 0 ? (
                              <ul className="question-alternatives">
                                {question.alternatives.map((alternative, alternativeIndex) => (
                                  <li key={`${alternative.label}-${alternativeIndex}`}>
                                    <strong>{alternative.label}</strong> {alternative.text}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="question-answer-empty">{getMissingAnswerMessage()}</p>
                            )}
                          </section>
                          <QuestionContentEditor
                            content={questionDraft(question)}
                            onChange={(change) =>
                              setQuestionDrafts((current) => ({
                                ...current,
                                [question.id]: {
                                  ...questionDraft(question),
                                  ...change,
                                },
                              }))
                            }
                          />
                        </div>
                        <aside className="question-inspector" aria-label="Revisão e classificação">
                          <h3>03 · Gabarito e revisão</h3>

                          {question.responseType === "multiple_choice" && (
                            <label className="question-edit-field">
                              <span>Selecione o gabarito</span>
                              <select
                                value={questionDraft(question).answerKey ?? ""}
                                onChange={(event) => {
                                  const value = event.currentTarget.value;
                                  setQuestionDrafts((current) => ({
                                    ...current,
                                    [question.id]: {
                                      ...questionDraft(question),
                                      answerKey: value || null,
                                    },
                                  }));
                                }}
                              >
                                <option value="">Selecione uma alternativa</option>
                                {questionDraft(question).alternatives.map((alternative, alternativeIndex) => (
                                  <option key={alternativeIndex} value={alternative.label}>
                                    {alternative.label} — {alternative.text}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {question.answerKey && (
                            <p className="question-answer-empty">
                              <strong>Gabarito registrado:</strong> {question.answerKey}
                            </p>
                          )}
                          <details className="question-pedagogy" open>
                            <summary>04 · Classificação pedagógica</summary>
                            <div className="analysis-toolbar" aria-label="Status da classificação pedagógica">
                              <span className="classification-state">{progress.label}</span>
                              <div role="status" aria-live="polite">
                                <p>{progress.message}</p>

                                {classification?.version !== undefined && (classification.status === "running" ||
                                  classification.status === "queued") && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        const response = await fetch(
                                          `/documents/${encodeURIComponent(result.origin.id ?? "")}/classification/cancel`,
                                          { method: "POST" },
                                        );
                                        setClassification(await readApiResponse<PedagogicalJob>(response));
                                      } catch (error) {
                                        setClassification((current) => ({
                                          ...current,
                                          status: "failed",
                                          suggestions: current?.suggestions ?? [],
                                          error: errorMessage(error),
                                        }));
                                      }
                                    }}
                                  >
                                    Cancelar classificação
                                  </button>
                                )}

                                {classification?.stale && (
                                  <p>O conteúdo foi alterado após a análise. Solicite uma nova análise.</p>
                                )}
                                <label className="question-edit-field">
                                  <span>Série da prova</span>
                                  <select
                                    value={examGrade ?? classification?.examGrade ?? ""}
                                    disabled={classification?.status === "running" || classification?.status === "queued"}
                                    onChange={(event) => setExamGrade(event.currentTarget.value)}
                                  >
                                    <option value="">Não informada</option>
                                    {SCHOOL_YEARS.map((year) => (
                                      <option key={year}>{year}</option>
                                    ))}
                                  </select>
                                </label>
                                <button
                                  type="button"
                                  disabled={
                                    classification?.status === "running" ||
                                    classification?.status === "queued"
                                  }
                                  onClick={() => {
                                    setQuestionDrafts((current) => releaseSuggestions(current, result.questions, classification));
                                    // A nova análise tem o mesmo conteúdo de origem: libera o preenchimento outra vez.
                                    appliedClassifications.current.clear();
                                    setAnalysisAttempt((n) => n + 1);
                                  }}
                                >
                                  Classificar novamente
                                </button>
                              </div>
                            </div>

                            <p className="editor-help">
                              A IA preenche os campos vazios e sugere habilidades BNCC quando há correspondência no catálogo. Confira e salve.
                            </p>
                            <PedagogyFields
                              bnccEditorRef={bnccEditor}
                              pedagogy={questionDraft(question).pedagogy}
                              onChange={(change) =>
                                setQuestionDrafts((current) => {
                                  const draft = current[question.id] ?? createQuestionDraft(question);
                                  return {
                                    ...current,
                                    [question.id]: {
                                      ...draft,
                                      pedagogy: {
                                        ...draft.pedagogy,
                                        ...change,
                                      },
                                    },
                                  };
                                })
                              }
                            />
                          </details>
                          <label className="question-edit-field">
                            <span>Responsável pela revisão</span>
                            <input
                              value={questionDraft(question).reviewedBy}
                              onChange={(event) => {
                                const value = event.currentTarget.value;
                                setQuestionDrafts((current) => ({
                                  ...current,
                                  [question.id]: {
                                    ...questionDraft(question),
                                    reviewedBy: value,
                                  },
                                }));
                              }}
                              maxLength={120}
                            />
                          </label>
                          {question.status === "approved" && result.publishedQuestionIds && (
                            <p className="editor-help">
                              {result.publishedQuestionIds.includes(question.id)
                                ? "Publicada no banco de questões."
                                : "Esta aprovação antiga tem pendências. Confira enunciado, alternativas, gabarito e responsável antes de salvar."}
                            </p>
                          )}
                          <span className="question-status">
                            {question.status === "approved"
                              ? "Aprovada"
                              : question.status === "rejected"
                                ? "Rejeitada"
                                : "Aguardando revisão"}
                          </span>
                          {question.responseType === "multiple_choice" && !questionDraft(question).answerKey && (
                            <p className="question-answer-empty" role="note">
                              Gabarito não informado. A questão só pode ser aprovada depois que o gabarito for selecionado.
                            </p>
                          )}
                        </aside>
                      </div>
                      </div>
                          <div className="question-actions question-actions--bar" role="group" aria-label={`Decisão sobre a questão ${question.number ?? index + 1}`}>
                            {(question.responseType === "multiple_choice" && !questionDraft(question).answerKey) && <p className="question-actions__hint">Selecione o gabarito para poder aprovar.</p>}
                            <button
                              type="button"
                              onClick={() => void saveQuestion(question)}
                              disabled={savingQuestion !== null}
                              aria-keyshortcuts="Control+S"
                            >
                              {savingQuestion === question.id ? "Salvando…" : "Salvar alterações"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveQuestion(question, "pending_review")}
                              disabled={savingQuestion !== null}
                            >
                              Manter em revisão
                            </button>
                            <button
                              type="button"
                              className="is-approve"
                              onClick={() => void saveQuestion(question, "approved")}
                              disabled={savingQuestion !== null || (question.responseType === "multiple_choice" && !questionDraft(question).answerKey)}
                              title={question.responseType === "multiple_choice" && !questionDraft(question).answerKey ? "Selecione o gabarito antes de aprovar" : undefined}
                            >
                              Aprovar
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveQuestion(question, "rejected")}
                              disabled={savingQuestion !== null}
                            >
                              Rejeitar
                            </button>
                          </div>
                    </article>
                  ))}
              </div>
            ) : (
              <p className="no-questions">
                Nenhuma questão foi enviada como válida. Confira o texto extraído ou envie uma versão mais
                nítida e com a numeração das questões visível.
              </p>
            )}

            {result.origin.id && (
              <details key={result.origin.id} className="source-preview" onToggle={(event) => setShowImages(event.currentTarget.open)}>
                <summary>Imagens extraídas e páginas do documento</summary>
                {showImages && <ExtractedImages documentId={result.origin.id} pages={result.pages} page={result.questions[selectedQuestion]?.pageStart ?? 1} questions={result.questions} />}
              </details>
            )}
            {result.text && (
              <details className="source-preview">
                <summary>Consultar texto extraído do documento</summary>
                <pre>{result.text}</pre>
              </details>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

export { App };
