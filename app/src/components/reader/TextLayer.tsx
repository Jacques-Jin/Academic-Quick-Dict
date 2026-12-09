import type { MouseEvent, TouchEvent } from 'react';
import { splitByTerm } from '../../lib/termFind';
import {
  multiplyMatrix,
  type PdfTextItemLike,
  type PdfTextStyleLike,
  type PdfViewportLike,
} from '../../modules/reader/pdfDoc';

export interface TextMeasure {
  width: number;
  ascent: number;
  descent: number;
}

/** 测量替代字体下的文字宽度与上下沿；拿不到 2D 上下文时返回 null（测试环境） */
export type TextMeasurer = (text: string, size: number, family: string) => TextMeasure | null;

let measureCtx: CanvasRenderingContext2D | null = null;
let measureReady = false;

export function measureWithCanvas(text: string, size: number, family: string): TextMeasure | null {
  if (!measureReady) {
    measureReady = true;
    try {
      measureCtx = document.createElement('canvas').getContext('2d');
    } catch {
      measureCtx = null;
    }
  }
  if (!measureCtx) return null;
  measureCtx.font = `${size}px ${family}`;
  const metrics = measureCtx.measureText(text);
  return {
    width: metrics.width,
    ascent: metrics.fontBoundingBoxAscent ?? 0,
    descent: Math.abs(metrics.fontBoundingBoxDescent ?? 0),
  };
}

/** ascent 占比按字体族缓存一次（pdf.js 的文本层同样只算一次） */
const ascentCaches = new WeakMap<TextMeasurer, Map<string, number>>();

function ascentRatioOf(family: string, measure: TextMeasurer, style?: PdfTextStyleLike): number {
  let cache = ascentCaches.get(measure);
  if (!cache) {
    cache = new Map();
    ascentCaches.set(measure, cache);
  }
  const cached = cache.get(family);
  if (cached !== undefined) return cached;

  const metrics = measure('', 50, family);
  const ratio =
    metrics && metrics.ascent > 0 ? metrics.ascent / (metrics.ascent + metrics.descent) : (style?.ascent ?? 0.8);
  cache.set(family, ratio);
  return ratio;
}

export interface TextLayerProps {
  items: PdfTextItemLike[];
  /** getTextContent().styles：fontName → 字体族与度量 */
  styles?: Record<string, PdfTextStyleLike>;
  viewport: PdfViewportLike;
  /** 要高亮的命中词；为空则不高亮 */
  term: string;
  onSelect: (text: string) => void;
  /** 测量替代字体；测试里注入固定值 */
  measure?: TextMeasurer;
}

interface PlacedItem {
  key: number;
  text: string;
  left: number;
  top: number;
  fontSize: number;
  family: string;
  angle: number;
  scaleX: number;
}

/**
 * 与 pdf.js 文本层同一套算法：基线按替代字体实测 ascent 上移，
 * 行宽按 PDF 记录的宽度做 scaleX 拟合，避免替代字体字宽不同导致高亮越往后越偏。
 */
function place(
  items: PdfTextItemLike[],
  styles: Record<string, PdfTextStyleLike>,
  viewport: PdfViewportLike,
  measure: TextMeasurer,
): PlacedItem[] {
  const scaled = Math.hypot(viewport.transform[0], viewport.transform[1]) || 1;
  const placed: PlacedItem[] = [];

  items.forEach((item, index) => {
    if (typeof item.str !== 'string' || item.str === '') return;
    if (!Array.isArray(item.transform) || item.transform.length < 6) return;

    const m = multiplyMatrix(viewport.transform, item.transform);
    const fontSize = Math.hypot(m[2], m[3]) || 10;
    const angle = Math.atan2(m[1], m[0]);
    const style = item.fontName ? styles[item.fontName] : undefined;
    const family = style?.fontFamily ?? 'sans-serif';
    const ascent = fontSize * ascentRatioOf(family, measure, style);

    const expected = (item.width ?? 0) * scaled;
    const metrics = measure(item.str, fontSize, family);
    const scaleX = metrics && metrics.width > 0 && expected > 0 ? expected / metrics.width : 1;

    placed.push({
      key: index,
      text: item.str,
      left: m[4] + ascent * Math.sin(angle),
      top: m[5] - ascent * Math.cos(angle),
      fontSize,
      family,
      angle,
      scaleX,
    });
  });
  return placed;
}

function transformOf(item: PlacedItem): string | undefined {
  const parts: string[] = [];
  if (item.angle) parts.push(`rotate(${item.angle}rad)`);
  if (item.scaleX !== 1) parts.push(`scaleX(${item.scaleX})`);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/** 文本层：按 pdf.js 的定位摆出可选择的文字，命中词包 <mark> */
export function TextLayer({
  items,
  styles = {},
  viewport,
  term,
  onSelect,
  measure = measureWithCanvas,
}: TextLayerProps) {
  const placed = place(items, styles, viewport, measure);

  const emitSelection = (): void => {
    const text = window.getSelection()?.toString().trim() ?? '';
    if (text !== '') onSelect(text);
  };

  const onPointerUp = (_event: MouseEvent | TouchEvent): void => emitSelection();

  return (
    <div
      className="text-layer"
      data-testid="text-layer"
      style={{ width: viewport.width, height: viewport.height }}
      onMouseUp={onPointerUp}
      onTouchEnd={onPointerUp}
    >
      {placed.map((item) => (
        <span
          key={item.key}
          className="text-layer__item"
          style={{
            left: item.left,
            top: item.top,
            fontSize: item.fontSize,
            fontFamily: item.family,
            transform: transformOf(item),
          }}
        >
          {splitByTerm(item.text, term).map((segment, index) =>
            segment.hit ? (
              <mark key={index} className="text-layer__mark">
                {segment.text}
              </mark>
            ) : (
              <span key={index}>{segment.text}</span>
            ),
          )}
        </span>
      ))}
    </div>
  );
}
