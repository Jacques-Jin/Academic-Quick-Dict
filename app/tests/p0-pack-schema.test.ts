import { describe, expect, it } from 'vitest';
import { validateEntry, validateManifest, validatePack } from '../src/lib/packSchema';
import type { Entry, PackManifest } from '../src/types';

function makeEntry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 'neuro-en:brain-computer-interface',
    term: 'brain computer interface',
    term_zh: '脑机接口',
    phonetic: '/ˈbreɪn kəmˈpjuːtər ˈɪntərfeɪs/',
    definitions: ['一种在人脑与外部设备之间建立直接通信通路的技术。'],
    examples: ['BCI systems decode neural signals.'],
    fields: ['生物医学工程'],
    related: ['electroencephalography'],
    synonyms: ['brain-machine interface'],
    aliases: { pinyin: 'nao ji jie kou', initials: 'njjk', acronym: 'bci', fr: '' },
    highlight: true,
    source: { packId: 'neuro-en', packHash: 'abc123', updatedAt: '2026-12-07' },
    ...overrides,
  };
}

function makeManifest(overrides: Partial<PackManifest> = {}): PackManifest {
  return {
    id: 'neuro-en',
    name: '神经工程学术词库',
    version: '1.0.0',
    schema_version: 1,
    entry_count: 1,
    sha256: 'abc123',
    note: '自建学术词库',
    highlight_default: true,
    built_at: '2026-12-07',
    ...overrides,
  };
}

describe('validateManifest', () => {
  it('完整 manifest 通过', () => {
    expect(validateManifest(makeManifest())).toEqual([]);
  });

  it('缺字段报错', () => {
    const errors = validateManifest(makeManifest({ name: '' }));
    expect(errors.some((e) => e.includes('manifest.name'))).toBe(true);
  });

  it('类型错误报错', () => {
    const errors = validateManifest({ ...makeManifest(), schema_version: '1' });
    expect(errors.some((e) => e.includes('schema_version'))).toBe(true);
  });
});

describe('validateEntry', () => {
  it('完整词条通过', () => {
    expect(validateEntry(makeEntry(), 'neuro-en')).toEqual([]);
  });

  it('id 必须以词库 id 开头', () => {
    const errors = validateEntry(makeEntry({ id: 'other:brain-computer-interface' }), 'neuro-en');
    expect(errors.some((e) => e.includes('未以 neuro-en: 开头'))).toBe(true);
  });

  it('id 必须等于 packId:归一词形', () => {
    const errors = validateEntry(makeEntry({ id: 'neuro-en:BCI' }), 'neuro-en');
    expect(errors.some((e) => e.includes('id 与词形不匹配'))).toBe(true);
  });

  it('definitions 不能为空数组', () => {
    const errors = validateEntry(makeEntry({ definitions: [] }), 'neuro-en');
    expect(errors.some((e) => e.includes('definitions'))).toBe(true);
  });

  it('aliases 四项都必须存在', () => {
    const entry = makeEntry();
    const broken = { ...entry, aliases: { pinyin: 'x', initials: 'x', acronym: 'x' } };
    const errors = validateEntry(broken, 'neuro-en');
    expect(errors.some((e) => e.includes('aliases.fr'))).toBe(true);
  });

  it('source 三项都必须存在', () => {
    const entry = makeEntry();
    const broken = { ...entry, source: { packId: 'neuro-en', packHash: '', updatedAt: '2026-12-07' } };
    const errors = validateEntry(broken, 'neuro-en');
    expect(errors.some((e) => e.includes('source.packHash'))).toBe(true);
  });

  it('weight 可缺省但必须是数字', () => {
    expect(validateEntry(makeEntry({ weight: undefined }), 'neuro-en')).toEqual([]);
    expect(validateEntry(makeEntry({ weight: 12 }), 'neuro-en')).toEqual([]);
    const errors = validateEntry({ ...makeEntry(), weight: '12' }, 'neuro-en');
    expect(errors.some((e) => e.includes('weight'))).toBe(true);
  });
});

describe('validatePack', () => {
  it('词库整体通过', () => {
    expect(validatePack(makeManifest(), [makeEntry()]).ok).toBe(true);
  });

  it('id 重复报错', () => {
    const result = validatePack(makeManifest({ entry_count: 2 }), [makeEntry(), makeEntry()]);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('id 重复'))).toBe(true);
  });

  it('entry_count 与实际条数不一致报错', () => {
    const result = validatePack(makeManifest({ entry_count: 5 }), [makeEntry()]);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('entry_count'))).toBe(true);
  });

  it('entries 不是数组报错', () => {
    const result = validatePack(makeManifest(), { nope: true });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('entries 必须为数组'))).toBe(true);
  });
});
