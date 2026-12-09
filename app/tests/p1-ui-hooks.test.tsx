// @vitest-environment jsdom
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastHost, toast, TOAST_MS } from '../src/components/shell/Toast';
import { useDebouncedValue } from '../src/hooks/useDebouncedValue';
import { FOCUS_SEARCH_EVENT, useEscapeChain, useGlobalShortcuts } from '../src/hooks/useGlobalShortcuts';
import { useGlowFlag } from '../src/hooks/useGlowFlag';
import { GLOW_MIN_MS, GLOW_THRESHOLD_MS, useGlowWait } from '../src/hooks/useGlowWait';

afterEach(() => {
  vi.useRealTimers();
  toast.clear();
});

describe('useDebouncedValue（PRD 3.2：120 ms 内刷新建议）', () => {
  it('119 ms 仍是旧值，120 ms 换成新值', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 120), {
      initialProps: { value: 'e' },
    });

    rerender({ value: 'ee' });
    act(() => {
      vi.advanceTimersByTime(119);
    });
    expect(result.current).toBe('e');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('ee');
  });

  it('连续输入会重置计时，只在停止后触发一次', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 120), {
      initialProps: { value: '' },
    });

    rerender({ value: 'e' });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    rerender({ value: 'ee' });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current).toBe('');

    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(result.current).toBe('ee');
  });
});

describe('useGlowWait（PRD 2.1 等待掩盖规则）', () => {
  it('未超过 200 ms 不亮线', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useGlowWait());
    let settle: (value: string) => void = () => {};
    const task = new Promise<string>((resolve) => {
      settle = resolve;
    });

    let running: Promise<string> = Promise.resolve('');
    act(() => {
      running = result.current.run(task);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GLOW_THRESHOLD_MS - 1);
    });
    expect(result.current.active).toBe(false);

    await act(async () => {
      settle('ok');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.active).toBe(false);
    await expect(running).resolves.toBe('ok');
  });

  it('超过 200 ms 亮线，且计算先返回时仍播满 400 ms', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useGlowWait());
    let settle: (value: string) => void = () => {};
    const task = new Promise<string>((resolve) => {
      settle = resolve;
    });

    let running: Promise<string> = Promise.resolve('');
    act(() => {
      running = result.current.run(task);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(GLOW_THRESHOLD_MS);
    });
    expect(result.current.active).toBe(true);

    await act(async () => {
      settle('ok');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.active).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(GLOW_MIN_MS - 1);
    });
    expect(result.current.active).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.active).toBe(false);
    await expect(running).resolves.toBe('ok');
  });

  it('计算比动画慢时亮线持续到返回', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useGlowWait());
    let settle: (value: string) => void = () => {};
    const task = new Promise<string>((resolve) => {
      settle = resolve;
    });

    let running: Promise<string> = Promise.resolve('');
    act(() => {
      running = result.current.run(task);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(result.current.active).toBe(true);

    await act(async () => {
      settle('slow');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.active).toBe(false);
    await expect(running).resolves.toBe('slow');
  });

  it('任务失败也会结束亮线并把错误抛回去', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useGlowWait());
    let fail: (reason: unknown) => void = () => {};
    const task = new Promise<string>((_resolve, reject) => {
      fail = reject;
    });

    let running: Promise<string> = Promise.resolve('');
    act(() => {
      running = result.current.run(task);
      running.catch(() => {});
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GLOW_THRESHOLD_MS);
    });
    expect(result.current.active).toBe(true);

    await act(async () => {
      fail(new Error('boom'));
      await vi.advanceTimersByTimeAsync(GLOW_MIN_MS);
    });
    expect(result.current.active).toBe(false);
    await expect(running).rejects.toThrow('boom');
  });
});

describe('useGlowFlag（由外部状态驱动的亮线）', () => {
  it('状态持续 200 ms 才亮，结束后至少保留 400 ms', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ source }) => useGlowFlag(source), {
      initialProps: { source: false },
    });

    rerender({ source: true });
    act(() => {
      vi.advanceTimersByTime(GLOW_THRESHOLD_MS - 1);
    });
    expect(result.current).toBe(false);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(true);

    rerender({ source: false });
    act(() => {
      vi.advanceTimersByTime(GLOW_MIN_MS - 1);
    });
    expect(result.current).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(false);
  });

  it('状态不到 200 ms 就结束时完全不亮', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ source }) => useGlowFlag(source), {
      initialProps: { source: false },
    });

    rerender({ source: true });
    act(() => {
      vi.advanceTimersByTime(150);
    });
    rerender({ source: false });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current).toBe(false);
  });
});

describe('useGlobalShortcuts（PRD 2.5）', () => {
  it('Ctrl+K 派发聚焦搜索事件', () => {
    const onFocus = vi.fn();
    window.addEventListener(FOCUS_SEARCH_EVENT, onFocus);
    renderHook(() => useGlobalShortcuts());

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    expect(onFocus).toHaveBeenCalledTimes(1);

    window.removeEventListener(FOCUS_SEARCH_EVENT, onFocus);
  });

  it('`/` 在输入框外聚焦搜索，在输入框内不抢焦点', async () => {
    const user = userEvent.setup();
    const onFocus = vi.fn();
    window.addEventListener(FOCUS_SEARCH_EVENT, onFocus);
    renderHook(() => useGlobalShortcuts());
    render(<input aria-label="别的输入框" />);

    await user.click(screen.getByLabelText('别的输入框'));
    await user.keyboard('/');
    expect(onFocus).not.toHaveBeenCalled();

    await user.click(document.body);
    await user.keyboard('/');
    expect(onFocus).toHaveBeenCalledTimes(1);

    window.removeEventListener(FOCUS_SEARCH_EVENT, onFocus);
  });

  it('Ctrl+1…5 交给导航回调', () => {
    const onNavigate = vi.fn();
    renderHook(() => useGlobalShortcuts({ onNavigate }));

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '6', ctrlKey: true }));

    expect(onNavigate.mock.calls.map((call) => call[0])).toEqual([1, 4]);
  });
});

describe('Esc 链（建议列表 → 抽屉 → 图钉）', () => {
  it('后注册的处理器先响应，未消费时继续向下', () => {
    const calls: string[] = [];
    const first = () => {
      calls.push('list');
      return false;
    };
    const second = () => {
      calls.push('drawer');
      return true;
    };

    function Chain({ enabled }: { enabled: boolean }) {
      useEscapeChain(first, true);
      useEscapeChain(second, enabled);
      return null;
    }

    const { rerender } = render(<Chain enabled />);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(calls).toEqual(['drawer']);

    calls.length = 0;
    rerender(<Chain enabled={false} />);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(calls).toEqual(['list']);
  });
});

describe('Toast（PRD 2.6：2.5 s 消失，错误带重试）', () => {
  it('成功提示 2.5 s 后自动消失', () => {
    vi.useFakeTimers();
    render(<ToastHost />);

    act(() => {
      toast.show('已加入生词本');
    });
    expect(screen.getByText('已加入生词本')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(TOAST_MS - 1);
    });
    expect(screen.getByText('已加入生词本')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('已加入生词本')).toBeNull();
  });

  it('错误提示带「重试」，点击后重跑回调并关闭', async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    render(<ToastHost />);

    act(() => {
      toast.show('词条读取失败', { tone: 'error', retry });
    });
    await user.click(screen.getByRole('button', { name: '重试' }));

    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('词条读取失败')).toBeNull();
  });
});
