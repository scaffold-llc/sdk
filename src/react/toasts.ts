export interface ToastOptions {
  /** `success` or `danger` marks it with that colour, and a danger toast is announced at once. Left out, it is plain. */
  tone?: "success" | "danger";
  /** A button in the toast, like Undo. Pressing it also closes the toast. */
  action?: { label: string; onClick: () => void };
  /** How long it stays, in ms: 5 seconds unless set, and until it is closed with `Infinity`. It waits while the pointer or focus is on it. */
  duration?: number;
}

export interface Toast extends ToastOptions {
  id: number;
  message: string;
}

/** The provider's toasts, which `useToast` adds to and the `Toaster` shows. */
export function createToasts() {
  let toasts: Toast[] = [];
  let last = 0;
  const listeners = new Set<() => void>();
  const set = (next: Toast[]) => {
    toasts = next;
    listeners.forEach((listener) => listener());
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => toasts,
    show: (message: string, options: ToastOptions = {}) => {
      last += 1;
      set([...toasts, { ...options, id: last, message }]);
      return last;
    },
    dismiss: (id: number) => set(toasts.filter((toast) => toast.id !== id)),
  };
}

export type Toasts = ReturnType<typeof createToasts>;
