export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Bounds {
  width: number;
  height: number;
}

/** 小于这个尺寸的框视为误触，不触发识别 */
export const MIN_CROP_PX = 8;

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** 把矩形收进图片范围内；完全在范围外的框会得到 0 尺寸 */
export function clampRect(rect: Rect, bounds: Bounds): Rect {
  const x0 = Math.min(Math.max(rect.x, 0), bounds.width);
  const y0 = Math.min(Math.max(rect.y, 0), bounds.height);
  const x1 = Math.min(Math.max(rect.x + rect.width, 0), bounds.width);
  const y1 = Math.min(Math.max(rect.y + rect.height, 0), bounds.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function isUsableRect(rect: Rect, min = MIN_CROP_PX): boolean {
  return rect.width >= min && rect.height >= min;
}

export function rectContains(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

export function unionRect(a: Rect, b: Rect): Rect {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.width, b.x + b.width);
  const y1 = Math.max(a.y + a.height, b.y + b.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** 显示坐标 → 图片坐标 */
export function scaleRect(rect: Rect, scale: number): Rect {
  return {
    x: rect.x * scale,
    y: rect.y * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

/** OCR 裁图需要整数像素 */
export function roundRect(rect: Rect): Rect {
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  return {
    x,
    y,
    width: Math.max(1, Math.round(rect.x + rect.width) - x),
    height: Math.max(1, Math.round(rect.y + rect.height) - y),
  };
}

export function rectsOverlap(a: Rect, b: Rect, tolerance = 0): boolean {
  return (
    a.x < b.x + b.width + tolerance &&
    b.x < a.x + a.width + tolerance &&
    a.y < b.y + b.height + tolerance &&
    b.y < a.y + a.height + tolerance
  );
}
