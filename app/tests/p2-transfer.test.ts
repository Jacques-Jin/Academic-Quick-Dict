import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/lib/hash';
import {
  buildExport,
  canonicalJson,
  emptyPayload,
  mergePayload,
  parseExport,
  payloadOf,
  RECENT_MAX,
  snapshotOf,
  USERDATA_SCHEMA,
  verifyExport,
} from '../src/modules/userdata/transfer';
import type { Entry, UserDataPayload, WordSnapshot } from '../src/types';

function snapshot(term: string, packId = 'neuro-en'): WordSnapshot {
  return {
    term,
    term_zh: `${term} 的中文名`,
    phonetic: `/${term}/`,
    definitions: [`${term} 的释义`],
    packId,
    packHash: 'pack-hash-1',
  };
}

function word(entryId: string, term: string, addedAt: string) {
  return { entryId, addedAt, snapshot: snapshot(term) };
}

const entry: Entry = {
  id: 'neuro-en:eeg',
  term: 'EEG',
  term_zh: '脑电图',
  phonetic: '/ˈiːdʒiːdʒiː/',
  definitions: ['脑电图', '脑电信号'],
  examples: [],
  fields: ['神经工程'],
  related: [],
  synonyms: [],
  aliases: { pinyin: 'nao dian tu', initials: 'ndt', acronym: 'eeg', fr: '' },
  highlight: true,
  source: { packId: 'neuro-en', packHash: 'hash-1', updatedAt: '2026-12-08T00:00:00.000Z' },
};

describe('canonicalJson 与快照', () => {
  it('键顺序不影响结果，数组保持顺序', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(canonicalJson([1, 2])).toBe('[1,2]');
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(canonicalJson(null)).toBe('null');
  });

  it('快照复制释义数组，不与词条共享引用', () => {
    const snap = snapshotOf(entry);
    expect(snap).toEqual({
      term: 'EEG',
      term_zh: '脑电图',
      phonetic: '/ˈiːdʒiːdʒiː/',
      definitions: ['脑电图', '脑电信号'],
      packId: 'neuro-en',
      packHash: 'hash-1',
    });
    snap.definitions.push('改坏了');
    expect(entry.definitions).toHaveLength(2);
  });
});

describe('导出文件的校验值', () => {
  const payload: UserDataPayload = {
    words: [word('neuro-en:eeg', 'EEG', '2026-12-08T01:00:00.000Z')],
    tags: [{ name: '难词', color: '#e95420' }],
    entryTags: [{ entryId: 'neuro-en:eeg', tagName: '难词' }],
    settings: { motion: 'reduced' },
    recent: [{ query: 'eeg', at: '2026-12-08T02:00:00.000Z' }],
  };

  it('导出带 schema、版本、导出时间与载荷校验值', async () => {
    const data = await buildExport(payload, new Date('2026-12-08T03:00:00.000Z'));

    expect(data.schema).toBe(USERDATA_SCHEMA);
    expect(data.version).toBe(1);
    expect(data.exportedAt).toBe('2026-12-08T03:00:00.000Z');
    expect(data.payloadSha256).toBe(await sha256Hex(canonicalJson(payload)));
    expect(payloadOf(data)).toEqual(payload);
    expect(await verifyExport(data)).toBe(true);
  });

  it('载荷被改动后校验不过', async () => {
    const data = await buildExport(payload);
    data.words.push(word('neuro-en:erp', 'ERP', '2026-12-08T04:00:00.000Z'));
    expect(await verifyExport(data)).toBe(false);
  });

  it('格式不对的文件一律拒收', async () => {
    const good = await buildExport(payload);
    expect(parseExport(good).ok).toBe(true);

    expect(parseExport(null)).toEqual({ ok: false, error: '不是 JSON 对象' });
    expect(parseExport({ ...good, schema: 'other' }).ok).toBe(false);
    expect(parseExport({ ...good, version: 2 })).toEqual({ ok: false, error: '不支持的版本 2' });
    expect(parseExport({ ...good, payloadSha256: 'short' }).ok).toBe(false);
    expect(parseExport({ ...good, words: 'nope' }).ok).toBe(false);
    expect(parseExport({ ...good, tags: [{}] }).ok).toBe(false);
    expect(parseExport({ ...good, entryTags: [{ entryId: 'x' }] }).ok).toBe(false);
    expect(parseExport({ ...good, settings: { motion: 1 } }).ok).toBe(false);
    expect(parseExport({ ...good, recent: [{ query: 'eeg' }] }).ok).toBe(false);
    expect(
      parseExport({ ...good, words: [{ entryId: 'x', addedAt: 'now', snapshot: { term: 'x' } }] }).ok,
    ).toBe(false);
  });
});

describe('导入合并', () => {
  const current: UserDataPayload = {
    words: [
      word('neuro-en:eeg', 'EEG', '2026-12-08T01:00:00.000Z'),
      word('neuro-en:electrode', 'electrode', '2026-12-08T02:00:00.000Z'),
    ],
    tags: [
      { name: '难词', color: '#e95420' },
      { name: '考试', color: '#7dd3fc' },
    ],
    entryTags: [
      { entryId: 'neuro-en:eeg', tagName: '难词' },
      { entryId: 'neuro-en:electrode', tagName: '考试' },
    ],
    settings: { motion: 'reduced', scan_root: 'D:/文献' },
    recent: [
      { query: 'eeg', at: '2026-12-08T01:00:00.000Z' },
      { query: 'bci', at: '2026-12-08T02:00:00.000Z' },
    ],
  };

  it('相同内容导入后摘要全为零，再合并一次结果不变', () => {
    const { payload, summary } = mergePayload(current, structuredClone(current));

    expect(summary.words).toEqual({ added: 0, updated: 0 });
    expect(summary.tags).toEqual({ added: 0, updated: 0 });
    expect(summary.entryTags.added).toBe(0);
    expect(summary.settings).toEqual({ added: 0, updated: 0 });
    expect(summary.recent.added).toBe(0);
    expect(summary.conflicts).toEqual([]);
    expect(payload.words).toHaveLength(current.words.length);
    expect(payload.tags).toHaveLength(current.tags.length);
    expect(payload.entryTags).toHaveLength(current.entryTags.length);
    expect(mergePayload(payload, structuredClone(current)).payload).toEqual(payload);
  });

  it('同 id 以导入方为准并列出冲突', () => {
    const incoming = emptyPayload();
    const changed = word('neuro-en:eeg', 'EEG', '2026-12-08T01:00:00.000Z');
    changed.snapshot.definitions = ['改过的释义'];
    incoming.words = [changed, word('neuro-en:erp', 'ERP', '2026-12-08T03:00:00.000Z')];

    const { payload, summary } = mergePayload(current, incoming);

    expect(summary.words).toEqual({ added: 1, updated: 1 });
    expect(summary.conflicts).toEqual([
      { kind: 'word', key: 'neuro-en:eeg', detail: '快照或加入时间不同，已按导入方覆盖' },
    ]);
    expect(payload.words.find((item) => item.entryId === 'neuro-en:eeg')?.snapshot.definitions).toEqual([
      '改过的释义',
    ]);
    expect(payload.words).toHaveLength(3);
  });

  it('tag 按名称忽略大小写合并，颜色冲突按导入方覆盖', () => {
    const incoming = emptyPayload();
    incoming.tags = [
      { name: '难词', color: '#ffc46b' },
      { name: '  新标签 ', color: '#86efac' },
    ];

    const { payload, summary } = mergePayload(current, incoming);

    expect(summary.tags).toEqual({ added: 1, updated: 1 });
    expect(summary.conflicts).toEqual([
      { kind: 'tag', key: '难词', detail: '颜色不同，已按导入方覆盖' },
    ]);
    expect(payload.tags).toHaveLength(3);
    expect(payload.tags).toContainEqual({ name: '考试', color: '#7dd3fc' });
    expect(payload.tags).toContainEqual({ name: '难词', color: '#ffc46b' });
    expect(payload.tags).toContainEqual({ name: '新标签', color: '#86efac' });
  });

  it('关联取并集，指向不存在词或 tag 的关联丢弃', () => {
    const incoming = emptyPayload();
    incoming.entryTags = [
      { entryId: 'neuro-en:eeg', tagName: '考试' },
      { entryId: 'neuro-en:eeg', tagName: '难词' },
      { entryId: 'neuro-en:missing', tagName: '难词' },
      { entryId: 'neuro-en:eeg', tagName: '不存在的 tag' },
    ];

    const { payload, summary } = mergePayload(current, incoming);

    expect(summary.entryTags.added).toBe(1);
    expect(payload.entryTags).toHaveLength(3);
    expect(payload.entryTags).toContainEqual({ entryId: 'neuro-en:eeg', tagName: '考试' });
  });

  it('设置项同键按导入方覆盖并记冲突', () => {
    const incoming = emptyPayload();
    incoming.settings = { motion: 'off', ocr_quality: 'standard' };

    const { payload, summary } = mergePayload(current, incoming);

    expect(summary.settings).toEqual({ added: 1, updated: 1 });
    expect(payload.settings).toEqual({
      motion: 'off',
      scan_root: 'D:/文献',
      ocr_quality: 'standard',
    });
    expect(summary.conflicts).toEqual([
      { kind: 'setting', key: 'motion', detail: '值不同，已按导入方覆盖' },
    ]);
  });

  it('最近查询去重、保留最新时间并截到 8 条', () => {
    const incoming = emptyPayload();
    incoming.recent = [
      { query: 'EEG', at: '2026-12-08T05:00:00.000Z' },
      ...Array.from({ length: 9 }, (_, index) => ({
        query: `q${index}`,
        at: `2026-12-08T0${index}:00:00.000Z`,
      })),
    ];

    const { payload, summary } = mergePayload(current, incoming);

    expect(payload.recent).toHaveLength(RECENT_MAX);
    expect(payload.recent.filter((item) => item.query.toLowerCase() === 'eeg')).toEqual([
      { query: 'EEG', at: '2026-12-08T05:00:00.000Z' },
    ]);
    expect(payload.recent.map((item) => item.at)).toEqual(
      [...payload.recent.map((item) => item.at)].sort((a, b) => b.localeCompare(a)),
    );
    expect(summary.recent.added).toBe(9);
  });
});
