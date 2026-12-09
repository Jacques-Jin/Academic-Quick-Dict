import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT, PACKS_DIR } from '../server/config';
import { computePackHash, loadPack, readState } from '../server/lib/packIo';
import { rowShardKeys } from '../src/lib/indexBuilder';
import { validatePack } from '../src/lib/packSchema';
import { hasCJK } from '../src/modules/search/normalize';
import type { IndexShardDoc, SearchIndexMeta } from '../src/types';

const ECDICT_DIR = path.join(PACKS_DIR, 'ecdict-50k');
const SYNTHETIC_DIR = path.join(APP_ROOT, 'tests', 'fixtures', 'synthetic-100k');
const INDEX_META = path.join(PACKS_DIR, 'index.json');

describe('ECDICT 精简词库（PRD 数据规模）', () => {
  const pack = loadPack(ECDICT_DIR);

  it('词库通过 schema 校验', () => {
    const result = validatePack(pack.manifest, pack.entries);
    expect(result.errors.slice(0, 5)).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('条数正好 5 万', () => {
    expect(pack.entries).toHaveLength(50000);
    expect(pack.manifest.entry_count).toBe(50000);
  });

  it('manifest.sha256 等于词条规范化哈希，且每条 source.packHash 一致', () => {
    const hash = computePackHash(pack.entries);
    expect(pack.manifest.sha256).toBe(hash);
    expect(pack.entries.every((e) => e.source.packHash === hash)).toBe(true);
  });

  it('每条都有中文释义', () => {
    const missing = pack.entries.filter((e) => !e.definitions.some((d) => hasCJK(d)));
    expect(missing).toHaveLength(0);
  });

  it('兜底词库不参与取词高亮', () => {
    expect(pack.manifest.highlight_default).toBe(false);
    expect(pack.entries.every((e) => e.highlight === false)).toBe(true);
  });

  it('学科字段带「通用英语」', () => {
    expect(pack.entries.every((e) => e.fields[0] === '通用英语')).toBe(true);
  });

  it('按词频升序排列（frq 升序，不足部分用 bnc 补齐）', () => {
    const weights = pack.entries.map((e) => e.weight ?? 0);
    const sorted = [...weights].sort((a, b) => a - b);
    expect(weights).toEqual(sorted);
  });
});

describe('合并索引（分片）', () => {
  const meta = JSON.parse(fs.readFileSync(INDEX_META, 'utf8')) as SearchIndexMeta;

  it('index.json 只含元信息与分片清单', () => {
    expect(meta.version).toBe(1);
    expect(meta.packs.length).toBeGreaterThan(0);
    // P0 验收的是 ECDICT 精简 5 万条；P1 起索引还会合并自建学术词库
    const ecdict = meta.packs.find((pack) => pack.id === 'ecdict-50k');
    expect(ecdict?.entry_count).toBe(50000);
    expect(meta.entry_count).toBe(meta.packs.reduce((sum, pack) => sum + pack.entry_count, 0));
    expect(meta.shards.length).toBeGreaterThan(0);
    expect(fs.statSync(INDEX_META).size).toBeLessThan(200 * 1024);
  });

  it('每个分片文件存在且行数与清单一致', () => {
    for (const shard of meta.shards) {
      const file = path.join(PACKS_DIR, shard.file);
      expect(fs.existsSync(file)).toBe(true);
      const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as IndexShardDoc;
      expect(doc.key).toBe(shard.key);
      expect(doc.rows).toHaveLength(shard.rows);
      expect(fs.statSync(file).size).toBe(shard.bytes);
    }
  });

  it('最大单片不超过 5 MB（开发计划风险表阈值）', () => {
    const max = Math.max(...meta.shards.map((s) => s.bytes));
    expect(max).toBeLessThanOrEqual(5 * 1024 * 1024);
  });

  it('分片内每一行都确实以该分片键开头', () => {
    for (const shard of meta.shards) {
      const doc = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, shard.file), 'utf8')) as IndexShardDoc;
      const wrong = doc.rows.filter((row) => !rowShardKeys(row).includes(shard.key));
      expect(wrong).toHaveLength(0);
    }
  });

  it('所有分片合起来覆盖全部词条且不重不漏', () => {
    const ids = new Set<string>();
    for (const shard of meta.shards) {
      const doc = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, shard.file), 'utf8')) as IndexShardDoc;
      for (const row of doc.rows) ids.add(row.i);
    }
    expect(ids.size).toBe(meta.entry_count);
  });
});

describe('词库状态文件', () => {
  it('state.json 记录了已安装词库的启用与高亮状态', () => {
    const state = readState(PACKS_DIR);
    expect(state['ecdict-50k']).toBeDefined();
    expect(state['ecdict-50k'].enabled).toBe(true);
    expect(state['ecdict-50k'].highlight).toBe(false);
  });
});

describe('合成 10 万条词库（A2 基准数据）', () => {
  it('生成成功且通过校验', () => {
    const pack = loadPack(SYNTHETIC_DIR);
    const result = validatePack(pack.manifest, pack.entries);
    expect(result.ok).toBe(true);
    expect(pack.entries).toHaveLength(100000);
  });
});
