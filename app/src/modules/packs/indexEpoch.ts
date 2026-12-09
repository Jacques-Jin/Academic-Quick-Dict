import { useSyncExternalStore } from 'react';

let epoch = 0;
const listeners = new Set<() => void>();

/** 词库启停、高亮、导入、移除都会重建索引；各页缓存的索引靠它失效 */
export function bumpIndexEpoch(): void {
  epoch += 1;
  for (const listener of listeners) listener();
}

export function getIndexEpoch(): number {
  return epoch;
}

export function subscribeIndexEpoch(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useIndexEpoch(): number {
  return useSyncExternalStore(subscribeIndexEpoch, getIndexEpoch, getIndexEpoch);
}
