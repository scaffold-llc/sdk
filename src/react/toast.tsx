import { useEffect, useState, useSyncExternalStore, type FocusEvent } from "react";
import { useKit, useRoot } from "./provider.js";
import type { Toast, ToastOptions, Toasts } from "./toasts.js";

export interface ToastApi {
  /** Shows `message` in the app's `<Toaster />` and answers its id. */
  toast: (message: string, options?: ToastOptions) => number;
  dismiss: (id: number) => void;
}

/** Toasts from anywhere under the provider, like `toast("Saved")`, shown by the one `<Toaster />` in your app. */
export function useToast(): ToastApi {
  const { toasts } = useKit("useToast");
  return { toast: toasts.show, dismiss: toasts.dismiss };
}

export interface ToasterProps {
  /** Which corner or edge of the window the toasts stack in. */
  position?: "bottom-right" | "bottom-center" | "top-right" | "top-center";
  className?: string;
}

/** Put it once in your app: it shows the toasts `useToast` makes, newest nearest the window's edge, each for a few seconds. */
export function Toaster({ position = "bottom-right", className }: ToasterProps) {
  const { toasts } = useKit("Toaster");
  const list = useSyncExternalStore(toasts.subscribe, toasts.getSnapshot, toasts.getSnapshot);
  const root = useRoot("Toaster", "scaffold-toaster", className);
  const [paused, setPaused] = useState(false);
  const leave = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false);
  };
  return (
    <section {...root} data-position={position} aria-label="Notifications" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={leave}>
      <ol className="scaffold-toasts" aria-live="polite">
        {list.map((toast) => (
          <ToastItem key={toast.id} toast={toast} paused={paused} dismiss={toasts.dismiss} />
        ))}
      </ol>
    </section>
  );
}

function ToastItem({ toast: { id, message, tone, action, duration = 5000 }, paused, dismiss }: { toast: Toast; paused: boolean; dismiss: Toasts["dismiss"] }) {
  useEffect(() => {
    // A timer longer than about 24.8 days, like Infinity, fires at once.
    if (paused || duration === Infinity) return;
    const timer = setTimeout(() => dismiss(id), duration);
    return () => clearTimeout(timer);
  }, [paused, duration, id, dismiss]);
  return (
    <li className="scaffold-toast" data-tone={tone} role={tone === "danger" ? "alert" : undefined}>
      <span className="scaffold-toast-message">{message}</span>
      {action && (
        <button
          type="button"
          className="scaffold-link"
          onClick={() => {
            action.onClick();
            dismiss(id);
          }}
        >
          {action.label}
        </button>
      )}
      <button type="button" className="scaffold-toast-close" aria-label="Dismiss" onClick={() => dismiss(id)}>
        ×
      </button>
    </li>
  );
}
