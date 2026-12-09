import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pdfjsRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
// Node 端 pdfjs 用 fs.readFile 读这两个目录，必须是普通路径且以 / 结尾
const CMAP_URL = path.join(pdfjsRoot, 'cmaps') + '/';
const STANDARD_FONT_URL = path.join(pdfjsRoot, 'standard_fonts') + '/';

/** 单页字符数低于这个值就认为这一页没有可用文本层 */
export const NO_TEXT_PAGE_CHARS = 20;

export interface PdfPageText {
  page: number;
  text: string;
  /** 非空白字符数 */
  charCount: number;
}

export interface PdfText {
  pages: PdfPageText[];
  pageCount: number;
  charCount: number;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  hasEOL?: boolean;
}

function countChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

/**
 * 按文本块的位置拼页文本：同一行内只有间隔足够大才补空格，
 * 否则会把被拆开的单词（如 electro + encephalography）拼不回去。
 * 行尾连字符且下一行首字母小写时按断词拼接（Protec- / tion → Protection）。
 */
export function joinTextItems(items: TextItemLike[]): string {
  let out = '';
  let prev: { x: number; y: number; width: number; size: number } | null = null;

  for (const item of items) {
    const str = item.str ?? '';
    const [a = 0, b = 0, , , x = 0, y = 0] = item.transform ?? [];
    const size = Math.hypot(a, b) || 10;

    if (str !== '') {
      const lineBreak = prev !== null && Math.abs(y - prev.y) > Math.max(prev.size, size) * 0.5;
      if (prev === null || lineBreak) {
        if (/[-­]\s*$/u.test(out) && /^\p{Ll}/u.test(str)) {
          out = out.replace(/[-­]\s*$/u, '');
          out += str;
        } else {
          out += prev === null ? str : `\n${str}`;
        }
      } else {
        const gap = x - (prev.x + prev.width);
        const needsSpace = gap > size * 0.15 && !out.endsWith(' ') && !str.startsWith(' ');
        out += `${needsSpace ? ' ' : ''}${str}`;
      }
      prev = { x, y, width: item.width ?? 0, size };
    }

    if (item.hasEOL) {
      out += '\n';
      prev = null;
    }
  }

  return out;
}

/** pdf.js legacy 逐页取文本；解析失败直接抛错，由调用方计入解析失败数 */
export async function extractPdf(file: string): Promise<PdfText> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(file));
  const task = getDocument({
    data,
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: STANDARD_FONT_URL,
    verbosity: 0,
  });

  // 解析失败时 task.promise 就 reject 了，但 worker 仍要销毁，否则它稍后会再抛一次未处理的错误
  let doc: Awaited<typeof task.promise> | null = null;
  try {
    doc = await task.promise;
    const pages: PdfPageText[] = [];
    for (let pageNo = 1; pageNo <= doc.numPages; pageNo += 1) {
      const page = await doc.getPage(pageNo);
      const content = await page.getTextContent();
      const text = joinTextItems(content.items as TextItemLike[]);
      pages.push({ page: pageNo, text, charCount: countChars(text) });
      page.cleanup();
    }
    return {
      pages,
      pageCount: doc.numPages,
      charCount: pages.reduce((sum, page) => sum + page.charCount, 0),
    };
  } finally {
    if (doc) await doc.cleanup().catch(() => undefined);
    await task.destroy().catch(() => undefined);
  }
}

/** 每一页都没有可用文本层 → 扫描版 PDF，计入跳过数 */
export function hasNoTextLayer(pages: PdfPageText[]): boolean {
  return pages.every((page) => page.charCount < NO_TEXT_PAGE_CHARS);
}
