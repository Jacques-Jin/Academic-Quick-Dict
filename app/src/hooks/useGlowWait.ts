import { useCallback, useEffect, useRef, useState } from 'react';

/** PRD 2.1：超过 200 ms 的操作必须配亮线 */
export const GLOW_THRESHOLD_MS = 200;
/** PRD 2.1：亮线至少播 400 ms；计算先返回则等动画播完 */
export const GLOW_MIN_MS = 400;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 等待掩盖规则：任务未超过 200 ms 不显示亮线；一旦显示就至少持续 400 ms。
 * 调用方把 `active` 接到 <GlowLine /> 上即可，不需要自己算时间。
 */
export function useGlowWait() {
  const [active, setActive] = useState(false);
  const pending = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async <T,>(task: Promise<T>): Promise<T> => {
    pending.current += 1;
    let shownAt: number | null = null;
    const timer = setTimeout(() => {
      shownAt = Date.now();
      if (mounted.current) setActive(true);
    }, GLOW_THRESHOLD_MS);

    let value: T;
    let failure: unknown;
    let failed = false;
    try {
      value = await task;
    } catch (err) {
      failed = true;
      failure = err;
    }

    clearTimeout(timer);
    if (shownAt !== null) {
      const remain = GLOW_MIN_MS - (Date.now() - shownAt);
      if (remain > 0) await delay(remain);
    }

    pending.current -= 1;
    if (mounted.current && pending.current === 0) setActive(false);

    if (failed) throw failure;
    return value!;
  }, []);

  return { active, run };
}
