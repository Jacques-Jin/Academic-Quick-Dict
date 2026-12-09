import { describe, expect, it } from 'vitest';
import { detectMode, normalizeQuery } from '../src/modules/search/normalize';
import { compareHits, fieldsForMode, matchRow, toHit, type RankedHit } from '../src/modules/search/rank';
import { SearchIndex } from '../src/modules/search/engine';
import type { IndexPackInfo, IndexRow } from '../src/types';

function row(overrides: Partial<IndexRow> = {}): IndexRow {
  return {
    i: 'neuro-en:test',
    t: 'test',
    n: 'test',
    a: [],
    ak: [],
    f: 0,
    p: 'neuro-en',
    h: 1,
    z: '测试',
    ph: '',
    fd: '神经科学',
    ...overrides,
  };
}

const ACADEMIC: IndexPackInfo = {
  id: 'neuro-en',
  name: '学术',
  version: '1.0.0',
  academic: true,
  enabled: true,
  highlight: true,
  entry_count: 1,
};
const FALLBACK: IndexPackInfo = {
  id: 'ecdict-50k',
  name: '兜底',
  version: '1.0.0',
  academic: false,
  enabled: true,
  highlight: false,
  entry_count: 1,
};

describe('normalizeQuery / detectMode', () => {
  it('生成匹配键与模式提示', () => {
    expect(normalizeQuery('  Électrode ')).toEqual({ raw: '  Électrode ', key: 'electrode', hint: 'en' });
    expect(normalizeQuery('jsj').key).toBe('jsj');
    expect(normalizeQuery('jisuanji').key).toBe('jisuanji');
  });

  it('识别缩写、拼音、英文与无法归类', () => {
    expect(detectMode('BCI')).toBe('acronym');
    expect(detectMode('jsj')).toBe('acronym');
    expect(detectMode('eeg')).toBe('acronym');
    expect(detectMode('jisuanji')).toBe('pinyin');
    expect(detectMode('brain computer')).toBe('en');
    expect(detectMode('electroencephalography')).toBe('pinyin');
    expect(detectMode('脑机接口')).toBe('unknown');
    expect(detectMode('bci!')).toBe('unknown');
    expect(detectMode('')).toBe('auto');
  });
});

describe('rank：匹配与字段范围', () => {
  it('完全匹配优于前缀匹配', () => {
    const exact = matchRow(row({ n: 'eeg' }), 'eeg', fieldsForMode('auto'));
    const prefix = matchRow(row({ n: 'eegnet' }), 'eeg', fieldsForMode('auto'));
    expect(exact?.tier).toBe(0);
    expect(prefix?.tier).toBe(1);
  });

  it('别名完全匹配同样算完全匹配', () => {
    const m = matchRow(row({ n: 'braincomputerinterface', a: ['bci'], ak: ['acr'] }), 'bci', fieldsForMode('auto'));
    expect(m).toEqual({ tier: 0, matchKind: 'alias', matchField: 'acr' });
  });

  it('词形与别名同时命中时取词形', () => {
    const m = matchRow(row({ n: 'bci', a: ['bci'], ak: ['acr'] }), 'bci', fieldsForMode('auto'));
    expect(m?.matchField).toBe('term');
  });

  it('模式限定检索字段', () => {
    const r = row({ n: 'braincomputerinterface', a: ['bci', 'naojijiekou', 'njjk', 'interfacecerveaumachine'], ak: ['acr', 'py', 'ini', 'fr'] });
    expect(matchRow(r, 'bci', fieldsForMode('acronym'))).not.toBeNull();
    expect(matchRow(r, 'bci', fieldsForMode('pinyin'))).toBeNull();
    expect(matchRow(r, 'bci', fieldsForMode('en'))).toBeNull();
    expect(matchRow(r, 'naojijiekou', fieldsForMode('pinyin'))).not.toBeNull();
    expect(matchRow(r, 'naojijiekou', fieldsForMode('acronym'))).toBeNull();
    expect(matchRow(r, 'interfacecerveaumachine', fieldsForMode('en'))).not.toBeNull();
    expect(matchRow(r, 'interfacecerveaumachine', fieldsForMode('pinyin'))).toBeNull();
    expect(matchRow(r, 'braincomputerinterface', fieldsForMode('en'))).not.toBeNull();
  });

  it('空键不匹配', () => {
    expect(matchRow(row(), '', fieldsForMode('auto'))).toBeNull();
  });
});

describe('rank：排序（PRD 3.3）', () => {
  function hit(overrides: Partial<RankedHit>): RankedHit {
    return {
      id: 'x',
      term: 'x',
      term_zh: '',
      phonetic: '',
      field: '',
      packId: 'neuro-en',
      academic: true,
      highlight: true,
      matchKind: 'term',
      matchField: 'term',
      acronym: '',
      weight: 0,
      tier: 0,
      ...overrides,
    };
  }

  it('完全匹配排在前缀匹配之前', () => {
    const sorted = [hit({ id: 'p', tier: 1 }), hit({ id: 'e', tier: 0 })].sort(compareHits);
    expect(sorted.map((h) => h.id)).toEqual(['e', 'p']);
  });

  it('同级内学术词库先于兜底词库', () => {
    const sorted = [hit({ id: 'f', academic: false }), hit({ id: 'a', academic: true })].sort(compareHits);
    expect(sorted.map((h) => h.id)).toEqual(['a', 'f']);
  });

  it('同级同源按权重升序', () => {
    const sorted = [hit({ id: 'b', weight: 20 }), hit({ id: 'a', weight: 5 })].sort(compareHits);
    expect(sorted.map((h) => h.id)).toEqual(['a', 'b']);
  });

  it('权重相同按词形稳定排序', () => {
    const sorted = [hit({ id: 'b', term: 'beta' }), hit({ id: 'a', term: 'alpha' })].sort(compareHits);
    expect(sorted.map((h) => h.id)).toEqual(['a', 'b']);
  });

  it('toHit 带出词条展示字段', () => {
    const h = toHit(row({ i: 'neuro-en:eeg', t: 'EEG', z: '脑电', ph: '/iːiːdʒiː/', fd: '神经科学' }), { tier: 0, matchKind: 'term', matchField: 'term' }, true);
    expect(h).toMatchObject({ id: 'neuro-en:eeg', term: 'EEG', term_zh: '脑电', phonetic: '/iːiːdʒiː/', field: '神经科学', academic: true });
  });

  it('toHit 带出缩写，没有缩写时为空串', () => {
    const withAcronym = toHit(
      row({ t: 'brain computer interface', n: 'braincomputerinterface', a: ['bci', 'naojijiekou'], ak: ['acr', 'py'] }),
      { tier: 0, matchKind: 'alias', matchField: 'acr' },
      true,
    );
    expect(withAcronym.acronym).toBe('bci');

    const single = toHit(row({ t: 'computer', n: 'computer', a: ['jisuanji'], ak: ['py'] }), { tier: 1, matchKind: 'term', matchField: 'term' }, true);
    expect(single.acronym).toBe('');
  });
});

describe('SearchIndex', () => {
  const rows: IndexRow[] = [
    row({ i: 'neuro-en:brain-computer-interface', t: 'brain computer interface', n: 'braincomputerinterface', a: ['bci', 'naojijiekou', 'njjk'], ak: ['acr', 'py', 'ini'] }),
    row({ i: 'ecdict-50k:computer', t: 'computer', n: 'computer', a: ['jisuanji', 'jsj'], ak: ['py', 'ini'], p: 'ecdict-50k', h: 0, f: 120 }),
    row({ i: 'neuro-en:computer', t: 'computer', n: 'computer', a: ['jisuanji', 'jsj'], ak: ['py', 'ini'], f: 29 }),
    row({ i: 'ecdict-50k:computing', t: 'computing', n: 'computing', p: 'ecdict-50k', h: 0, f: 300 }),
  ];

  it('未加载分片时返回空，并给出需要的分片键', () => {
    const index = new SearchIndex([ACADEMIC, FALLBACK]);
    expect(index.query('bci')).toEqual([]);
    expect(index.requiredShard('bci')).toBe('b');
    expect(index.isShardLoaded('b')).toBe(false);
  });

  it('加载分片后可以查询', () => {
    const index = SearchIndex.fromRows(rows, [ACADEMIC, FALLBACK]);
    expect(index.isShardLoaded('b')).toBe(true);
    expect(index.query('bci')[0].id).toBe('neuro-en:brain-computer-interface');
  });

  it('loadShard 后可查询，且不影响其他分片', () => {
    const lazy = new SearchIndex([ACADEMIC, FALLBACK]);
    lazy.loadShard({
      key: 'b',
      rows: rows.filter((r) => r.n.startsWith('b') || r.a.some((a) => a.startsWith('b'))),
    });
    expect(lazy.query('bci')[0].id).toBe('neuro-en:brain-computer-interface');
    expect(lazy.isShardLoaded('c')).toBe(false);
    expect(lazy.query('computer')).toEqual([]);
  });

  it('学术词条排在兜底词条之前', () => {
    const index = SearchIndex.fromRows(rows, [ACADEMIC, FALLBACK]);
    const hits = index.query('computer');
    expect(hits[0].id).toBe('neuro-en:computer');
    expect(hits[0].academic).toBe(true);
    expect(hits[1].id).toBe('ecdict-50k:computer');
    expect(hits[1].academic).toBe(false);
    expect(hits[1].highlight).toBe(false);
  });

  it('完全匹配先于前缀匹配', () => {
    const index = SearchIndex.fromRows(rows, [ACADEMIC, FALLBACK]);
    const hits = index.query('comput');
    expect(hits.map((h) => h.id)).toContain('ecdict-50k:computing');
    expect(hits[0].id).toBe('neuro-en:computer');
  });

  it('限制返回条数', () => {
    const index = SearchIndex.fromRows(rows, [ACADEMIC, FALLBACK]);
    expect(index.query('comput', 'auto', 1)).toHaveLength(1);
  });

  it('模式限定：缩写模式查不到拼音别名', () => {
    const index = SearchIndex.fromRows(rows, [ACADEMIC, FALLBACK]);
    expect(index.query('jsj', 'acronym')).toEqual([]);
    expect(index.query('jsj', 'pinyin').map((h) => h.id)).toContain('neuro-en:computer');
  });

  it('空查询返回空', () => {
    const index = SearchIndex.fromRows(rows, [ACADEMIC, FALLBACK]);
    expect(index.query('   ')).toEqual([]);
    expect(index.requiredShard('   ')).toBeNull();
  });

  it('不返回内部排序字段 tier', () => {
    const index = SearchIndex.fromRows(rows, [ACADEMIC, FALLBACK]);
    expect('tier' in index.query('computer')[0]).toBe(false);
  });
});
