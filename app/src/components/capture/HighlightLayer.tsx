import { useState } from 'react';
import type { Match, OcrToken } from '../../modules/ocr/match';
import { WordTooltip } from './WordTooltip';

export interface HighlightLayerProps {
  matches: Match[];
  fallback: OcrToken[];
  /** 图片显示宽度 / 图片实际宽度 */
  scale: number;
  /** 已点亮的命中框数量（扫描线揭示） */
  revealed: number;
  onPick: (match: Match) => void;
  onFallback: (token: OcrToken) => void;
}

interface Hover {
  term: string;
  zh?: string;
  fallback: boolean;
  x: number;
  y: number;
}

/** bbox → 绝对定位框：命中词暖色底加下划线，未命中词淡灰虚框 */
export function HighlightLayer({ matches, fallback, scale, revealed, onPick, onFallback }: HighlightLayerProps) {
  const [hover, setHover] = useState<Hover | null>(null);

  const place = (bbox: { x: number; y: number; width: number; height: number }, term: string, zh?: string, isFallback = false) =>
    setHover({
      term,
      zh,
      fallback: isFallback,
      x: bbox.x * scale,
      y: Math.max(0, bbox.y * scale - 4),
    });

  return (
    <div className="highlight-layer" data-testid="highlight-layer">
      {matches.map((match, index) => (
        <button
          key={`${match.id}-${index}`}
          type="button"
          className="hit"
          data-hit="true"
          data-revealed={index < revealed ? 'true' : 'false'}
          aria-label={`${match.text}：${match.term_zh}`}
          style={{
            left: match.bbox.x * scale,
            top: match.bbox.y * scale,
            width: match.bbox.width * scale,
            height: match.bbox.height * scale,
          }}
          onClick={() => onPick(match)}
          onPointerEnter={() => place(match.bbox, match.term, match.term_zh)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => place(match.bbox, match.term, match.term_zh)}
          onBlur={() => setHover(null)}
        />
      ))}

      {fallback.map((token, index) => (
        <button
          key={`fallback-${index}`}
          type="button"
          className="hit hit--fallback"
          data-fallback="true"
          aria-label={`${token.raw}：未收录，点击兜底查询`}
          style={{
            left: token.bbox.x * scale,
            top: token.bbox.y * scale,
            width: token.bbox.width * scale,
            height: token.bbox.height * scale,
          }}
          onClick={() => onFallback(token)}
          onPointerEnter={() => place(token.bbox, token.raw, undefined, true)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => place(token.bbox, token.raw, undefined, true)}
          onBlur={() => setHover(null)}
        />
      ))}

      {hover ? <WordTooltip term={hover.term} zh={hover.zh} fallback={hover.fallback} x={hover.x} y={hover.y} /> : null}
    </div>
  );
}
