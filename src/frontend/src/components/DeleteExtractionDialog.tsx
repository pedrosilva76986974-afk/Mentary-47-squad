import { useEffect, useRef } from "react";

export function DeleteExtractionDialog({
  fileName,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  fileName: string;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="extraction-delete-dialog"
      aria-labelledby="delete-extraction-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <span className="extraction-delete-icon" aria-hidden="true">
        ×
      </span>
      <h2 id="delete-extraction-title">Excluir esta extração?</h2>
      <p className="extraction-delete-file">{fileName}</p>
      <p>
        A revisão será removida desta tela e a análise da IA será cancelada. Alterações não salvas
        serão descartadas.
      </p>
      <p>
        <strong>As questões já publicadas permanecem no banco</strong>, junto com seus documentos de
        origem. Você poderá desfazer a exclusão nesta página.
      </p>
      {error && (
        <p role="alert" className="feedback error">
          {error}
        </p>
      )}
      <div className="extraction-dialog-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          Manter extração
        </button>
        <button type="button" className="danger-button" disabled={busy} onClick={onConfirm}>
          {busy ? "Excluindo…" : "Excluir extração"}
        </button>
      </div>
    </dialog>
  );
}
