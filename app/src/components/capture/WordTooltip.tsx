export interface WordTooltipProps {
  term: string;
  /** 一行释义；未命中词没有释义 */
  zh?: string;
  /** 未命中词提示走兜底查询 */
  fallback?: boolean;
  /** 相对图片区的位置 */
  x: number;
  y: number;
}

/** 悬停提示：词 + 一行释义；未命中词提示可点走兜底 */
export function WordTooltip({ term, zh, fallback = false, x, y }: WordTooltipProps) {
  return (
    <div className="word-tooltip" role="tooltip" style={{ left: x, top: y }}>
      <span className="word-tooltip__term">{term}</span>
      {zh ? <span className="word-tooltip__zh">{zh}</span> : null}
      {fallback ? <span className="word-tooltip__hint">点击用 ECDICT 兜底查询</span> : null}
    </div>
  );
}
