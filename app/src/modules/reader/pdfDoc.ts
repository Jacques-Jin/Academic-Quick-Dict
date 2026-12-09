/** 阅读器只依赖这一层最小接口；测试里换成假文档，不必在 jsdom 里跑 pdf.js */

export interface PdfViewportLike {
  width: number;
  height: number;
  /** 6 个数的仿射矩阵 [a, b, c, d, e, f] */
  transform: number[];
}

export interface PdfTextItemLike {
  str: string;
  transform: number[];
  width: number;
  height?: number;
  /** 对应 styles 里的键；用来取替代字体族 */
  fontName?: string;
}

export interface PdfTextStyleLike {
  fontFamily?: string;
  ascent?: number;
  descent?: number;
}

export interface PdfTextContentLike {
  items: PdfTextItemLike[];
  styles?: Record<string, PdfTextStyleLike>;
}

export interface PdfPageLike {
  getViewport(options: { scale: number }): PdfViewportLike;
  render(params: { canvas: HTMLCanvasElement | null; viewport: PdfViewportLike }): {
    promise: Promise<void>;
    cancel?: () => void;
  };
  getTextContent(): Promise<PdfTextContentLike>;
}

export interface PdfDocLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  destroy(): Promise<void>;
}

export type PdfLoader = (url: string) => Promise<PdfDocLike>;

/** 浏览器里用 pdf.js 打开文献；worker 走 Vite 的资源地址 */
export const loadPdfDocument: PdfLoader = async (url) => {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const task = pdfjs.getDocument({ url, cMapPacked: true });
  const doc = (await task.promise) as unknown as PdfDocLike;
  // pdf.js 6 的 PDFDocumentProxy 没有 destroy()，销毁要落在 loadingTask 上
  let released = false;
  return Object.assign(doc, {
    destroy: async () => {
      if (released) return;
      released = true;
      await task.destroy();
    },
  });
};

/** 两个 6 数仿射矩阵相乘（先 m1 再 m2），与 pdf.js Util.transform 同义 */
export function multiplyMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}
