import { useEffect, useState } from 'react';

/** PRD 2.1：启动序列总长 420 ms（380–500 ms 区间内），与 tokens.css 的 --boot-ms 一致 */
export const BOOT_MS = 420;

/**
 * 启动遮罩（定稿）：四拍「点 → 线 → 展开 → 淡入」由 boot.css 的关键帧承担，
 * 这里只负责挂载与到点卸载；减少动效时 boot.css 换成「亮线静止 + 淡入」。
 * 索引未就绪时由搜索页的骨架与呼吸亮线接手，这里只负责掩盖首屏。
 */
export function BootOverlay({ durationMs = BOOT_MS }: { durationMs?: number }) {
  const [done, setDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDone(true), durationMs);
    return () => clearTimeout(timer);
  }, [durationMs]);

  if (done) return null;

  return (
    <div className="boot-overlay" data-testid="boot-overlay" aria-hidden="true">
      <div className="boot-overlay__half boot-overlay__half--top" />
      <div className="boot-overlay__half boot-overlay__half--bottom" />
      <div className="boot-overlay__track">
        <div className="boot-overlay__line" />
        <div className="boot-overlay__dot" />
      </div>
    </div>
  );
}
