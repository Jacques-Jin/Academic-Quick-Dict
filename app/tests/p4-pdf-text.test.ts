import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CORPUS_ROOT } from '../server/config';
import { NO_TEXT_PAGE_CHARS, extractPdf, hasNoTextLayer, joinTextItems } from '../server/services/scan/pdfText';
import { listCorpusFiles } from '../server/services/scan/scanner';
import { makePdf } from './helpers/pdf';
import { makeTempDir, removeDir } from './helpers/temp';

function item(str: string, x: number, y: number, width: number, hasEOL = false) {
  return { str, transform: [12, 0, 0, 12, x, y], width, hasEOL };
}

describe('文本块拼接', () => {
  it('同一行内间隔够大才补空格', () => {
    expect(joinTextItems([item('dry', 0, 700, 20), item('electrodes', 40, 700, 60)])).toBe('dry electrodes');
    expect(joinTextItems([item('electro', 0, 700, 40), item('des', 40, 700, 20)])).toBe('electrodes');
  });

  it('换行补换行符', () => {
    expect(joinTextItems([item('first', 0, 700, 30, true), item('second', 0, 680, 40)])).toBe('first\nsecond');
  });

  it('行尾连字符与下一行小写开头拼成一个词', () => {
    expect(joinTextItems([item('Protec-', 0, 700, 40, true), item('tion', 0, 680, 30)])).toBe('Protection');
  });

  it('行尾连字符后接大写不拼接', () => {
    expect(joinTextItems([item('results-', 0, 700, 40, true), item('Next', 0, 680, 30)])).toBe('results-\nNext');
  });

  it('空文本块只贡献换行', () => {
    expect(joinTextItems([item('a', 0, 700, 10), item('', 0, 700, 0, true), item('b', 0, 680, 10)])).toBe('a\nb');
  });
});

describe('PDF 取文本', () => {
  let dir: string;

  beforeAll(() => {
    dir = makeTempDir('pdf-text');
  });

  afterAll(() => {
    removeDir(dir);
  });

  it('带文本层的 PDF 能取出文本与页数', async () => {
    const file = path.join(dir, 'text.pdf');
    fs.writeFileSync(file, makePdf('The electrode impedance was measured.'));

    const pdf = await extractPdf(file);
    expect(pdf.pageCount).toBe(1);
    expect(pdf.pages).toHaveLength(1);
    expect(pdf.pages[0].text).toContain('electrode impedance');
    expect(pdf.charCount).toBeGreaterThan(NO_TEXT_PAGE_CHARS);
    expect(hasNoTextLayer(pdf.pages)).toBe(false);
  });

  it('没有文本层的 PDF 判定为跳过', async () => {
    const file = path.join(dir, 'blank.pdf');
    fs.writeFileSync(file, makePdf(''));

    const pdf = await extractPdf(file);
    expect(pdf.pageCount).toBe(1);
    expect(pdf.charCount).toBe(0);
    expect(hasNoTextLayer(pdf.pages)).toBe(true);
  });

  it('损坏的文件抛错，交给调用方计入解析失败', async () => {
    const file = path.join(dir, 'broken.pdf');
    fs.writeFileSync(file, Buffer.from('not a pdf at all'));

    await expect(extractPdf(file)).rejects.toThrow();
  });

  it('真实文献能取出文本与页码，单篇耗时在预期量级', async () => {
    const pdfs = listCorpusFiles([DEFAULT_CORPUS_ROOT], false);
    expect(pdfs.length).toBe(190);

    const sample = pdfs.slice(0, 2);
    for (const file of sample) {
      const startedAt = performance.now();
      const pdf = await extractPdf(file.abs);
      const ms = performance.now() - startedAt;
      console.log(`[pdf] ${file.path} → ${pdf.pageCount} 页 / ${pdf.charCount} 字符 / ${ms.toFixed(0)} ms`);

      expect(pdf.pageCount).toBeGreaterThan(0);
      expect(pdf.pages.map((page) => page.page)).toEqual(
        Array.from({ length: pdf.pageCount }, (_, index) => index + 1),
      );
      expect(pdf.charCount).toBeGreaterThan(1000);
      expect(hasNoTextLayer(pdf.pages)).toBe(false);
      expect(ms).toBeLessThan(20_000);
    }
  });
});
