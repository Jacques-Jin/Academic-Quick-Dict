// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextLayer, type TextMeasurer } from '../src/components/reader/TextLayer';
import type { PdfTextItemLike, PdfViewportLike } from '../src/modules/reader/pdfDoc';

const viewport: PdfViewportLike = {
  width: 600,
  height: 800,
  transform: [1.2, 0, 0, -1.2, 0, 960],
};

/** 每个字符宽 0.5 字号；ascent/descent = 0.75 / 0.25 字号 */
const measure: TextMeasurer = (text, size) => ({
  width: text.length * size * 0.5,
  ascent: size * 0.75,
  descent: size * 0.25,
});

function spanOf(container: HTMLElement): HTMLElement {
  const span = container.querySelector('.text-layer__item');
  if (!span) throw new Error('没有文本层条目');
  return span as HTMLElement;
}

function scaleXOf(span: HTMLElement): number {
  const match = span.style.transform.match(/scaleX\(([\d.]+)\)/);
  if (!match) throw new Error(`没有 scaleX：${span.style.transform}`);
  return Number(match[1]);
}

describe('阅读器文本层定位（PRD 8.3）', () => {
  it('基线按替代字体实测 ascent 上移，行宽按 PDF 宽度以 scaleX 拟合', () => {
    const items: PdfTextItemLike[] = [
      { str: 'electrode is long', transform: [10, 0, 0, 10, 40, 700], width: 150 },
    ];
    const { container } = render(
      <TextLayer items={items} viewport={viewport} term="electrode" onSelect={() => undefined} measure={measure} />,
    );

    const span = spanOf(container);
    // 视口 scale 1.2：字高 12，基线 y=120，ascent 0.75×12=9
    expect(span.style.left).toBe('48px');
    expect(Number.parseFloat(span.style.top)).toBeCloseTo(111, 3);
    expect(span.style.fontSize).toBe('12px');
    expect(span.style.fontFamily).toBe('sans-serif');
    // PDF 记录宽 150 → 屏幕 180；替代字体量出 17×0.5×12=102
    expect(scaleXOf(span)).toBeCloseTo(180 / 102, 4);
    expect(span.querySelector('mark')?.textContent).toBe('electrode');
  });

  it('用 styles 里的字体族，拿不到度量时按 ascent 字段上移、不缩放', () => {
    const items: PdfTextItemLike[] = [
      { str: 'x', transform: [10, 0, 0, 10, 40, 700], width: 50, fontName: 'f2' },
    ];
    const { container } = render(
      <TextLayer
        items={items}
        styles={{ f2: { fontFamily: 'serif', ascent: 0.9 } }}
        viewport={viewport}
        term=""
        onSelect={() => undefined}
        measure={() => null}
      />,
    );

    const span = spanOf(container);
    expect(span.style.fontFamily).toBe('serif');
    expect(Number.parseFloat(span.style.top)).toBeCloseTo(120 - 12 * 0.9, 3);
    expect(span.style.transform).toBe('');
  });

  it('旋转文字按角度摆位，并在 transform 里带出旋转与缩放', () => {
    const items: PdfTextItemLike[] = [
      { str: 'figure label', transform: [0, 10, -10, 0, 40, 700], width: 60 },
    ];
    const { container } = render(
      <TextLayer items={items} viewport={viewport} term="" onSelect={() => undefined} measure={measure} />,
    );

    const span = spanOf(container);
    expect(Number.parseFloat(span.style.left)).toBeCloseTo(48 - 9, 3);
    expect(Number.parseFloat(span.style.top)).toBeCloseTo(120, 3);
    const rotate = span.style.transform.match(/rotate\((-?[\d.]+)rad\)/);
    expect(rotate).not.toBeNull();
    expect(Number(rotate![1])).toBeCloseTo(-Math.PI / 2, 4);
    // 缩放按 PDF 宽度拟合：60×1.2=72，替代字体量出 12×0.5×12=72，比例为 1 时不写 scaleX
    expect(span.style.transform).not.toContain('scaleX');
  });
});
