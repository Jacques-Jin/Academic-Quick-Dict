import { useEffect, useRef } from 'react';

export interface SweepLineProps {
  /** 单程时长；识别中循环扫，完成后单程扫过 */
  durationMs: number;
  /** 识别中：循环扫 */
  looping: boolean;
}

/** 图片上的竖直亮线：识别中从左到右循环扫，返回后单程扫过 */
export function SweepLine({ durationMs, looping }: SweepLineProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.animation = 'none';
    // 重新挂动画，保证每次识别都从左边缘起扫
    void node.offsetWidth;
    node.style.animation = looping
      ? `capture-sweep-loop ${durationMs}ms linear infinite`
      : `capture-sweep-once ${durationMs}ms ease-out 1 both`;
  }, [durationMs, looping]);

  return <div ref={ref} className="sweep-line" data-testid="sweep-line" data-looping={looping} />;
}
