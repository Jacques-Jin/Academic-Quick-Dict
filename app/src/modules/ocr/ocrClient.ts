import type Tesseract from 'tesseract.js';
import { createOcrWorker, extractWords } from './worker';
import type { CaptureImage, OcrEngine, OcrWord } from './types';

export interface TesseractEngineOptions {
  langs?: string[];
  langPath?: string;
  corePath?: string;
  workerPath?: string;
  /** 测试注入用；默认走真实的 tesseract.js */
  createWorker?: typeof createOcrWorker;
  /** 单次识别超时（毫秒） */
  recognizeTimeoutMs?: number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** worker 失去响应时识别会一直挂着，这里给一个上限 */
function withTimeout<T>(task: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`识别超时（${ms} ms）`)), ms);
    task.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** 引擎起不来时查一次模型文件，把「下载工具劫走 .gz 之类」的原因说清楚 */
async function describeModelProblem(langPath: string, langs: string[]): Promise<string | null> {
  const url = `${langPath.replace(/\/$/, '')}/${langs[0]}.traineddata`;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.status !== 200) return `模型文件 ${url} 返回 HTTP ${res.status}，可能被下载工具或安全软件拦截`;
    const body = await res.arrayBuffer();
    if (body.byteLength === 0) return `模型文件 ${url} 内容为空，可能被下载工具或安全软件拦截`;
    return null;
  } catch (err) {
    return `模型文件 ${url} 请求失败：${messageOf(err)}`;
  }
}

/** 浏览器端词级 OCR：模型、wasm 与 worker 全部走本地 /ocr 目录 */
export function createTesseractEngine(options: TesseractEngineOptions = {}): OcrEngine {
  const {
    langs = ['eng'],
    langPath = '/ocr',
    corePath = '/ocr/core',
    workerPath = '/ocr/worker.min.js',
    createWorker = createOcrWorker,
    recognizeTimeoutMs = 60_000,
  } = options;
  let worker: Promise<Tesseract.Worker> | null = null;

  const ensure = async (): Promise<Tesseract.Worker> => {
    worker ??= createWorker({ langs, langPath, corePath, workerPath });
    try {
      return await worker;
    } catch (err) {
      // 留着已失败的 promise，「重试」会一直拿到同一个结果
      worker = null;
      const problem = await describeModelProblem(langPath, langs);
      throw new Error(problem ?? messageOf(err));
    }
  };

  return {
    async recognize(image: CaptureImage): Promise<OcrWord[]> {
      const ready = await ensure();
      const { data } = await withTimeout(ready.recognize(image.blob, {}, { blocks: true }), recognizeTimeoutMs);
      return extractWords(data);
    },

    async dispose(): Promise<void> {
      const pending = worker;
      worker = null;
      if (!pending) return;
      try {
        await (await pending).terminate();
      } catch {
        // 创建失败的 worker 没有可释放的东西
      }
    },
  };
}
