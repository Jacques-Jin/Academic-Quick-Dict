import { useEffect, useRef, useState } from 'react';
import { GLOW_MIN_MS, GLOW_THRESHOLD_MS } from './useGlowWait';

/**
 * 把布尔状态转成亮线开关：状态持续 ≥ 200 ms 才亮线，亮过之后至少保留 400 ms。
 * 用于分片加载、索引加载这类由外部状态驱动的等待。
 */
export function useGlowFlag(
  source: boolean,
  thresholdMs = GLOW_THRESHOLD_MS,
  minMs = GLOW_MIN_MS,
): boolean {
  const [shown, setShown] = useState(false);
  const shownAt = useRef<number | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (source) {
      timer = setTimeout(() => {
        shownAt.current = Date.now();
        setShown(true);
      }, thresholdMs);
      return () => clearTimeout(timer);
    }

    if (shownAt.current === null) return undefined;
    const remain = minMs - (Date.now() - shownAt.current);
    if (remain <= 0) {
      shownAt.current = null;
      setShown(false);
      return undefined;
    }
    timer = setTimeout(() => {
      shownAt.current = null;
      setShown(false);
    }, remain);
    return () => clearTimeout(timer);
  }, [source, thresholdMs, minMs]);

  return shown;
}
