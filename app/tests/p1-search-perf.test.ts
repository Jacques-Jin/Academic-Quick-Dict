import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT } from '../server/config';
import { loadPack } from '../server/lib/packIo';
import { buildIndexDoc } from '../src/lib/indexBuilder';
import { SearchIndex } from '../src/modules/search/engine';

const SYNTHETIC_DIR = path.join(APP_ROOT, 'tests', 'fixtures', 'synthetic-100k');

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

/** 与 scripts/bench-search.ts 相同的取样方式，保证可复现 */
function buildQueries(rows: { t: string; n: string; a: string[] }[]): string[] {
  const queries: string[] = [];
  const step = Math.max(1, Math.floor(rows.length / 200));
  for (let i = 0; i < rows.length && queries.length < 200; i += step) {
    const row = rows[i];
    const variant = queries.length % 4;
    if (variant === 0) queries.push(row.t);
    else if (variant === 1) queries.push(row.n.slice(0, Math.max(2, Math.floor(row.n.length / 2))));
    else if (variant === 2) queries.push(row.a[0] ?? row.n.slice(0, 3));
    else queries.push(row.a[1] ?? row.n.slice(0, 2));
  }
  return queries;
}

describe('A2：搜索延迟', () => {
  it('载入 10 万条索引，200 次查询 P95 ≤ 20 ms', () => {
    const pack = loadPack(SYNTHETIC_DIR);
    const doc = buildIndexDoc([{ manifest: pack.manifest, entries: pack.entries }]);
    const index = SearchIndex.fromDoc(doc);
    const queries = buildQueries(doc.entries);
    expect(queries).toHaveLength(200);

    const times: number[] = [];
    for (const q of queries) {
      const start = performance.now();
      index.query(q, 'auto', 8);
      times.push(performance.now() - start);
    }

    const p50 = percentile(times, 50);
    const p95 = percentile(times, 95);
    const max = Math.max(...times);
    console.log(`[A2] P50 ${p50.toFixed(3)} ms，P95 ${p95.toFixed(3)} ms，最大 ${max.toFixed(3)} ms`);
    expect(p95).toBeLessThanOrEqual(20);
  });
});
