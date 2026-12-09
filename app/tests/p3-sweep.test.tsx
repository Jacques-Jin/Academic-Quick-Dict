// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REVEAL_INTERVAL_MS,
  SWEEP_MAX_MS,
  SWEEP_MIN_MS,
  revealAt,
  sweepDuration,
  useSweep,
} from '../src/hooks/useSweep';

describe('扫描时长', () => {
  it('按词数落在 300–900 ms', () => {
    expect(sweepDuration(0)).toBe(SWEEP_MIN_MS);
    expect(sweepDuration(1)).toBe(SWEEP_MIN_MS);
    expect(sweepDuration(5)).toBe(SWEEP_MIN_MS);
    expect(sweepDuration(6)).toBe(360);
    expect(sweepDuration(14)).toBe(840);
    expect(sweepDuration(15)).toBe(SWEEP_MAX_MS);
    expect(sweepDuration(200)).toBe(SWEEP_MAX_MS);
  });

  it('第 n 个框在 n × 30 ms 点亮', () => {
    expect(revealAt(0)).toBe(0);
    expect(revealAt(3)).toBe(3 * REVEAL_INTERVAL_MS);
  });
});

describe('useSweep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('未激活时全部点亮', () => {
    const { result } = renderHook(() => useSweep(4, false));
    expect(result.current.revealed).toBe(4);
    expect(result.current.finished).toBe(true);
  });

  it('激活后每 30 ms 点亮一个，直到全部点亮', () => {
    const { result } = renderHook(() => useSweep(3, true));
    expect(result.current.revealed).toBe(0);
    expect(result.current.finished).toBe(false);

    act(() => {
      vi.advanceTimersByTime(REVEAL_INTERVAL_MS);
    });
    expect(result.current.revealed).toBe(1);

    act(() => {
      vi.advanceTimersByTime(REVEAL_INTERVAL_MS * 2);
    });
    expect(result.current.revealed).toBe(3);
    expect(result.current.finished).toBe(true);
    expect(result.current.durationMs).toBe(sweepDuration(3));
  });

  it('没有命中词时直接算完成', () => {
    const { result } = renderHook(() => useSweep(0, true));
    expect(result.current.revealed).toBe(0);
    expect(result.current.finished).toBe(true);
  });

  it('卸载后不再推进', () => {
    const { result, unmount } = renderHook(() => useSweep(5, true));
    unmount();
    act(() => {
      vi.advanceTimersByTime(REVEAL_INTERVAL_MS * 5);
    });
    expect(result.current.revealed).toBe(0);
  });
});
