import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useEscapeChain } from '../../hooks/useGlobalShortcuts';
import { rectFromPoints, scaleRect, type Point, type Rect } from '../../modules/capture/cropRect';
import type { CaptureImage } from '../../modules/ocr/types';

export interface CropBoxProps {
  image: CaptureImage;
  /** 确认时给的是相对原图的矩形 */
  onConfirm: (rect: Rect) => void;
  onCancel: () => void;
  /** 确认后的闪光阶段：不再响应拖拽与按键 */
  frozen?: boolean;
}

/** 裁剪框：亮线边框、四角发光手柄、右下角尺寸读数；Enter 或双击确认，Esc 取消 */
export function CropBox({ image, onConfirm, onCancel, frozen = false }: CropBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [start, setStart] = useState<Point | null>(null);
  const [box, setBox] = useState<Rect | null>(null);
  const scale = useRef(1);

  const toLocal = useCallback(
    (event: ReactPointerEvent): Point => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return { x: event.clientX, y: event.clientY };
      scale.current = image.width / rect.width;
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    },
    [image.width],
  );

  const confirm = useCallback(() => {
    if (!box) return;
    // 选区是否够大由取词流程统一判断并提示
    onConfirm(scaleRect(box, scale.current));
  }, [box, onConfirm]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (frozen || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = toLocal(event);
    setStart(point);
    setBox(rectFromPoints(point, point));
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (frozen || !start) return;
    setBox(rectFromPoints(start, toLocal(event)));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (frozen || !start) return;
    setBox(rectFromPoints(start, toLocal(event)));
    setStart(null);
  };

  useEffect(() => {
    if (frozen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        confirm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirm, frozen]);

  useEscapeChain(
    useCallback(() => {
      if (frozen) return false;
      onCancel();
      return true;
    }, [frozen, onCancel]),
    !frozen,
    -5,
  );

  const display = box ? scaleRect(box, scale.current) : null;
  const readout = display ? `${Math.round(display.width)} x ${Math.round(display.height)}` : '';

  return (
    <div
      ref={containerRef}
      className={frozen ? 'crop-box crop-box--flash' : 'crop-box'}
      data-testid="crop-box"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDoubleClick={confirm}
    >
      <img className="crop-box__image" src={image.url} alt="待框选的截图" draggable={false} />
      {box ? (
        <div
          className="crop-box__selection"
          data-testid="crop-selection"
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
        >
          <span className="crop-box__handle crop-box__handle--nw" />
          <span className="crop-box__handle crop-box__handle--ne" />
          <span className="crop-box__handle crop-box__handle--sw" />
          <span className="crop-box__handle crop-box__handle--se" />
          <span className="crop-box__size">{readout}</span>
        </div>
      ) : null}
      {start ? <span className="crop-box__hint">松开后按 Enter 或双击确认</span> : null}
    </div>
  );
}
