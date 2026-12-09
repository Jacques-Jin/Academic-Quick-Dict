import { useEffect, useState } from 'react';

/** 输入停止 delayMs 后才把值交给下游（PRD 3.2：120 ms 内刷新建议） */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
