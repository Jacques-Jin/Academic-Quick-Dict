import { useSyncExternalStore } from 'react';

export type ToastTone = 'info' | 'error';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  retry?: () => void;
  action?: ToastAction;
}

export interface ToastOptions {
  tone?: ToastTone;
  retry?: () => void;
  action?: ToastAction;
  durationMs?: number;
}

/** PRD 2.6：Toast 2.5 s 消失，错误带「重试」；可撤销的操作带动作按钮 */
export const TOAST_MS = 2500;

type Listener = () => void;

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<Listener>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit(): void {
  for (const listener of listeners) listener();
}

export const toast = {
  show(message: string, options: ToastOptions = {}): number {
    const id = nextId;
    nextId += 1;
    items = [
      ...items,
      { id, message, tone: options.tone ?? 'info', retry: options.retry, action: options.action },
    ];
    emit();
    timers.set(
      id,
      setTimeout(() => toast.dismiss(id), options.durationMs ?? TOAST_MS),
    );
    return id;
  },

  dismiss(id: number): void {
    const timer = timers.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.delete(id);
    }
    if (!items.some((item) => item.id === id)) return;
    items = items.filter((item) => item.id !== id);
    emit();
  },

  clear(): void {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    items = [];
    emit();
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  snapshot(): ToastItem[] {
    return items;
  },
};

export function ToastHost() {
  const list = useSyncExternalStore(toast.subscribe, toast.snapshot);
  if (list.length === 0) return null;

  return (
    <div className="toast-host" role="status" aria-live="polite">
      {list.map((item) => (
        <div key={item.id} className={`toast${item.tone === 'error' ? ' toast--error' : ''}`}>
          <span>{item.message}</span>
          {item.retry ? (
            <button
              type="button"
              className="toast__retry"
              onClick={() => {
                toast.dismiss(item.id);
                item.retry?.();
              }}
            >
              重试
            </button>
          ) : null}
          {item.action ? (
            <button
              type="button"
              className="toast__action"
              onClick={() => {
                toast.dismiss(item.id);
                item.action?.run();
              }}
            >
              {item.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
