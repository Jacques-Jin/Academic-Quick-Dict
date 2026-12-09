import { useEffect, useState } from 'react';

/** PRD 2.1 / 设计文档：扫描线单程时长按词数在 300–900 ms 之间 */
export const SWEEP_MIN_MS = 300;
export const SWEEP_MAX_MS = 900;
/** 命中词框逐个点亮的间隔 */
export const REVEAL_INTERVAL_MS = 30;

export function sweepDuration(wordCount: number): number {
  return Math.min(SWEEP_MAX_MS, Math.max(SWEEP_MIN_MS, wordCount * REVEAL_INTERVAL_MS * 2));
}

/** 第 index 个词框点亮的时刻 */
export function revealAt(index: number): number {
  return index * REVEAL_INTERVAL_MS;
}

export interface SweepState {
  /** 扫描线单程时长 */
  durationMs: number;
  /** 已点亮的命中框数量 */
  revealed: number;
  finished: boolean;
}

/** OCR 返回后逐框点亮；`active` 为 false 时直接视为全部点亮 */
export function useSweep(count: number, active: boolean): SweepState {
  const durationMs = sweepDuration(count);
  const [revealed, setRevealed] = useState(0);

  useEffect(() => {
    if (!active || count === 0) {
      setRevealed(count);
      return undefined;
    }
    setRevealed(0);
    const timer = setInterval(() => {
      setRevealed((current) => {
        if (current + 1 >= count) {
          clearInterval(timer);
          return count;
        }
        return current + 1;
      });
    }, REVEAL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [count, active]);

  return { durationMs, revealed: Math.min(revealed, count), finished: revealed >= count };
}
