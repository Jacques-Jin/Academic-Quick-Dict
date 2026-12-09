import { useEffect } from 'react';

export const FOCUS_SEARCH_EVENT = 'quickdict:focus-search';

/** Esc 链：优先级高的先响应，同优先级后注册的先响应；处理器返回 true 表示已消费该次 Esc */
type EscHandler = () => boolean;
type NavigateHandler = (index: number) => void;

interface EscEntry {
  handler: EscHandler;
  priority: number;
  seq: number;
}

const escStack: EscEntry[] = [];
let escSeq = 0;
const navigateHandlers = new Set<NavigateHandler>();
let installed = false;

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/** 全局只装一个 keydown 监听，Esc 链与导航回调都挂在这一个入口上 */
function onGlobalKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    const ordered = [...escStack].sort((a, b) => b.priority - a.priority || b.seq - a.seq);
    for (const entry of ordered) {
      if (entry.handler()) {
        event.preventDefault();
        return;
      }
    }
    return;
  }

  if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent(FOCUS_SEARCH_EVENT));
    return;
  }

  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isEditable(event.target)) {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent(FOCUS_SEARCH_EVENT));
    return;
  }

  if (event.ctrlKey && !event.altKey && /^[1-5]$/.test(event.key)) {
    event.preventDefault();
    for (const handler of navigateHandlers) handler(Number(event.key) - 1);
  }
}

function ensureInstalled(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', onGlobalKeyDown);
}

/** priority 越大越先响应；图钉用负值，保证排在建议列表与抽屉之后（PRD 2.5 的 Esc 顺序） */
export function useEscapeChain(handler: EscHandler, enabled = true, priority = 0): void {
  useEffect(() => {
    if (!enabled) return;
    ensureInstalled();
    const entry: EscEntry = { handler, priority, seq: (escSeq += 1) };
    escStack.push(entry);
    return () => {
      const at = escStack.indexOf(entry);
      if (at >= 0) escStack.splice(at, 1);
    };
  }, [handler, enabled, priority]);
}

export interface ShortcutHandlers {
  /** Ctrl+1…5 的下标（0–4） */
  onNavigate?: NavigateHandler;
}

/** 全局快捷键：Ctrl+K 与 `/` 聚焦搜索框，Ctrl+1…5 切换分区，Esc 走 Esc 链 */
export function useGlobalShortcuts(handlers: ShortcutHandlers = {}): void {
  const { onNavigate } = handlers;

  useEffect(() => {
    ensureInstalled();
    if (!onNavigate) return;
    navigateHandlers.add(onNavigate);
    return () => {
      navigateHandlers.delete(onNavigate);
    };
  }, [onNavigate]);
}
