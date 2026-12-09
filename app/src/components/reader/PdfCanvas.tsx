import { useEffect, useRef } from 'react';
import type { PdfPageLike, PdfTextItemLike, PdfTextStyleLike, PdfViewportLike } from '../../modules/reader/pdfDoc';
import { TextLayer } from './TextLayer';

export interface PdfCanvasProps {
  page: PdfPageLike;
  viewport: PdfViewportLike;
  items: PdfTextItemLike[];
  styles?: Record<string, PdfTextStyleLike>;
  term: string;
  onSelect: (text: string) => void;
}

/** 一页：canvas 画页面，文本层叠在上面供选择与高亮 */
export function PdfCanvas({ page, viewport, items, styles, term, onSelect }: PdfCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    const task = page.render({ canvas, viewport });
    // 换页或缩放时取消上一次渲染，pdf.js 会用 RenderingCancelledException 拒绝
    task.promise.catch(() => undefined);
    return () => {
      task.cancel?.();
    };
  }, [page, viewport]);

  return (
    <div className="pdf-canvas" style={{ width: viewport.width, height: viewport.height }}>
      <canvas
        ref={canvasRef}
        className="pdf-canvas__canvas"
        style={{ width: viewport.width, height: viewport.height }}
      />
      <TextLayer items={items} styles={styles} viewport={viewport} term={term} onSelect={onSelect} />
    </div>
  );
}
