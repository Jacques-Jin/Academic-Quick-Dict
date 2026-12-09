import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT, PACKS_DIR } from '../server/config';
import { loadPack, readEntry } from '../server/lib/packIo';
import { readIndexMeta, readShard } from '../server/routes/packs';
import { SearchIndex } from '../src/modules/search/engine';
import { validatePack } from '../src/lib/packSchema';
import { normalizeKey } from '../src/modules/search/normalize';
import type { Entry } from '../src/types';

const NEURO_DIR = path.join(PACKS_DIR, 'neuro-en');
const FIXTURES = path.join(APP_ROOT, 'tests', 'fixtures', 'packs');

describe('packs/neuro-en 学术词库', () => {
  const pack = loadPack(NEURO_DIR);

  it('通过校验且正好 30 条', () => {
    const result = validatePack(pack.manifest, pack.entries);
    expect(result.errors.slice(0, 5)).toEqual([]);
    expect(result.ok).toBe(true);
    expect(pack.entries).toHaveLength(30);
  });

  it('参与取词高亮', () => {
    expect(pack.manifest.highlight_default).toBe(true);
    expect(pack.entries.every((e) => e.highlight)).toBe(true);
  });

  it('至少一条带法文别名', () => {
    const withFr = pack.entries.filter((e) => e.aliases.fr.length > 0);
    expect(withFr.length).toBeGreaterThanOrEqual(1);
  });

  it('BCI 词条带音标、示例、关联词与缩写', () => {
    const bci = pack.entries.find((e) => e.term === 'brain computer interface')!;
    expect(bci.phonetic).not.toBe('');
    expect(bci.definitions.length).toBeGreaterThan(0);
    expect(bci.examples.length).toBeGreaterThan(0);
    expect(bci.fields.length).toBeGreaterThan(0);
    expect(bci.related).toContain('electroencephalography');
    expect(normalizeKey(bci.aliases.acronym)).toBe('bci');
  });

  it('计算机词条带全拼与首字母别名', () => {
    const computer = pack.entries.find((e) => e.term === 'computer')!;
    expect(computer.term_zh).toBe('计算机');
    expect(computer.aliases.pinyin).toBe('ji suan ji');
    expect(computer.aliases.initials).toBe('jsj');
  });

  it('按人工顺序给出权重', () => {
    expect(pack.entries.map((e) => e.weight)).toEqual(pack.entries.map((_, i) => i));
  });
});

describe('差异测试包 v0.1 / v0.2', () => {
  const v01 = loadPack(path.join(FIXTURES, 'neuro-en-v0.1'));
  const v02 = loadPack(path.join(FIXTURES, 'neuro-en-v0.2'));

  it('两个包都通过校验', () => {
    expect(validatePack(v01.manifest, v01.entries).ok).toBe(true);
    expect(validatePack(v02.manifest, v02.entries).ok).toBe(true);
  });

  it('版本号与条数符合设定', () => {
    expect(v01.manifest.version).toBe('0.1.0');
    expect(v02.manifest.version).toBe('0.2.0');
    expect(v01.entries).toHaveLength(25);
    expect(v02.entries).toHaveLength(35);
  });

  it('差异固定为 +12 / -2 / ~5', () => {
    const oldIds = new Set(v01.entries.map((e) => e.id));
    const newIds = new Set(v02.entries.map((e) => e.id));
    const added = [...newIds].filter((id) => !oldIds.has(id));
    const removed = [...oldIds].filter((id) => !newIds.has(id));
    const changed = v02.entries.filter((e) => {
      const before = v01.entries.find((x) => x.id === e.id);
      return before && JSON.stringify({ ...before, source: null }) !== JSON.stringify({ ...e, source: null });
    });
    expect(added).toHaveLength(12);
    expect(removed).toHaveLength(2);
    expect(changed).toHaveLength(5);
  });
});

describe('按 id 读取单条词条（偏移索引）', () => {
  it('每个词库都带偏移索引且覆盖全部词条', () => {
    for (const dir of [NEURO_DIR, path.join(PACKS_DIR, 'ecdict-50k')]) {
      const pack = loadPack(dir);
      const offsets = JSON.parse(
        fs.readFileSync(path.join(dir, 'entries.offsets.json'), 'utf8'),
      ) as Record<string, [number, number]>;
      expect(Object.keys(offsets)).toHaveLength(pack.entries.length);
    }
  });

  it('neuro-en 全部词条与整包解析一致', () => {
    const pack = loadPack(NEURO_DIR);
    for (const entry of pack.entries) {
      expect(readEntry(NEURO_DIR, entry.id)).toEqual(entry);
    }
  });

  it('ECDICT 抽样 200 条与整包解析一致', () => {
    const dir = path.join(PACKS_DIR, 'ecdict-50k');
    const pack = loadPack(dir);
    const step = Math.floor(pack.entries.length / 200);
    for (let i = 0; i < pack.entries.length; i += step) {
      const entry = pack.entries[i];
      expect(readEntry(dir, entry.id)).toEqual(entry);
    }
  });

  it('不存在的 id 返回 null', () => {
    expect(readEntry(NEURO_DIR, 'neuro-en:not-a-term')).toBeNull();
  });
});

describe('真实索引上的检索（A3 / A6）', () => {
  const meta = readIndexMeta()!;
  const index = new SearchIndex(meta.packs);

  function search(query: string, mode: 'auto' | 'en' | 'pinyin' | 'acronym' = 'auto') {
    const key = index.requiredShard(query)!;
    if (!index.isShardLoaded(key)) index.loadShard(readShard(key)!);
    return index.query(query, mode, 8);
  }

  it('索引清单包含学术词库与兜底词库', () => {
    expect(meta.packs.map((p) => p.id).sort()).toEqual(['ecdict-50k', 'neuro-en']);
    expect(meta.packs.find((p) => p.id === 'neuro-en')!.academic).toBe(true);
  });

  it('A3：jisuanji 命中「计算机」', () => {
    const hits = search('jisuanji');
    expect(hits.slice(0, 3).map((h) => h.id)).toContain('neuro-en:computer');
  });

  it('A3：jsj 命中「计算机」', () => {
    const hits = search('jsj');
    expect(hits.slice(0, 3).map((h) => h.id)).toContain('neuro-en:computer');
  });

  it('A3：BCI 命中「脑机接口」', () => {
    const hits = search('BCI');
    expect(hits.slice(0, 3).map((h) => h.id)).toContain('neuro-en:brain-computer-interface');
  });

  it('A3：法文别名命中「脑电描记」（带重音与不带重音都命中）', () => {
    for (const q of ['électroencéphalographie', 'electroencephalographie']) {
      const hits = search(q);
      expect(hits.slice(0, 3).map((h) => h.id)).toContain('neuro-en:electroencephalography');
    }
  });

  it('A3：缩写模式与拼音模式各自限定字段', () => {
    expect(search('jsj', 'acronym')).toEqual([]);
    expect(search('jsj', 'pinyin').map((h) => h.id)).toContain('neuro-en:computer');
    expect(search('BCI', 'acronym')[0].id).toBe('neuro-en:brain-computer-interface');
  });

  it('A6：ECDICT 收录但学术库未收录的词返回兜底结果且不参与高亮', () => {
    const hits = search('algorithm');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].packId).toBe('ecdict-50k');
    expect(hits[0].academic).toBe(false);
    expect(hits[0].highlight).toBe(false);
  });

  it('学术词条与兜底词条同词形时学术在前', () => {
    const hits = search('electrode');
    expect(hits[0].id).toBe('neuro-en:electrode');
    expect(hits.some((h) => h.packId === 'ecdict-50k')).toBe(true);
  });

  it('乱输入无结果', () => {
    expect(search('zzqx')).toEqual([]);
  });

  it('按 id 取词条返回完整字段', () => {
    const entry = readEntry(NEURO_DIR, 'neuro-en:brain-computer-interface') as Entry;
    expect(entry.definitions.length).toBeGreaterThan(0);
    expect(entry.phonetic).not.toBe('');
    expect(entry.source.packHash).toBe(loadPack(NEURO_DIR).manifest.sha256);
  });

  it('分片文件都在磁盘上', () => {
    for (const shard of meta.shards) {
      expect(fs.existsSync(path.join(PACKS_DIR, shard.file))).toBe(true);
    }
  });
});
