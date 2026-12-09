import fs from 'node:fs';
import path from 'node:path';
import type Tesseract from 'tesseract.js';
import { createOcrWorker, extractWords, normalizeOcrWord } from '../../src/modules/ocr/worker';

export interface OcrFixture {
  file: string;
  expected: string;
  pdf: string;
  page: number;
}

export interface OcrSampleResult {
  file: string;
  expected: string;
  matched: boolean;
  recognized: string[];
  ms: number;
}

export interface OcrRunSummary {
  total: number;
  hits: number;
  median_ms: number;
  max_ms: number;
  results: OcrSampleResult[];
}

export function loadOcrFixtures(dir: string): OcrFixture[] {
  const manifest = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifest)) {
    throw new Error(`缺少 OCR 样本清单：${manifest}（先运行 npm run fixtures:ocr）`);
  }
  return JSON.parse(fs.readFileSync(manifest, 'utf8')) as OcrFixture[];
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export async function runOcrOnFixtures(
  dir: string,
  options: { langPath: string; langs?: string[]; cachePath?: string },
): Promise<OcrRunSummary> {
  const fixtures = loadOcrFixtures(dir);
  const worker: Tesseract.Worker = await createOcrWorker({
    langs: options.langs ?? ['eng'],
    langPath: options.langPath,
    cachePath: options.cachePath,
  });

  const results: OcrSampleResult[] = [];
  try {
    for (const fixture of fixtures) {
      const image = fs.readFileSync(path.join(dir, fixture.file));
      const start = performance.now();
      const { data } = await worker.recognize(image, {}, { blocks: true });
      const ms = performance.now() - start;
      const words = extractWords(data);
      const normalized = words.map((w) => normalizeOcrWord(w.text));
      const target = normalizeOcrWord(fixture.expected);
      results.push({
        file: fixture.file,
        expected: fixture.expected,
        matched: normalized.includes(target),
        recognized: words.map((w) => w.text),
        ms,
      });
    }
  } finally {
    await worker.terminate();
  }

  const times = results.map((r) => r.ms);
  return {
    total: results.length,
    hits: results.filter((r) => r.matched).length,
    median_ms: median(times),
    max_ms: Math.max(...times),
    results,
  };
}
