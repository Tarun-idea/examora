export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs: number;
  createdAt: number;
}

type ToastListener = () => void;

const MAX_VISIBLE_TOASTS = 3;
let toastCounter = 0;
let toasts: ToastItem[] = [];
const listeners = new Set<ToastListener>();
const activeTimers = new Map<string, ReturnType<typeof setTimeout>>();

function emitChange() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function getToasts(): ToastItem[] {
  return toasts;
}

export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissToast(id: string): void {
  const timer = activeTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    activeTimers.delete(id);
  }
  const next = toasts.filter((t) => t.id !== id);
  if (next.length !== toasts.length) {
    toasts = next;
    emitChange();
  }
}

export function showToast(options: {
  variant?: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;
}): string {
  const title = String(options.title || '').trim();
  if (!title) return '';
  const id = `toast-${Date.now()}-${++toastCounter}`;
  const durationMs =
    typeof options.durationMs === 'number' && options.durationMs >= 0
      ? options.durationMs
      : 4200;

  // Deduplicate identical consecutive toast titles currently visible
  const existingDuplicate = toasts.find(
    (t) =>
      t.title === title &&
      (t.description || '') === (options.description || '') &&
      t.variant === (options.variant || 'info')
  );
  if (existingDuplicate) {
    dismissToast(existingDuplicate.id);
  }

  const entry: ToastItem = {
    id,
    variant: options.variant || 'info',
    title,
    description: options.description?.trim() || undefined,
    durationMs,
    createdAt: Date.now(),
  };

  toasts = [...toasts, entry].slice(-MAX_VISIBLE_TOASTS);
  emitChange();

  if (durationMs > 0) {
    const timer = setTimeout(() => {
      dismissToast(id);
    }, durationMs);
    activeTimers.set(id, timer);
  }

  return id;
}

export function toastSuccess(title: string, description?: string): string {
  return showToast({ variant: 'success', title, description });
}

export function toastError(title: string, description?: string): string {
  return showToast({
    variant: 'error',
    title,
    description,
    durationMs: 5500,
  });
}

export function toastWarning(title: string, description?: string): string {
  return showToast({
    variant: 'warning',
    title,
    description,
    durationMs: 5000,
  });
}

export function toastInfo(title: string, description?: string): string {
  return showToast({ variant: 'info', title, description });
}
