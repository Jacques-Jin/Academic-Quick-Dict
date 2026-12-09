import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { APP_ROOT } from '../server/config';
import { createTesseractEngine } from '../src/modules/ocr/ocrClient';
import type { CaptureImage } from '../src/modules/ocr/types';
import { createOcrWorker } from '../src/modules/ocr/worker';

const LANG_PATH = path.join(APP_ROOT, 'public', 'ocr');
const MISSING_LANG_PATH = path.join(APP_ROOT, 'tests', 'fixtures', 'no-such-ocr-dir');
// 不给 cachePath 时 tesseract 会把模型写到进程当前目录，这里各自指定空目录
const CACHE_MISSING = path.join(APP_ROOT, '.cache', 'tess-p7-missing');
const CACHE_TIMEOUT = path.join(APP_ROOT, '.cache', 'tess-p7-timeout');

const image: CaptureImage = {
  width: 100,
  height: 40,
  url: 'blob:test',
  source: null,
  blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
};

function fakeWorker(recognize: () => Promise<unknown>) {
  return { recognize, terminate: async () => {} } as unknown as Awaited<ReturnType<typeof createOcrWorker>>;
}

const okPage = {
  blocks: [
    {
      paragraphs: [
        {
          lines: [
            {
              words: [{ text: 'EEG', bbox: { x0: 1, y0: 2, x1: 21, y1: 12 }, confidence: 90 }],
            },
          ],
        },
      ],
    },
  ],
};

beforeAll(() => {
  for (const dir of [CACHE_MISSING, CACHE_TIMEOUT]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OCR 引擎失败必须报错而不是一直转圈', () => {
  it('模型目录不存在时 createOcrWorker 报出真实原因（tesseract.js v7 默认会吞掉这个失败）', async () => {
    const started = Date.now();
    await expect(
      createOcrWorker({ langs: ['eng'], langPath: MISSING_LANG_PATH, cachePath: CACHE_MISSING, timeoutMs: 25_000 }),
    ).rejects.toThrow(/ENOENT|no such file/i);
    // 不靠超时兜底：真实失败必须在 timeoutMs 之前就报出来
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 60_000);

  it('创建超过 timeoutMs 就拒绝', async () => {
    await expect(
      createOcrWorker({ langs: ['eng'], langPath: LANG_PATH, cachePath: CACHE_TIMEOUT, timeoutMs: 1 }),
    ).rejects.toThrow(/超时/);
    // 等后台那次创建自己结束并被回收，避免测试进程里留线程
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }, 60_000);

  it('创建失败后重试会重新建 worker', async () => {
    let calls = 0;
    const engine = createTesseractEngine({
      langPath: '/ocr',
      createWorker: async () => {
        calls += 1;
        if (calls === 1) throw new Error('初始化失败');
        return fakeWorker(async () => ({ data: okPage }));
      },
    });

    await expect(engine.recognize(image)).rejects.toThrow();
    const words = await engine.recognize(image);
    expect(calls).toBe(2);
    expect(words.map((w) => w.text)).toEqual(['EEG']);
  });

  it('模型请求被下载工具劫走（HTTP 204）时，错误信息点名拦截', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    const engine = createTesseractEngine({
      langPath: '/ocr',
      createWorker: async () => {
        throw new Error('initialization failed');
      },
    });

    await expect(engine.recognize(image)).rejects.toThrow(/204.*拦截/);
  });

  it('worker 识别不返回时按 recognizeTimeoutMs 拒绝', async () => {
    const engine = createTesseractEngine({
      langPath: '/ocr',
      recognizeTimeoutMs: 50,
      createWorker: async () => fakeWorker(() => new Promise(() => {})),
    });

    await expect(engine.recognize(image)).rejects.toThrow(/超时/);
  });
});
