// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOT_MS, BootOverlay } from '../src/components/shell/BootOverlay';

const bootCss = readFileSync(resolve(__dirname, '../src/styles/boot.css'), 'utf8');
const tokensCss = readFileSync(resolve(__dirname, '../src/styles/tokens.css'), 'utf8');

/** 取某个 @keyframes 块里的百分比（按出现顺序） */
function keyframeStops(name: string): number[] {
  const block = bootCss.match(new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`));
  if (!block) throw new Error(`boot.css 里没有 @keyframes ${name}`);
  return [...block[1].matchAll(/(\d+(?:\.\d+)?)%/g)].map((match) => Number(match[1]));
}

function bootTokenMs(): number {
  const match = tokensCss.match(/--boot-ms:\s*(\d+)ms/);
  if (!match) throw new Error('tokens.css 里没有 --boot-ms');
  return Number(match[1]);
}

describe('启动遮罩（A1）', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('挂载时四拍的元素都在，且对读屏隐藏', () => {
    const { container } = render(<BootOverlay />);
    const overlay = screen.getByTestId('boot-overlay');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelectorAll('.boot-overlay__half')).toHaveLength(2);
    expect(container.querySelector('.boot-overlay__line')).not.toBeNull();
    expect(container.querySelector('.boot-overlay__dot')).not.toBeNull();
  });

  it('到点卸载，总长等于 BOOT_MS', () => {
    render(<BootOverlay />);
    expect(screen.queryByTestId('boot-overlay')).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(BOOT_MS - 1);
    });
    expect(screen.queryByTestId('boot-overlay')).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('boot-overlay')).toBeNull();
  });

  it('总长落在 PRD 的 380–500 ms 内，且与 --boot-ms 一致', () => {
    expect(BOOT_MS).toBeGreaterThanOrEqual(380);
    expect(BOOT_MS).toBeLessThanOrEqual(500);
    expect(bootTokenMs()).toBe(BOOT_MS);
  });

  it('四拍按 点 → 线 → 展开 → 淡入 的顺序推进', () => {
    const dot = keyframeStops('boot-dot');
    const line = keyframeStops('boot-line');
    const open = keyframeStops('boot-open');
    const content = keyframeStops('boot-content');

    // 第 1 拍：亮点先亮起，此时亮线还没开始长
    expect(Math.max(...dot.filter((stop) => stop <= 19))).toBe(19);
    expect(line).toContain(19);
    // 第 2 拍：亮线在第 1 拍之后长满
    expect(Math.max(...line)).toBe(100);
    expect(line.indexOf(57)).toBeGreaterThan(line.indexOf(19));
    // 第 3 拍：展开从亮线长满之后开始
    expect(open).toContain(57);
    expect(open).toContain(86);
    // 第 4 拍：内容淡入从展开结束之后开始
    expect(content).toContain(86);
    expect(content).toContain(100);
  });

  it('四个关键帧都用 --boot-ms，且遮罩与内容淡入挂在同一时长上', () => {
    for (const name of ['boot-dot', 'boot-line', 'boot-open', 'boot-content']) {
      expect(bootCss).toMatch(new RegExp(`animation: ${name} var\\(--boot-ms\\)`));
    }
    expect(bootCss).toMatch(/\.app-main,\s*\n\.dock \{\s*\n\s*animation: boot-content var\(--boot-ms\)/);
  });

  it('减少动效时亮线静止、只留淡入', () => {
    const reduced = bootCss.slice(bootCss.indexOf('@media (prefers-reduced-motion: reduce)'));
    // 亮线、亮点与上下两片都不再动
    expect(reduced).toMatch(/\.boot-overlay__half,\s*\n\s*\.boot-overlay__line,\s*\n\s*\.boot-overlay__dot \{\s*\n\s*animation: none;/);
    // 遮罩整体淡出、内容淡入
    expect(reduced).toMatch(/animation: boot-fade-out var\(--boot-ms\)/);
    expect(reduced).toMatch(/animation: boot-fade-in var\(--boot-ms\)/);
    // 没有任何扫动：减少动效分支里不出现 scaleX / translateX
    const branch = reduced.slice(0, reduced.indexOf('html[data-motion'));
    expect(branch).not.toMatch(/scaleX|translateX/);
  });

  it('设置里的「减弱」档与系统的减少动效一致', () => {
    const setting = bootCss.slice(bootCss.indexOf("html[data-motion='reduced']"));
    expect(setting).toMatch(/animation: boot-fade-out var\(--boot-ms\)/);
    expect(setting).toMatch(/animation: boot-fade-in var\(--boot-ms\)/);
    expect(setting).toMatch(/animation: none;/);
    expect(setting).not.toMatch(/scaleX|translateX/);
  });

  it('「关闭」档不留遮罩：动效全停时 BootOverlay 仍然到点卸载', () => {
    document.documentElement.dataset.motion = 'off';
    render(<BootOverlay />);
    act(() => {
      vi.advanceTimersByTime(BOOT_MS);
    });
    expect(screen.queryByTestId('boot-overlay')).toBeNull();
    delete document.documentElement.dataset.motion;
  });
});
