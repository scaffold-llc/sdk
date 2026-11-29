import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, Notice, readable } from "./parts.js";
import { useRoot } from "./provider.js";

export interface ConfirmDialogProps {
  open: boolean;
  /** Called with false when the person cancels, with Cancel or Esc, and once `onConfirm` succeeds. */
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  /** Fields the confirmation takes, like a password, between the description and the buttons. The first takes focus. */
  children?: ReactNode;
  /** What the confirm button says, like `Delete note`. */
  confirmLabel?: string;
  cancelLabel?: string;
  /** Colours the confirm button as a warning, for what cannot be undone. */
  danger?: boolean;
  /** What confirming does. While a promise it answers is pending the buttons wait, and if it fails the dialog says why and stays open. */
  onConfirm: () => unknown;
  className?: string;
}

/** Asks before an action, in a modal dialog over the page with its first field, or else Cancel, focused first. */
export function ConfirmDialog({ open, onOpenChange, title, description, children, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, onConfirm, className }: ConfirmDialogProps) {
  const root = useRoot("ConfirmDialog", "scaffold-dialog", className);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const element = dialog.current!;
    if (open && !element.open) {
      element.showModal();
      // A field, or else Cancel, takes focus, so a quick Enter does not confirm.
      element.querySelector<HTMLElement>("input, select, textarea, button")!.focus();
    }
    if (!open && element.open) element.close();
  }, [open]);

  const close = () => {
    setError(null);
    onOpenChange(false);
  };
  const confirm = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      close();
    } catch (failure) {
      setError(readable(failure));
    } finally {
      setPending(false);
    }
  };

  return (
    <dialog
      {...root}
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={description === undefined ? undefined : textId}
      onCancel={(event) => {
        // Esc closes through `open`, so the app's state and the dialog agree.
        event.preventDefault();
        if (!pending) close();
      }}
    >
      <h2 className="scaffold-title" id={titleId}>
        {title}
      </h2>
      {description !== undefined && (
        <p className="scaffold-text" id={textId}>
          {description}
        </p>
      )}
      {children}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="scaffold-dialog-actions">
        <Button variant="secondary" disabled={pending} onClick={close}>
          {cancelLabel}
        </Button>
        <Button variant={danger ? "danger" : "primary"} disabled={pending} onClick={() => void confirm()}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
