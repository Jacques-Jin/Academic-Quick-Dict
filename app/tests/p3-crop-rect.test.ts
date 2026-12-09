import { describe, expect, it } from 'vitest';
import {
  MIN_CROP_PX,
  clampRect,
  isUsableRect,
  rectContains,
  rectFromPoints,
  rectsOverlap,
  roundRect,
  scaleRect,
  unionRect,
} from '../src/modules/capture/cropRect';

describe('裁剪矩形', () => {
  it('由任意方向的拖拽两点得到规整矩形', () => {
    expect(rectFromPoints({ x: 30, y: 40 }, { x: 10, y: 12 })).toEqual({
      x: 10,
      y: 12,
      width: 20,
      height: 28,
    });
    expect(rectFromPoints({ x: 10, y: 12 }, { x: 30, y: 40 })).toEqual({
      x: 10,
      y: 12,
      width: 20,
      height: 28,
    });
  });

  it('收进图片范围，完全出界的框变成 0 尺寸', () => {
    const bounds = { width: 200, height: 100 };
    expect(clampRect({ x: -20, y: -10, width: 60, height: 40 }, bounds)).toEqual({
      x: 0,
      y: 0,
      width: 40,
      height: 30,
    });
    expect(clampRect({ x: 180, y: 90, width: 60, height: 40 }, bounds)).toEqual({
      x: 180,
      y: 90,
      width: 20,
      height: 10,
    });
    expect(clampRect({ x: 300, y: 300, width: 60, height: 40 }, bounds)).toEqual({
      x: 200,
      y: 100,
      width: 0,
      height: 0,
    });
  });

  it('过小的框不算有效选区', () => {
    expect(isUsableRect({ x: 0, y: 0, width: MIN_CROP_PX, height: MIN_CROP_PX })).toBe(true);
    expect(isUsableRect({ x: 0, y: 0, width: MIN_CROP_PX - 1, height: 40 })).toBe(false);
    expect(isUsableRect({ x: 0, y: 0, width: 40, height: 0 })).toBe(false);
  });

  it('包含判断含边界', () => {
    const rect = { x: 10, y: 10, width: 20, height: 20 };
    expect(rectContains(rect, { x: 10, y: 10 })).toBe(true);
    expect(rectContains(rect, { x: 30, y: 30 })).toBe(true);
    expect(rectContains(rect, { x: 31, y: 30 })).toBe(false);
  });

  it('合并两个矩形得到外接框', () => {
    expect(
      unionRect({ x: 10, y: 10, width: 20, height: 10 }, { x: 40, y: 5, width: 10, height: 30 }),
    ).toEqual({ x: 10, y: 5, width: 40, height: 30 });
  });

  it('显示坐标按缩放换算成图片坐标', () => {
    expect(scaleRect({ x: 10, y: 20, width: 30, height: 40 }, 2)).toEqual({
      x: 20,
      y: 40,
      width: 60,
      height: 80,
    });
  });

  it('取整后仍是正尺寸', () => {
    expect(roundRect({ x: 10.4, y: 10.6, width: 20.2, height: 20.1 })).toEqual({
      x: 10,
      y: 11,
      width: 21,
      height: 20,
    });
    expect(roundRect({ x: 10.2, y: 10.2, width: 0.2, height: 0.2 })).toEqual({
      x: 10,
      y: 10,
      width: 1,
      height: 1,
    });
  });

  it('相交判断可带容差', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(rectsOverlap(a, { x: 9, y: 9, width: 5, height: 5 })).toBe(true);
    expect(rectsOverlap(a, { x: 11, y: 0, width: 5, height: 5 })).toBe(false);
    expect(rectsOverlap(a, { x: 11, y: 0, width: 5, height: 5 }, 2)).toBe(true);
  });
});
