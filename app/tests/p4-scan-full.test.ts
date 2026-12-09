import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CORPUS_ROOT } from '../server/config';
import { createScanDb, type ScanDb } from '../server/db/scanDb';
import { cachedAt, queryTerm } from '../server/services/scan/cache';
import { extractPdf, hasNoTextLayer } from '../server/services/scan/pdfText';
import { scanCorpus, type ScanProgress, type ScanResult } from '../server/services/scan/scanner';
import { makeTempDir, removeDir } from './helpers/temp';

const ROOT = DEFAULT_CORPUS_ROOT;
const FULL_SCAN_TIMEOUT = 900_000;

let cacheDir: string;
let db: ScanDb;
let result: ScanResult;
let events: ScanProgress[] = [];

function absOf(doc: string): string {
  return doc.split('/').join(path.sep);
}

beforeAll(async () => {
  cacheDir = makeTempDir('scan-full');
  db = createScanDb(cacheDir);
  result = await scanCorpus(
    db,
    { roots: [ROOT], includeMd: true, incremental: false },
    (progress) => events.push(progress),
    new AbortController().signal,
  );
  const size = fs.statSync(path.join(cacheDir, 'scan.db')).size;
  console.log(
    `[A11] 扫描 ${result.stats.scanned} 篇，耗时 ${(result.stats.duration_ms / 1000).toFixed(1)} s，缓存 ${(size / 1024 / 1024).toFixed(1)} MB`,
  );
  console.log(
    `[A12] 命中文献 ${result.stats.docs_hit} / 跳过无文本层 ${result.stats.skipped_no_text} / 解析失败 ${result.stats.failed}`,
  );
}, FULL_SCAN_TIMEOUT);

afterAll(() => {
  db.close();
  removeDir(cacheDir);
});

describe('A11：首次全量扫描 190 篇 PDF', () => {
  it('10 分钟内完成，进度单调递增', () => {
    expect(result.cancelled).toBe(false);
    expect(result.stats.scanned).toBe(216);
    expect(result.stats.duration_ms).toBeLessThanOrEqual(600_000);

    expect(events).toHaveLength(216);
    for (let i = 1; i < events.length; i += 1) {
      expect(events[i].done).toBe(events[i - 1].done + 1);
      expect(events[i].percent).toBeGreaterThanOrEqual(events[i - 1].percent);
    }
    expect(events.at(-1)?.percent).toBe(100);
  });
});

describe('A12：扫描统计与抽查一致', () => {
  it('五项统计齐全且与缓存一致', () => {
    const counts = db.countByStatus();
    expect(result.stats.skipped_no_text).toBe(counts.skipped);
    expect(result.stats.failed).toBe(counts.failed);
    expect(result.stats.scanned).toBe(db.listDocs().length);
    expect(result.stats.docs_hit).toBeGreaterThan(0);
    expect(result.stats.docs_hit).toBeLessThanOrEqual(result.stats.scanned);
  });

  it('抽 5 篇核对页数与是否有文本层', async () => {
    const docs = db.listDocs().filter((doc) => doc.path.endsWith('.pdf'));
    const sample = [0, 1, 2, 3, 4].map((index) => docs[Math.floor((index * docs.length) / 5)]);

    for (const doc of sample) {
      const pdf = await extractPdf(absOf(doc.path));
      console.log(`[A12] ${doc.path} → 缓存 ${doc.pages} 页 / 实际 ${pdf.pageCount} 页 / 状态 ${doc.status}`);
      expect(pdf.pageCount).toBe(doc.pages);
      expect(hasNoTextLayer(pdf.pages)).toBe(doc.status === 'skipped');
    }
  });
});

describe('A13：出处缓存', () => {
  it('同一词二次查询 ≤ 300 ms 并带缓存时间', () => {
    const term = 'electrode';
    const first = queryTerm(db, term);
    const startedAt = performance.now();
    const second = queryTerm(db, term);
    const ms = performance.now() - startedAt;

    console.log(`[A13] ${term} 命中 ${second.total} 处，二次查询 ${ms.toFixed(0)} ms，缓存于 ${cachedAt(db)}`);
    expect(second.total).toBe(first.total);
    expect(second.total).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(300);
    expect(cachedAt(db)).not.toBeNull();
  });
});

describe('A14：页码跳转', () => {
  it('抽 10 条命中，命中词确实出现在该页', async () => {
    const { hits } = queryTerm(db, 'electrode', 5000);
    expect(hits.length).toBeGreaterThanOrEqual(10);

    const step = Math.max(1, Math.floor(hits.length / 10));
    const sample = Array.from({ length: 10 }, (_, index) => hits[Math.min(index * step, hits.length - 1)]);

    let correct = 0;
    for (const hit of sample) {
      const abs = absOf(hit.doc);
      // .md 没有页码概念，整篇算第 1 页
      const pageText = hit.doc.toLowerCase().endsWith('.pdf')
        ? (await extractPdf(abs)).pages[hit.page - 1]?.text ?? ''
        : fs.readFileSync(abs, 'utf8');
      const onPage = pageText.toLowerCase().includes('electrode');
      if (onPage) correct += 1;
      else console.log(`[A14] 未落在正确页：${hit.doc} p.${hit.page}`);
    }

    console.log(`[A14] 抽查 ${sample.length} 条（PDF ${sample.filter((hit) => hit.doc.endsWith('.pdf')).length} 篇），页码正确 ${correct} 条`);
    expect(correct).toBeGreaterThanOrEqual(9);
  });
});
