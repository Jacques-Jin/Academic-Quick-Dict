import { describe, expect, it } from 'vitest';
import {
  buildIndexDoc,
  buildIndexRows,
  buildIndexShards,
  entryAliasPairs,
  rowShardKeys,
  shardKeyOf,
} from '../src/lib/indexBuilder';
import type { Entry, PackManifest } from '../src/types';

function makeEntry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 'neuro-en:brain-computer-interface',
    term: 'brain computer interface',
    term_zh: '脑机接口',
    phonetic: '/bci/',
    definitions: ['脑机接口'],
    examples: [],
    fields: ['生物医学工程', '神经科学'],
    related: [],
    synonyms: [],
    aliases: { pinyin: 'nao ji jie kou', initials: 'njjk', acronym: 'bci', fr: 'interface cerveau-machine' },
    highlight: true,
    source: { packId: 'neuro-en', packHash: 'h', updatedAt: '2026-12-07' },
    ...overrides,
  };
}

const manifest: PackManifest = {
  id: 'neuro-en',
  name: '神经工程学术词库',
  version: '1.0.0',
  schema_version: 1,
  entry_count: 1,
  sha256: 'h',
  note: '',
  highlight_default: true,
  built_at: '2026-12-07',
};

describe('entryAliasPairs', () => {
  it('按 acr/py/ini/fr 顺序给出归一别名并去重', () => {
    const pairs = entryAliasPairs(makeEntry());
    expect(pairs.map((p) => p.kind)).toEqual(['acr', 'py', 'ini', 'fr']);
    expect(pairs.map((p) => p.value)).toEqual([
      'bci',
      'naojijiekou',
      'njjk',
      'interfacecerveaumachine',
    ]);
  });

  it('别名缺省时用词形生成缩写', () => {
    const pairs = entryAliasPairs(
      makeEntry({ term: 'brain computer interface', aliases: { pinyin: '', initials: '', acronym: '', fr: '' } }),
    );
    expect(pairs).toEqual([{ kind: 'acr', value: 'bci' }]);
  });

  it('中文名不作为可检索别名（PRD 5.1）', () => {
    const kinds = entryAliasPairs(makeEntry()).map((p) => p.kind);
    expect(kinds).not.toContain('zh');
  });
});

describe('buildIndexRows', () => {
  it('生成紧凑索引行', () => {
    const [row] = buildIndexRows({ manifest, entries: [makeEntry()] });
    expect(row.i).toBe('neuro-en:brain-computer-interface');
    expect(row.t).toBe('brain computer interface');
    expect(row.n).toBe('braincomputerinterface');
    expect(row.p).toBe('neuro-en');
    expect(row.h).toBe(1);
    expect(row.z).toBe('脑机接口');
    expect(row.ph).toBe('/bci/');
    expect(row.fd).toBe('生物医学工程');
    expect(row.f).toBe(0);
  });

  it('词形本身不出现在别名里', () => {
    const [row] = buildIndexRows({
      manifest,
      entries: [makeEntry({ aliases: { pinyin: '', initials: '', acronym: 'braincomputerinterface', fr: '' } })],
    });
    expect(row.a).toEqual([]);
  });

  it('取词高亮受词库状态控制', () => {
    const [on] = buildIndexRows({ manifest, entries: [makeEntry()], state: { enabled: true, highlight: true } });
    const [off] = buildIndexRows({ manifest, entries: [makeEntry()], state: { enabled: true, highlight: false } });
    expect(on.h).toBe(1);
    expect(off.h).toBe(0);
  });

  it('词条自身 highlight=false 时不参与高亮', () => {
    const [row] = buildIndexRows({ manifest, entries: [makeEntry({ highlight: false })] });
    expect(row.h).toBe(0);
  });

  it('权重取自词条 weight', () => {
    const [row] = buildIndexRows({ manifest, entries: [makeEntry({ weight: 42 })] });
    expect(row.f).toBe(42);
  });
});

describe('buildIndexDoc', () => {
  it('停用词库不进入索引行但保留在词库信息里', () => {
    const doc = buildIndexDoc([
      { manifest, entries: [makeEntry()], state: { enabled: false, highlight: true } },
    ]);
    expect(doc.entries).toHaveLength(0);
    expect(doc.packs[0].enabled).toBe(false);
    expect(doc.packs[0].academic).toBe(true);
  });

  it('缺省状态时按 manifest 默认值启用', () => {
    const doc = buildIndexDoc([{ manifest, entries: [makeEntry()] }]);
    expect(doc.entries).toHaveLength(1);
    expect(doc.packs[0].enabled).toBe(true);
    expect(doc.packs[0].highlight).toBe(true);
  });
});

describe('分片', () => {
  it('shardKeyOf 按首字符分片，非字母数字归 other', () => {
    expect(shardKeyOf('bci')).toBe('b');
    expect(shardKeyOf('10-20')).toBe('1');
    expect(shardKeyOf('脑机接口')).toBe('other');
    expect(shardKeyOf('')).toBe('other');
  });

  it('一行进入词形与各别名的首字符分片', () => {
    const [row] = buildIndexRows({ manifest, entries: [makeEntry()] });
    expect(rowShardKeys(row)).toEqual(['b', 'i', 'n']);
  });

  it('buildIndexShards 保证每行都能在词形分片里找到', () => {
    const rows = buildIndexRows({
      manifest,
      entries: [
        makeEntry(),
        makeEntry({ id: 'neuro-en:electrode', term: 'electrode', aliases: { pinyin: 'dian ji', initials: 'dj', acronym: '', fr: '' } }),
      ],
    });
    const shards = buildIndexShards(rows);
    for (const row of rows) {
      for (const key of rowShardKeys(row)) {
        expect(shards.get(key)).toContain(row);
      }
    }
    expect(shards.get('b')?.length).toBe(1);
    expect(shards.get('e')?.length).toBe(1);
  });
});
