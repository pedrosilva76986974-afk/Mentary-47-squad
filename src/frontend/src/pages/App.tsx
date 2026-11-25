import { ExtractedImages } from "../components/ExtractedImages.js";
import {DeleteExtractionDialog} from "../components/DeleteExtractionDialog.js";
import {notifyQuestionBankChanged} from "../utils/bank-updates.js";
import { ReviewChecklist, ReviewConflict } from "../components/ReviewAssistance.js";
import { StructureOutcomes, structureOutcomeLabels } from "../components/StructureOutcomes.js";
import { classificationProgress, CLASSIFICATION_VERSION, shouldRestartClassification } from "../utils/classification-progress.js";
import type { Question, ReviewUpdate, UploadResult, Feedback, PedagogicalJob } from "../types/review.js";
import { clearSavedDraft, createQuestionDraft, draftStorageKey, serializeReviewDraft, parseReviewDraft, rebaseDraftAfterStructure, recoverableDrafts, type SavedReviewDraft } from "../utils/review-draft.js";
import { PedagogyFields } from "../components/PedagogyFields.js";
import { BnccCodeList, type BnccSkillEditorHandle } from "../components/BnccSkills.js";
import { BrandIcon } from "../components/BrandIcon.js";
import { VisualSourceEditor } from "../components/VisualSourceEditor.js";
import { QuestionIllustrations } from "../components/QuestionIllustrations.js";
import { questionIllustrations } from "../utils/question-illustrations.js";
import { fillEmptyPedagogy } from "../utils/pedagogy-filling.js";
import { QuestionContentEditor } from "../components/QuestionContentEditor.js";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { getMissingAnswerMessage, getResponseTypeLabel } from "../utils/question-presentation.js";
import { readApiResponse } from "../utils/api-response.js";
import { isStructuring, useQuestionStructure } from "../hooks/useQuestionStructure.js";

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

function extractionMethodLabel(method: UploadResult["method"]): string {
  if (method === "pdf-text") return "texto do PDF";
  if (method === "hybrid") return "texto do PDF + OCR";
  return "OCR";
}

function durationLabel(durationMs: number): string {
  if (durationMs < 1000) return `${durationMs} ms`;
  const seconds = Math.round(durationMs / 1000);
  return seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`;
}

function identifierLabel(method: NonNullable<UploadResult["identification"]>["method"]): string {
  if (method === "ollama")
    return "Ollama classificou o tipo; texto e separação vieram do processamento local";
  if (method === "ollama+rules")
    return "Questões organizadas pelas regras locais com auxílio do Ollama";
  return "Questões organizadas pelas regras locais";
}

function QuestionClassificationSummary({ pedagogy, suggested }: { pedagogy: ReviewUpdate["pedagogy"]; suggested: boolean }) {
  const fields = [pedagogy.discipline, pedagogy.grade, pedagogy.topic].filter(Boolean).join(" · ");
  const skills = pedagogy.bnccSkills ?? [];
  if (!fields && !skills.length && !suggested) return null;
  return (
    <div className="question-classification-summary">
      {fields && <strong>{fields}</strong>}
      {skills.length ? <BnccCodeList selected={skills} /> : suggested && <span>BNCC sem sugestão</span>}
      {suggested && <span>Sugestão do Ollama · revise e salve</span>}
    </div>
  );
}

function App({ active, onReviewChange }: { active: boolean; onReviewChange: (id: string | undefined) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const bnccEditor = useRef<BnccSkillEditorHandle>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const uploadHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const newDocumentButton = useRef<HTMLButtonElement>(null);
  const nextFocus = useRef<"upload" | "review" | null>(null);
  const initialReviewId = useRef(new URLSearchParams(window.location.search).get("review"));
  const initialReviewQuestionId = useRef(new URLSearchParams(window.location.search).get("question"));
  const uploadCancellation = useRef<AbortController | null>(null);
  useEffect(() => () => uploadCancellation.current?.abort(), []);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validatingFile, setValidatingFile] = useState(false);
  const [fileError, setFileError] = useState("");
  const [uploadFeedback, setUploadFeedback] = useState<Feedback | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [questionFeedback, setQuestionFeedback] = useState<{ id: string; feedback: Feedback } | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [reviewLoading, setReviewLoading] = useState(Boolean(initialReviewId.current));
  const [reviewLoadError, setReviewLoadError] = useState("");
  const [reviewAttempt, setReviewAttempt] = useState(0);
  useEffect(() => {
    if (result?.origin.id) onReviewChange(result.origin.id);
  }, [result?.origin.id, onReviewChange]);
  useEffect(() => {
    if (active) document.title = result ? "Revisar questões | Mentary" : "Envio de documento | Mentary";
  }, [active, result]);
  useEffect(() => {
    if (!nextFocus.current) return;
    if (active) {
      const heading = nextFocus.current === "review" ? reviewHeading : uploadHeading;
      heading.current?.focus();
    }
    nextFocus.current = null;
  }, [active, result]);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>();
  const questions = result?.questions;
  const selectedQuestion = Math.max(0, questions?.findIndex(question => question.id === selectedQuestionId) ?? 0);
  const visibleQuestionId = questions?.[selectedQuestion]?.id;
  const questionPanel = useRef<HTMLElement>(null);
  const requestedQuestionFocus = useRef<string>(undefined);
  useEffect(() => {
    setSelectedQuestionId(previous =>
      questions?.some(question => question.id === previous) ? previous : questions?.[0]?.id,
    );
  }, [questions]);
  useEffect(() => {
    if (visibleQuestionId && requestedQuestionFocus.current === visibleQuestionId) {
      requestedQuestionFocus.current = undefined;
      questionPanel.current?.focus();
    }
  }, [visibleQuestionId]);
  function setSelectedQuestion(index: number) {
    const id = questions?.[index]?.id;
    if (id && id !== visibleQuestionId) {
      setSelectedQuestionId(id);
      setQuestionFeedback(null);
    }
  }
  function openReviewQuestion(index: number) {
    if (index === selectedQuestion) {
      questionPanel.current?.focus();
      return;
    }
    requestedQuestionFocus.current = questions?.[index]?.id;
    setSelectedQuestion(index);
  }
  const [showImages, setShowImages] = useState(false);
  useEffect(() => setShowImages(false), [result?.origin.id]);
  const [showUpload, setShowUpload] = useState(false);
  const uploadToggled = useRef(false);
  useEffect(() => {
    if (!uploadToggled.current) return;
    if (active) {
      if (showUpload) fileInput.current?.focus();
      else newDocumentButton.current?.focus();
    }
    uploadToggled.current = false;
  }, [active, showUpload]);
  const [busy, setBusy] = useState(false);
  const uploadCancelled = useRef(false);
  useEffect(() => {
    if (busy || !uploadCancelled.current) return;
    uploadCancelled.current = false;
    if (active) submitButton.current?.focus();
  }, [active, busy]);
  const [showProcessingHint, setShowProcessingHint] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [conflict, setConflict] = useState<Question|null>(null);
  useEffect(()=>setConflict(null),[result?.origin.id]);
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, ReviewUpdate>>({});
  useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(Object.keys(questionDrafts).length){event.preventDefault();event.returnValue="";}};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[questionDrafts]);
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
  const [confirmDelete,setConfirmDelete]=useState(false);
  const [deleting,setDeleting]=useState(false);
  const [deletionError,setDeletionError]=useState("");
  const [removedExtraction,setRemovedExtraction]=useState<{id:string;fileName:string}|null>(null);
  const [saving, setSaving] = useState<{ questionId: string; label: string } | null>(null);
  const savingQuestion = saving?.questionId;
  const { structure, structureDisconnected } = useQuestionStructure(result?.origin.id, result?.structureProgress);
  const structuring = isStructuring(structure);
  const waitingForStructure = structuring || structure === undefined;
  const hasQuestionsToClassify = Boolean(result?.questions.length);
  const outcomes = structure?.outcomes ?? [];
  const questionOutcomes = new Map(outcomes.flatMap(outcome =>
    outcome.questionId ? [[outcome.questionId, outcome] as const] : [],
  ));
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
  const currentSuggestions = classification?.version === CLASSIFICATION_VERSION && !classification.stale
    ? classification.suggestions
    : [];
  const appliedClassifications = useRef(new Set<string>());
  useEffect(() => {
    if (!result || !classification || classification.stale || classification.version !== CLASSIFICATION_VERSION) return;
    const pending = classification.suggestions.filter(
      (s) =>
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
    if (!id || waitingForStructure || !hasQuestionsToClassify) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const url = `/documents/${encodeURIComponent(id)}/classification`;
    const poll = async (start = false): Promise<void> => {
      try {
        const response = await fetch(url, {
          method: start ? "POST" : "GET",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!start && response.status === 404) {
          await poll(true);
          return;
        }
        const payload = await readApiResponse<PedagogicalJob>(response);
        if (!start && shouldRestartClassification(payload)) {
          await poll(true);
          return;
        }
        if (controller.signal.aborted) return;
        setClassification(payload);
        if (["queued", "running"].includes(payload.status)) timer = setTimeout(() => void poll(), 2000);
      } catch (e) {
        if (!controller.signal.aborted)
          setClassification({
            status: "failed",
            suggestions: [],
            error: errorMessage(e),
          });
      }
    };
    void poll(analysisAttempt > 0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [result?.origin.id, analysisAttempt, waitingForStructure, hasQuestionsToClassify]);

  useEffect(() => {
    const reviewId = initialReviewId.current;
    if (!reviewId) return;
    const controller = new AbortController();
    setReviewLoading(true);
    setReviewLoadError("");
    void fetch(`/documents/${encodeURIComponent(reviewId)}/review`, { signal: controller.signal })
      .then(async (response) => {
        const payload = await readApiResponse<UploadResult & { sourceText?: string }>(response);

        if (!controller.signal.aborted) {
          if (reviewAttempt > 0) nextFocus.current = "review";
          setSelectedQuestionId(initialReviewQuestionId.current ?? undefined);
          setResult({
            ...payload,
            questionCount: payload.questions.length,
            text: payload.sourceText ?? payload.text ?? "",
            reviewUrl: `/documents/${encodeURIComponent(reviewId)}/review`,
          });
          setFeedback(null);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setReviewLoadError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setReviewLoading(false);
      });
    return () => controller.abort();
  }, [reviewAttempt]);

  async function chooseFile(file: File | undefined): Promise<void> {
    if (!file || busy || validatingFile || reviewLoading) return;
    setValidatingFile(true);
    setSelectedFile(null);
    setFileError("");
    setUploadFeedback(null);
    try {
      await validateFile(file);
      setSelectedFile(file);
    } catch (error) {
      if (fileInput.current) fileInput.current.value = "";
      setFileError(errorMessage(error));
    } finally {
      setValidatingFile(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    void chooseFile(event.currentTarget.files?.[0]);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setDragging(false);
    void chooseFile(event.dataTransfer.files[0]);
  }

  function removeSelectedFile() {
    if (fileInput.current) fileInput.current.value = "";
    setSelectedFile(null);
    setUploadFeedback(null);
    fileInput.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!selectedFile || busy || savingQuestion || deleting || reviewLoading) return;
    if (result && Object.keys(questionDrafts).length && !window.confirm(
      "Há alterações não salvas na revisão atual. Se a extração for concluída, o novo documento será aberto. Continuar?",
    )) return;

    setBusy(true);
    setShowProcessingHint(false);
    setUploadFeedback(null);
    setReviewLoadError("");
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
      nextFocus.current = "review";
      setResult(payload);
      setShowUpload(false);
      setQuestionFeedback(null);
      setRemovedExtraction(null);
      setFeedback({
        message: `${payload.message} Origem registrada: ${payload.origin.fileName}.`,
        kind: payload.questionCount > 0 ? "success" : "warning",
      });
      setSelectedFile(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (error) {
      setUploadFeedback({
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

  function questionDraft(question: Question): ReviewUpdate {
    return questionDrafts[question.id] ?? createQuestionDraft(question);
  }

  async function saveQuestion(question: Question, status?: Question["status"]): Promise<void> {
    if (!result || savingQuestion || deleting || busy) return;
    const pendingSkills = bnccEditor.current?.commitPendingCodes();
    if (pendingSkills === null) return;
    const currentDraft = questionDraft(question);
    const draft = pendingSkills
      ? { ...currentDraft, pedagogy: { ...currentDraft.pedagogy, bnccSkills: pendingSkills } }
      : currentDraft;
    setQuestionFeedback(null);
    setSaving({
      questionId: question.id,
      label: status === "approved" ? "Publicando questão…" : status === "rejected" ? "Rejeitando questão…" : "Salvando alterações…",
    });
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
        const current = await fetch(result.reviewUrl).then(response=>readApiResponse<UploadResult>(response));
        const remote = current.questions.find(item=>item.id===question.id);
        if(remote) {setConflict(remote);setClassification(current=>current?{...current,stale:true}:current);}
      }
      const payload = await readApiResponse<{
        questions?: Question[];
        publishedQuestionIds?: string[];
      }>(response);

      notifyQuestionBankChanged();
      const classified = currentSuggestions.find((s) => s.questionId === question.id);
      if (
        draft.prompt !== (question.prompt ?? question.text) ||
        JSON.stringify(draft.alternatives) !== JSON.stringify(question.alternatives ?? []) ||
        (draft.pedagogy.grade !== question.pedagogy?.grade && draft.pedagogy.grade !== classified?.grade) ||
        (draft.pedagogy.discipline !== question.pedagogy?.discipline &&
          draft.pedagogy.discipline !== classified?.discipline)
      ) {
        setClassification((current) => (current ? { ...current, stale: true } : current));
      }
      if (payload.questions) {
        const remoteQuestions = payload.questions;
        const savedQuestion = remoteQuestions.find(item => item.id === question.id);
        setResult((current) =>
          current && current.origin.id === result.origin.id
            ? {
                ...current,
                // Let the progress stream reconcile repairs on other questions with their drafts.
                questions: structure
                  ? current.questions.map(item => savedQuestion && item.id === question.id ? savedQuestion : item)
                  : remoteQuestions,
                publishedQuestionIds: payload.publishedQuestionIds,
              }
            : current,
        );
      }
      setQuestionDrafts((current) => {
        const remaining = clearSavedDraft(current, question.id, draft);
        const revision = payload.questions?.find(item => item.id === question.id)?.revision;
        return remaining[question.id] && revision ? { ...remaining, [question.id]: { ...remaining[question.id]!, expectedRevision: revision } } : remaining;
      });
      setQuestionFeedback({
        id: question.id,
        feedback: {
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
        },
      });
    } catch (error) {
      setQuestionFeedback({ id: question.id, feedback: { message: errorMessage(error), kind: "error" } });
    } finally {
      setSaving(null);
    }
  }

  const progress = classificationProgress(classification, result?.questions.length ?? 0);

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
      nextFocus.current = "upload";
      setRemovedExtraction({ id, fileName });
      setConfirmDelete(false);
      setResult(null);
      setQuestionDrafts({});
      setSelectedFile(null);
      setClassification(null);
      setShowUpload(false);
      onReviewChange(undefined);
      notifyQuestionBankChanged();
      try { localStorage.removeItem(draftStorageKey(id)); } catch {}
      setFeedback(null);
      setUploadFeedback(null);
      setFileError("");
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
      nextFocus.current = "review";
      setResult({ ...payload, text: payload.sourceText ?? payload.text, questionCount: payload.questions.length, reviewUrl });
      setRemovedExtraction(null);
      setFeedback({ kind: "success", message: "Extração restaurada." });
      notifyQuestionBankChanged();
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      setDeleting(false);
    }
  }
  const draftRecovery = result && (
    <details className="draft-recovery" open={savedDraft ? true : undefined}>
      <summary>{savedDraft ? "Rascunho disponível para recuperar" : "Rascunho da revisão"}</summary>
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
    </details>
  );
  const uploadCard = (
    <section className="upload-card" id="upload-form-panel" aria-labelledby="upload-title" hidden={Boolean(result) && !showUpload}>
      <div className="card-heading">
        <BrandIcon name="upload" />
        <h2 id="upload-title">Enviar documento</h2>
      </div>
      {reviewLoading && <p className="processing-hint" role="status">Abrindo a revisão salva…</p>}
      {reviewLoadError && (
        <div className="feedback error">
          <p role="alert">{reviewLoadError}</p>
          <button className="upload-text-button" type="button" onClick={() => setReviewAttempt((attempt) => attempt + 1)}>
            Tentar abrir a revisão novamente
          </button>
        </div>
      )}
      {result && Object.keys(questionDrafts).length > 0 && (
        <p className="card-intro">Salve as alterações da revisão atual antes de trocar de documento.</p>
      )}
      <form onSubmit={handleSubmit}>
        <label
          className={`drop-area${dragging ? " is-dragging" : ""}${fileError ? " has-file-error" : ""}`}
          htmlFor="document-file"
          onDragOver={(event) => {
            event.preventDefault();
            if (!busy && !validatingFile && !reviewLoading) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <span className="drop-title" id="file-label">
            {validatingFile ? "Verificando arquivo…" : selectedFile ? "Trocar arquivo" : "Selecionar arquivo"}
          </span>
          <span className="drop-subtitle">Você também pode arrastar o arquivo para cá.</span>
          <span className="drop-requirements" id="file-requirements">PDF, PNG, JPG ou JPEG · até 20 MB</span>
          <input
            ref={fileInput}
            id="document-file"
            name="document"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
            aria-labelledby="file-label"
            aria-describedby={fileError ? "file-requirements file-error" : "file-requirements"}
            aria-invalid={fileError ? true : undefined}
            disabled={busy || validatingFile || reviewLoading}
            onChange={handleFileChange}
          />
        </label>
        {fileError && <p id="file-error" className="feedback error" role="alert">{fileError}</p>}
        {selectedFile && (
          <div className="file-details">
            <div role="status"><strong>{selectedFile.name}</strong><span>{(selectedFile.size / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} MB</span></div>
            <button className="upload-text-button" type="button" disabled={busy} onClick={removeSelectedFile}>Remover arquivo</button>
          </div>
        )}
        <button ref={submitButton} className="submit-button" type="submit" disabled={!selectedFile || busy || !!savingQuestion || deleting || reviewLoading}>
          {busy ? "Extraindo questões…" : "Extrair questões"}
          {!busy && <span aria-hidden="true">→</span>}
        </button>
        {busy && (
          <button
            className="cancel-upload-button"
            type="button"
            onClick={() => {
              uploadCancelled.current = true;
              uploadCancellation.current?.abort();
            }}
          >
            Cancelar extração
          </button>
        )}
        <div role="status" className="upload-progress">
          {busy && <>
            <progress aria-label="Extração em andamento" />
            <p className="processing-hint">{showProcessingHint ? "Ainda estamos lendo o documento. Arquivos escaneados podem levar mais tempo." : "Lendo o documento para encontrar as questões."}</p>
          </>}
        </div>
        {uploadFeedback && (
          <p className={`feedback ${uploadFeedback.kind}`} role={uploadFeedback.kind === "error" ? "alert" : "status"}>{uploadFeedback.message}</p>
        )}
      </form>
    </section>
  );
  return (
    <div className="page-shell">
      <main id={active ? "main-content" : undefined} tabIndex={-1} aria-labelledby={result ? "review-title" : "page-title"} className={`hero-layout${result ? " has-review" : ""}`}>
        {!result && removedExtraction && (
          <section className="extraction-undo upload-notice">
            <div role="status"><strong>Extração excluída</strong><p>{removedExtraction.fileName} · As questões publicadas continuam no banco.</p></div>
            <button type="button" disabled={deleting || busy} onClick={() => void undoDeletion()}>{deleting ? "Restaurando…" : "Desfazer exclusão"}</button>
            {feedback?.kind === "error" && <p className="feedback error" role="alert">{feedback.message}</p>}
          </section>
        )}
        {result && confirmDelete && <DeleteExtractionDialog fileName={result.origin.fileName} busy={deleting} error={deletionError} onCancel={()=>setConfirmDelete(false)} onConfirm={()=>void deleteExtraction()}/>}

        {!result && <>
          <section className="hero-copy" aria-labelledby="page-title">
            <h1 id="page-title" ref={uploadHeading} tabIndex={-1}>Extrair questões de <span>provas e atividades</span></h1>
            <p className="intro">Envie um PDF ou uma imagem para localizar enunciados, alternativas e ilustrações no material.</p>
          </section>
          {uploadCard}
          <section className="upload-guide" aria-labelledby="upload-guide-title">
            <h2 id="upload-guide-title">Depois da extração</h2>
            <ol>
              <li>Confira as questões e ajuste o conteúdo ou o gabarito.</li>
              <li>Publique as questões aprovadas no banco.</li>
            </ol>
          </section>
        </>}

        {result && (
          <section className="review-panel" aria-labelledby="review-title">
            <div className="review-heading">
              <div className="review-title-row">
                <div>
                  <h1 id="review-title" ref={reviewHeading} tabIndex={-1}>Revisar questões</h1>
                  <p className="document-name">{result.origin.fileName}</p>
                </div>
                <div className="review-header-actions">
                  <button
                    className="new-document-button"
                    ref={newDocumentButton}
                    type="button"
                    aria-expanded={showUpload}
                    aria-controls="upload-form-panel"
                    disabled={busy || deleting}
                    onClick={() => { uploadToggled.current = true; setShowUpload((value) => !value); }}
                  >
                    {showUpload ? "Fechar envio" : "Enviar outro documento"}
                  </button>
                  <button type="button" className="extraction-delete-button" disabled={busy || !!savingQuestion || deleting} onClick={() => { setDeletionError(""); setConfirmDelete(true); }}>Excluir extração</button>
                </div>
              </div>
              <div className="review-progress">
                <span>{result.questions.filter((q) => q.status === "approved").length} aprovadas</span>
                <span>
                  {result.questions.filter((q) => q.status === "pending_review").length} em revisão
                </span>
                <span>{result.questions.filter((q) => q.status === "rejected").length} rejeitadas</span>
              </div>
              <p className="review-summary">
                {result.questionCount === 0
                  ? structuring
                    ? "Texto extraído. O Ollama está conferindo as páginas indicadas."
                    : "O texto foi extraído, mas não encontramos enunciados com segurança suficiente."
                  : `${result.questionCount} ${result.questionCount === 1 ? "questão encontrada" : "questões encontradas"} · ${result.pages} ${result.pages === 1 ? "página" : "páginas"} · extração por ${extractionMethodLabel(result.method)}`}
              </p>
              {hasQuestionsToClassify && !waitingForStructure && (
                <p className="review-classification-status" role="status">
                  Classificação pedagógica · {classification?.stale ? "Desatualizada" : progress.label} · {currentSuggestions.length} de {result.questions.length} classificadas
                </p>
              )}
              {(structure || structureDisconnected) && (
                <div className="structure-progress" role="status">
                  {structureDisconnected ? (
                    <p>Reconectando para acompanhar a organização. A revisão continua disponível.</p>
                  ) : structure && (
                    <>
                      <p>
                        <strong>{structuring ? "Organizando questões com Ollama" : "Organização das questões"}</strong>
                        {" · "}{structure.processed} de {structure.total} análises
                        {" · "}{structure.applied} ajustadas
                      </p>
                      {structuring && (
                        <progress aria-label="Análises de organização concluídas" max={Math.max(1, structure.total)} value={structure.processed} />
                      )}
                      {structure.reason && <p>{structure.reason}</p>}
                    </>
                  )}
                </div>
              )}
              <StructureOutcomes outcomes={outcomes} questions={result.questions} documentId={result.origin.id} onSelect={openReviewQuestion} />
              {result.identification && (
                <details
                  className={`identification-diagnostic ${result.identification.method === "rules" ? "is-fallback" : ""}`}
                >
                  <summary>Detalhes do processamento</summary>
                  <strong>{identifierLabel(result.identification.method)}</strong>
                  {result.identification.model && <span>Modelo: {result.identification.model}</span>}
                  <span>
                    Extração PDF/OCR: {durationLabel(result.identification.extractionDurationMs ?? 0)}
                    {result.identification.ollama
                      ? ` · Ollama: ${durationLabel(result.identification.ollama.durationMs)}${result.identification.ollama.loadDurationMs !== undefined ? ` (carregamento ${durationLabel(result.identification.ollama.loadDurationMs)})` : ""}`
                      : ` · Identificação: ${durationLabel(result.identification.durationMs)}`}
                  </span>
                  {result.identification.ollama?.promptTokens !== undefined && (
                    <span>
                      Tokens de entrada: {result.identification.ollama.promptTokens} · Resposta:{" "}
                      {result.identification.ollama.outputTokens ?? 0} tokens
                    </span>
                  )}
                  {result.identification.reason && <span>{result.identification.reason}</span>}
                </details>
              )}
              {draftRecovery}
            </div>

            {uploadCard}
            {feedback && (
              <div className={`feedback ${feedback.kind}`} role="status">
                {feedback.message}
              </div>
            )}
            {result.questions.length > 0 ? (
              <div className="questions-list">
                <ReviewChecklist questions={result.questions} drafts={questionDrafts} selected={selectedQuestion} onSelect={openReviewQuestion}/>
                <nav className="question-navigation" aria-label="Navegar pelas questões">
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
                  <button
                    type="button"
                    disabled={selectedQuestion === 0}
                    onClick={() => setSelectedQuestion(selectedQuestion - 1)}
                  >
                    Anterior
                  </button>
                  <span className="question-position" role="status">
                    {selectedQuestion + 1} de {result.questions.length}
                  </span>
                  <button
                    type="button"
                    disabled={selectedQuestion === result.questions.length - 1}
                    onClick={() => setSelectedQuestion(selectedQuestion + 1)}
                  >
                    Próxima
                  </button>
                </nav>
                {result.questions
                  .map((question, index) => ({ question, index, outcome: questionOutcomes.get(question.id) }))
                  .filter(({ index }) => index === selectedQuestion)
                  .map(({ question, index, outcome }) => (
                    <article className="question-item" key={question.id} ref={questionPanel} tabIndex={-1} aria-labelledby="selected-review-question">
                      {conflict?.id===question.id && <ReviewConflict key={conflict.revision} remote={conflict} local={questionDraft(question)} onResolve={draft=>{
                        const remote=conflict;
                        setResult(current=>current?{...current,questions:current.questions.map(item=>item.id===remote.id?remote:item)}:current);
                        setQuestionDrafts(current=>{const remaining={...current};if(draft)remaining[remote.id]=draft;else delete remaining[remote.id];return remaining;});
                        setConflict(null);setQuestionFeedback({id:question.id,feedback:{kind:"warning",message:draft?"Conciliação preparada. Confira os campos e salve novamente.":"Versão salva carregada."}});
                      }}/>}
                      <div className="question-meta">
                        <h2 className="question-label" id="selected-review-question">Questão {question.number ?? index + 1}</h2>
                        {structuring && structure?.currentQuestionId === question.id && (
                          <span className="classification-state" role="status">Organizando esta questão…</span>
                        )}
                        {outcome && <span className="classification-state">{structureOutcomeLabels[outcome.status]}</span>}
                        {!outcome && structure?.changes.some(change => change.question.id === question.id) && (
                          <span className="classification-state">Organizada com Ollama</span>
                        )}
                        {questionDrafts[question.id] && (
                          <span className="unsaved-badge">Alterações não salvas</span>
                        )}
                        <span className="question-page">
                          {question.pageStart === null
                            ? "Página desconhecida"
                            : question.pageStart === question.pageEnd
                              ? `Página ${question.pageStart}`
                              : `Páginas ${question.pageStart}–${question.pageEnd}`}
                        </span>
                      </div>
                      <QuestionClassificationSummary
                        pedagogy={questionDraft(question).pedagogy}
                        suggested={Boolean(questionDrafts[question.id] && currentSuggestions.some(item => item.questionId === question.id))}
                      />
                      {outcome && <p className="structure-question-outcome">{outcome.message}</p>}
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
                            {result.origin.id && (
                              <QuestionIllustrations figures={questionIllustrations([{
                                documentId: result.origin.id,
                                visualReferences: questionDraft(question).visualReferences,
                              }])} />
                            )}
                            {questionDraft(question).visualReferences?.some(reference =>
                              reference.association === "unconfirmed" || reference.extractionWarning) && (
                              <p className="visual-review-note">
                                Há um elemento visual a conferir em Documento original e vínculo visual.
                              </p>
                            )}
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
                          <h3>Gabarito e revisão</h3>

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
                            <summary>Classificação pedagógica</summary>
                            <div className="analysis-toolbar" aria-label="Status da classificação pedagógica">
                              <span className="classification-state">{waitingForStructure ? "Aguardando organização" : progress.label}</span>
                              <div role="status" aria-live="polite">
                                <p>{waitingForStructure ? "A classificação começa após a organização das questões." : progress.message}</p>

                                {(classification?.status === "running" ||
                                  classification?.status === "queued") && (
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
                                <button
                                  type="button"
                                  disabled={
                                    waitingForStructure || classification?.status === "running" ||
                                    classification?.status === "queued"
                                  }
                                  onClick={() => setAnalysisAttempt((n) => n + 1)}
                                >
                                  Classificar novamente
                                </button>
                              </div>
                            </div>

                            {currentSuggestions
                              .filter((s) => s.questionId === question.id && s.processingMs !== undefined)
                              .map((s) => (
                                <p className="classification-timing" key={s.questionId}>
                                  Tempo de classificação: {(s.processingMs! / 1000).toFixed(1)} s ·{" "}
                                  {s.targetMet ? "Dentro" : "Acima"} da meta de {(s.targetMs ?? 15000) / 1000}{" "}
                                  s
                                </p>
                              ))}
                            <p className="editor-help">
                              A IA preenche os campos vazios e busca habilidades e anos no catálogo da BNCC.
                              Confira as sugestões antes de salvar.
                            </p>
                            {currentSuggestions.find(s => s.questionId === question.id)?.warnings?.map(warning => (
                              <p className="feedback warning" role="status" key={warning}>{warning}</p>
                            ))}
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
                          <span className="question-status" data-status={question.status}>
                            {question.status === "approved"
                              ? "Aprovada"
                              : question.status === "rejected"
                                ? "Rejeitada"
                                : "Aguardando revisão"}
                          </span>
                          <div className="question-actions">
                            <button
                              type="button"
                              data-commit-bncc=""
                              onClick={() => void saveQuestion(question)}
                              disabled={!!saving || busy}
                            >
                              Salvar alterações
                            </button>
                            <button
                              type="button"
                              data-commit-bncc=""
                              onClick={() => void saveQuestion(question, "pending_review")}
                              disabled={!!saving || busy}
                            >
                              Manter em revisão
                            </button>
                            <button
                              type="button"
                              data-commit-bncc=""
                              onClick={() => void saveQuestion(question, "approved")}
                              disabled={!!saving || busy}
                            >
                              Aprovar e publicar
                            </button>
                            <button
                              type="button"
                              data-commit-bncc=""
                              onClick={() => void saveQuestion(question, "rejected")}
                              disabled={!!saving || busy}
                            >
                              Rejeitar
                            </button>
                          </div>
                          <div role="status" className="question-action-status">
                            {saving?.questionId === question.id && <p>{saving.label}</p>}
                            {questionFeedback?.id === question.id && questionFeedback.feedback.kind !== "error" && (
                              <p className={`feedback ${questionFeedback.feedback.kind}`}>{questionFeedback.feedback.message}</p>
                            )}
                          </div>
                          {questionFeedback?.id === question.id && questionFeedback.feedback.kind === "error" && (
                            <p className="feedback error" role="alert">{questionFeedback.feedback.message}</p>
                          )}
                        </aside>
                      </div>
                    </article>
                  ))}
              </div>
            ) : (
              <p className="no-questions">
                {structuring
                  ? "As questões recuperadas aparecerão aqui. O texto extraído e as páginas originais já estão disponíveis."
                  : outcomes.length
                    ? "Confira os trechos sinalizados acima e compare com o texto extraído."
                    : "Confira o texto extraído ou envie uma versão mais nítida com a numeração das questões visível."}
              </p>
            )}

            {result.origin.id && <details key={result.origin.id} className="source-preview" onToggle={event => setShowImages(event.currentTarget.open)}>
              <summary>Imagens extraídas e páginas do documento</summary>
              {showImages && <ExtractedImages documentId={result.origin.id} pages={result.pages} page={result.questions[selectedQuestion]?.pageStart ?? 1} questions={result.questions} />}
            </details>}
            {result.text && (
              <details className="source-preview">
                <summary>Consultar texto extraído do documento</summary>
                <pre>{result.text}</pre>
              </details>
            )}
          </section>
        )}
      </main>

    </div>
  );
}

export { App };
