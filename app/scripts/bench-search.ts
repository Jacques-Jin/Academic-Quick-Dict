import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '../server/config';
import { loadPack } from '../server/lib/packIo';
import { buildIndexDoc } from '../src/lib/indexBuilder';

const DEFAULT_PACK = path.join(APP_ROOT, 'tests', 'fixtures', 'synthetic-100k');

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function main() {
  const dir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_PACK;
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) {
    console.error(`[bench] 找不到词库：${dir}（先运行 tsx scripts/make-synthetic.ts）`);
    process.exit(1);
  }

  const t0 = performance.now();
  const pack = loadPack(dir);
  const tLoad = performance.now() - t0;

  const t1 = performance.now();
  const doc = buildIndexDoc([{ manifest: pack.manifest, entries: pack.entries }]);
  const tBuild = performance.now() - t1;

  const json = JSON.stringify(doc);
  const t2 = performance.now();
  JSON.parse(json);
  const tParse = performance.now() - t2;

  console.log(`[bench] 词库 ${pack.manifest.id}，条数 ${pack.entries.length}`);
  console.log(`[bench] 读取 entries.json ${tLoad.toFixed(1)} ms`);
  console.log(`[bench] 构建索引 ${tBuild.toFixed(1)} ms`);
  console.log(`[bench] 索引体积 ${(json.length / 1024 / 1024).toFixed(2)} MB`);
  console.log(`[bench] 索引 JSON.parse ${tParse.toFixed(1)} ms`);

  const enginePath = '../src/modules/search/engine';
  const engine = (await import(/* @vite-ignore */ enginePath).catch(() => null)) as {
    SearchIndex: { fromDoc: (doc: unknown) => { query: (q: string, mode: string, limit: number) => unknown[] } };
  } | null;
  if (!engine) {
    console.log('[bench] 搜索引擎尚未就绪，跳过查询计时（查询基准在 P1 完成）');
    return;
  }

  const t3 = performance.now();
  const index = engine.SearchIndex.fromDoc(doc);
  const tIndex = performance.now() - t3;
  console.log(`[bench] 载入内存索引 ${tIndex.toFixed(1)} ms`);

  const queries = buildQueries(doc);
  const times: number[] = [];
  for (const q of queries) {
    const start = performance.now();
    index.query(q, 'auto', 8);
    times.push(performance.now() - start);
  }
  console.log(`[bench] 查询 ${times.length} 次`);
  console.log(`[bench] P50 ${percentile(times, 50).toFixed(3)} ms`);
  console.log(`[bench] P95 ${percentile(times, 95).toFixed(3)} ms`);
  console.log(`[bench] 最大 ${Math.max(...times).toFixed(3)} ms`);

  const p95 = percentile(times, 95);
  if (p95 > 20) {
    console.error(`[bench] 未达标：P95 ${p95.toFixed(3)} ms > 20 ms`);
    process.exit(1);
  }
  console.log('[bench] 达标：P95 ≤ 20 ms');
}

function buildQueries(doc: ReturnType<typeof buildIndexDoc>): string[] {
  const queries: string[] = [];
  const rows = doc.entries;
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

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
