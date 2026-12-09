import Tesseract from 'tesseract.js';
import type { OcrWord } from './types';

export type { OcrWord } from './types';

export interface CreateOcrWorkerOptions {
  langs?: string[];
  langPath: string;
  corePath?: string;
  workerPath?: string;
  cachePath?: string;
  gzip?: boolean;
  /** 创建超时（毫秒） */
  timeoutMs?: number;
}

/** 创建 OCR worker；浏览器端需传 workerPath/corePath，Node 端省略 */
export async function createOcrWorker(options: CreateOcrWorkerOptions): Promise<Tesseract.Worker> {
  const {
    langs = ['eng'],
    langPath,
    corePath,
    workerPath,
    cachePath,
    gzip = false,
    timeoutMs = 30_000,
  } = options;
  const workerOptions: Partial<Tesseract.WorkerOptions> = { langPath, gzip };
  if (corePath) workerOptions.corePath = corePath;
  if (workerPath) workerOptions.workerPath = workerPath;
  if (cachePath) workerOptions.cachePath = cachePath;

  // tesseract.js v7 的 createWorker 把 loadLanguage / initialize 的失败吞掉（.catch(() => {})），
  // 核心 wasm 初始化失败时 worker 更是连消息都不回，两种情况都既不 resolve 也不 reject。
  // 这里用 errorHandler 与超时把它们变成拒绝，否则调用方会一直停在「识别中」。
  let rejectOnJobError!: (reason: Error) => void;
  const jobFailed = new Promise<never>((_, reject) => {
    rejectOnJobError = reject;
  });
  const worker = Tesseract.createWorker(langs, 1, {
    ...workerOptions,
    errorHandler: (err: unknown) => rejectOnJobError(new Error(String(err))),
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`OCR 引擎初始化超时（${timeoutMs} ms）`)), timeoutMs);
  });

  try {
    return await Promise.race([worker, jobFailed, timedOut]);
  } catch (err) {
    void worker.then((ready) => ready.terminate()).catch(() => {});
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 从识别结果中取出词级列表（需在 recognize 时开启 blocks 输出） */
export function extractWords(page: Tesseract.Page): OcrWord[] {
  const words: OcrWord[] = [];
  for (const block of page.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          words.push({
            text: word.text,
            bbox: {
              x: word.bbox.x0,
              y: word.bbox.y0,
              width: word.bbox.x1 - word.bbox.x0,
              height: word.bbox.y1 - word.bbox.y0,
            },
            confidence: word.confidence,
          });
        }
      }
    }
  }
  return words;
}

/** 词级归一：忽略大小写与首尾标点 */
export function normalizeOcrWord(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/[^\p{L}\p{N}]+$/u, '');
}
