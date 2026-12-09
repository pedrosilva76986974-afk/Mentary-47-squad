import { useEffect, useId, useRef, type ReactNode } from "react";

/** Confirmação modal no estilo do sistema (no lugar do window.confirm). */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel = "Voltar",
  tone = "primary",
  busy = false,
  confirmDisabled = false,
  onCancel,
  onConfirm,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  busy?: boolean;
  /** Desabilita só o botão de confirmar (ex.: campo ainda inválido). */
  confirmDisabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="extraction-delete-dialog confirm-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
      <div className="extraction-dialog-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className={tone === "danger" ? "danger-button" : "confirm-button"} disabled={busy || confirmDisabled} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
