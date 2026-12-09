import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT } from '../server/config';
import { loadOcrFixtures, runOcrOnFixtures } from '../scripts/lib/ocrRunner';
import { normalizeOcrWord } from '../src/modules/ocr/worker';

const FIXTURE_DIR = path.join(APP_ROOT, 'tests', 'fixtures', 'ocr');
const LANG_PATH = path.join(APP_ROOT, 'public', 'ocr');

describe('OCR 词级归一', () => {
  it('忽略大小写与首尾标点', () => {
    expect(normalizeOcrWord(' Electrode.')).toBe('electrode');
    expect(normalizeOcrWord('(EEG)')).toBe('eeg');
    expect(normalizeOcrWord('signal-to-noise')).toBe('signal-to-noise');
  });
});

describe('OCR 探针（门禁 G1）', () => {
  it('样本清单有 20 张且图片都在', () => {
    const fixtures = loadOcrFixtures(FIXTURE_DIR);
    expect(fixtures).toHaveLength(20);
    for (const f of fixtures) {
      expect(fs.existsSync(path.join(FIXTURE_DIR, f.file))).toBe(true);
    }
  });

  it('模型资产齐全', () => {
    expect(fs.existsSync(path.join(LANG_PATH, 'eng.traineddata'))).toBe(true);
    expect(fs.existsSync(path.join(LANG_PATH, 'worker.min.js'))).toBe(true);
    expect(fs.existsSync(path.join(LANG_PATH, 'core', 'tesseract-core-lstm.wasm'))).toBe(true);
  });

  it('200% 放大裁图词级完全匹配 ≥ 17/20，桌面中位耗时 ≤ 2 s', async () => {
    const summary = await runOcrOnFixtures(FIXTURE_DIR, {
      langPath: LANG_PATH,
      langs: ['eng'],
      cachePath: path.join(APP_ROOT, '.cache', 'tess'),
    });
    console.log(
      `[G1] 命中 ${summary.hits}/${summary.total}，中位 ${summary.median_ms.toFixed(0)} ms，最大 ${summary.max_ms.toFixed(0)} ms`,
    );
    for (const r of summary.results.filter((x) => !x.matched)) {
      console.log(`[G1] 未命中 ${r.file} → ${r.recognized.join(' ')}`);
    }
    expect(summary.total).toBe(20);
    expect(summary.hits).toBeGreaterThanOrEqual(17);
    expect(summary.median_ms).toBeLessThanOrEqual(2000);
  });
});
