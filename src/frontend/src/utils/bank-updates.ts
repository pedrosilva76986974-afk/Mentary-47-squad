import { randomId } from "./random-id.js";
const BANK_CHANGED = "mentary:question-bank-changed";
const key = "mentary:question-bank-version";

export function notifyQuestionBankChanged() {
  window.dispatchEvent(new Event(BANK_CHANGED));
  try {
    localStorage.setItem(key, randomId());
  } catch {
    /* Refresh on focus still works when storage is unavailable. */
  }
}

export function subscribeToBankUpdates(refresh: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key) refresh();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") refresh();
  };
  window.addEventListener(BANK_CHANGED, refresh);
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.removeEventListener(BANK_CHANGED, refresh);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
