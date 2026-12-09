import { registerSW } from 'virtual:pwa-register';

/** Service Worker 只在 HTTPS 或 localhost 下可用，其余情况直接跳过（PRD 8.3） */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  if (!window.isSecureContext) return;
  registerSW({ immediate: true });
}
