import { describe, expect, it, vi } from 'vitest';
import { SearchIndex } from '../src/modules/search/engine';
import { createTermMatcher } from '../src/modules/capture/termMatcher';
import type { DictionarySource } from '../src/modules/packs/source';
import type { IndexPackInfo, IndexRow, IndexShardDoc, SearchIndexMeta } from '../src/types';
import { createTestSource } from './helpers/dictionarySource';

const PACKS: IndexPackInfo[] = [
  {
    id: 'neuro-en',
    name: '神经工程术语',
    version: '1.0.0',
    academic: true,
    enabled: true,
    highlight: true,
    entry_count: 3,
  },
  {
    id: 'ecdict',
    name: 'ECDICT',
    version: '1.0.0',
    academic: false,
    enabled: true,
    highlight: false,
    entry_count: 1,
  },
];

function row(overrides: Partial<IndexRow> & { i: string; t: string; n: string }): IndexRow {
  return {
    a: [],
    ak: [],
    f: 0,
    p: 'neuro-en',
    h: 1,
    z: '',
    ph: '',
    fd: '',
    ...overrides,
  };
}

function indexOf(rows: IndexRow[]): SearchIndex {
  return SearchIndex.fromRows(rows, PACKS);
}

describe('SearchIndex.exact', () => {
  const rows = [
    row({ i: 'neuro-en:bci', t: 'brain computer interface', n: 'braincomputerinterface', a: ['bci'], ak: ['acr'] }),
    row({ i: 'ecdict:brain', t: 'brain', n: 'brain', p: 'ecdict', h: 0, f: 900 }),
    row({ i: 'neuro-en:brain', t: 'brain', n: 'brain', h: 1 }),
    row({ i: 'neuro-en:brain-nohl', t: 'brain (no highlight)', n: 'brain', h: 0, f: 1 }),
    row({ i: 'neuro-en:impedance', t: 'impedance', n: 'impedance', h: 0 }),
  ];

  it('只认完全相等，不做前缀匹配', () => {
    const index = indexOf(rows);
    expect(index.exact('braincomputerinterface')?.i).toBe('neuro-en:bci');
    expect(index.exact('brai')).toBeNull();
    expect(index.exact('braincomputer')).toBeNull();
  });

  it('别名完全相等也算命中', () => {
    expect(indexOf(rows).exact('bci')?.i).toBe('neuro-en:bci');
  });

  it('同键冲突时学术词库优先，其次参与高亮的词条', () => {
    expect(indexOf(rows).exact('brain')?.i).toBe('neuro-en:brain');
  });

  it('学术范围下不返回兜底词库的词', () => {
    const index = SearchIndex.fromRows([rows[1]], PACKS);
    expect(index.exact('brain', 'all')?.i).toBe('ecdict:brain');
    expect(index.exact('brain', 'academic')).toBeNull();
  });

  it('未加载的分片与空键都返回 null', () => {
    const index = indexOf(rows);
    expect(index.exact('zzz')).toBeNull();
    expect(index.exact('  ')).toBeNull();
  });

  it('词库是否学术可单独查询', () => {
    const index = indexOf(rows);
    expect(index.isAcademicPack('neuro-en')).toBe(true);
    expect(index.isAcademicPack('ecdict')).toBe(false);
  });

  it('高亮范围只认开启高亮且词条参与高亮的词', () => {
    const index = indexOf(rows);
    expect(index.isHighlightPack('neuro-en')).toBe(true);
    expect(index.isHighlightPack('ecdict')).toBe(false);
    expect(index.exact('brain', 'highlight')?.i).toBe('neuro-en:brain');
    // 兜底词库的词与不参与高亮的词条都不算取词命中
    expect(index.exact('impedance', 'highlight')).toBeNull();
    expect(SearchIndex.fromRows([rows[1]], PACKS).exact('brain', 'highlight')).toBeNull();
  });
});

describe('取词用的词库读取器', () => {
  it('只加载候选键涉及的分片，重复准备不再请求', async () => {
    const source = createTestSource();
    const matcher = createTermMatcher(source);

    await matcher.prepare([{ key: 'eeg', start: 0, end: 1 }, { key: 'electrode', start: 1, end: 2 }]);
    expect([...new Set(source.shardCalls)].sort()).toEqual(['e']);

    await matcher.prepare([{ key: 'eeg', start: 0, end: 1 }]);
    expect(source.shardCalls).toEqual(['e']);
  });

  it('用真实词库解析词形与别名', async () => {
    const matcher = createTermMatcher(createTestSource());
    await matcher.prepare([
      { key: 'braincomputerinterface', start: 0, end: 3 },
      { key: 'bci', start: 0, end: 1 },
      { key: 'notinanypack', start: 0, end: 1 },
    ]);

    const term = matcher.resolve('braincomputerinterface');
    expect(term).toMatchObject({ id: 'neuro-en:brain-computer-interface', term_zh: '脑机接口' });
    expect(matcher.resolve('bci')?.id).toBe(term?.id);
    expect(matcher.resolve('notinanypack')).toBeNull();
  });

  it('兜底词库的词不算取词命中，交给兜底查询', async () => {
    const matcher = createTermMatcher(createTestSource());
    await matcher.prepare([{ key: 'signal', start: 0, end: 1 }]);

    expect(matcher.resolve('signal')).toBeNull();
  });

  it('准备之前 resolve 返回 null', () => {
    expect(createTermMatcher(createTestSource()).resolve('eeg')).toBeNull();
  });

  it('索引清单读取失败时 prepare 抛错', async () => {
    const failing: DictionarySource = {
      loadIndexMeta: () => Promise.reject(new Error('索引清单加载失败')),
      loadShard: () => Promise.reject(new Error('不会走到这里')),
      getEntry: () => Promise.resolve(null),
    };
    await expect(createTermMatcher(failing).prepare([{ key: 'eeg', start: 0, end: 1 }])).rejects.toThrow(
      '索引清单加载失败',
    );
  });

  it('分片内容按 key 落到索引里', async () => {
    const meta: SearchIndexMeta = {
      version: 1,
      built_at: '2026-12-08T00:00:00.000Z',
      packs: PACKS,
      entry_count: 1,
      shards: [{ key: 'e', file: 'index/e.json', rows: 1, bytes: 10 }],
    };
    const doc: IndexShardDoc = { key: 'e', rows: [row({ i: 'neuro-en:eeg', t: 'EEG', n: 'eeg' })] };
    const source: DictionarySource = {
      loadIndexMeta: async () => meta,
      loadShard: async () => doc,
      getEntry: async () => null,
    };
    const matcher = createTermMatcher(source);
    await matcher.prepare([{ key: 'eeg', start: 0, end: 1 }]);
    expect(matcher.resolve('eeg')?.term).toBe('EEG');
  });

  it('清单里没有的分片不请求，候选词直接算未收录', async () => {
    const meta: SearchIndexMeta = {
      version: 1,
      built_at: '2026-12-08T00:00:00.000Z',
      packs: PACKS,
      entry_count: 0,
      shards: [{ key: 'e', file: 'index/e.json', rows: 0, bytes: 2 }],
    };
    const loadShard = vi.fn(async () => ({ key: 'e', rows: [] }));
    const source: DictionarySource = {
      loadIndexMeta: async () => meta,
      loadShard,
      getEntry: async () => null,
    };
    const matcher = createTermMatcher(source);

    await matcher.prepare([
      { key: '10-20', start: 0, end: 1 },
      { key: 'other', start: 1, end: 2 },
      { key: 'eeg', start: 2, end: 3 },
    ]);

    expect(loadShard).toHaveBeenCalledTimes(1);
    expect(loadShard).toHaveBeenCalledWith('e');
    expect(matcher.resolve('1020')).toBeNull();
  });
});
