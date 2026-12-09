import { describe, expect, it } from 'vitest';
import {
  MAX_SENTENCE_CHARS,
  findTermHits,
  findTermInText,
  normalizeForMatch,
  normalizeWhitespace,
  splitSentences,
} from '../server/services/scan/sentences';

describe('句子切分', () => {
  it('中英句末标点切分并保留起点', () => {
    const text = 'EEG is safe. It records brain activity! 脑电信号很微弱？Yes.';
    const sentences = splitSentences(text);
    expect(sentences.map((s) => s.text)).toEqual([
      'EEG is safe.',
      'It records brain activity!',
      '脑电信号很微弱？',
      'Yes.',
    ]);
    expect(sentences[1].offset).toBe(text.indexOf('It records'));
    expect(sentences[2].offset).toBe(text.indexOf('脑电信号'));
  });

  it('缩写、小数与姓名首字母不切', () => {
    const sentences = splitSentences('See Fig. 3 and et al. results. The value is 3.14 volts. Smith A. wrote it.');
    expect(sentences.map((s) => s.text)).toEqual([
      'See Fig. 3 and et al. results.',
      'The value is 3.14 volts.',
      'Smith A. wrote it.',
    ]);
  });

  it('换行与多余空白压成单个空格', () => {
    expect(normalizeWhitespace('  a\n\n  b \t c  ')).toBe('a b c');
    const sentences = splitSentences('first line\nsecond line. next one.');
    expect(sentences.map((s) => s.text)).toEqual(['first line second line.', 'next one.']);
  });

  it('没有字母数字的片段丢掉', () => {
    expect(splitSentences('--- *** ###').map((s) => s.text)).toEqual([]);
    expect(splitSentences('a. --- b.').map((s) => s.text)).toEqual(['a.', 'b.']);
  });

  it('超长句按空白切开且不丢内容', () => {
    const long = `${'word '.repeat(200)}end.`;
    const sentences = splitSentences(long);
    expect(sentences.length).toBeGreaterThan(1);
    for (const sentence of sentences) expect(sentence.text.length).toBeLessThanOrEqual(MAX_SENTENCE_CHARS);
    expect(sentences.map((s) => s.text).join(' ').replace(/\s+/g, ' ')).toBe(long.trim());
  });
});

describe('词形匹配', () => {
  it('归一：小写、去重音、连字符当空格', () => {
    expect(normalizeForMatch('Électro- Encéphalographie').norm).toBe('electro encephalographie');
  });

  it('按词边界匹配并换算回原文偏移', () => {
    const text = 'The electrode impedance was measured.';
    const match = findTermInText('electrode', text);
    expect(match).not.toBeNull();
    expect(text.slice(match!.offset, match!.offset + match!.length)).toBe('electrode');
  });

  it('词内子串不算命中', () => {
    expect(findTermInText('electrode', 'microelectrodes are used')).toBeNull();
    expect(findTermInText('electrode', 'electrode')).not.toBeNull();
  });

  it('英文复数算命中', () => {
    const match = findTermInText('electrode', 'dry electrodes were printed');
    expect(match).not.toBeNull();
    expect(match!.length).toBe('electrode'.length);
  });

  it('连字符与重音差异不影响命中', () => {
    expect(findTermInText('brain computer interface', 'a brain-computer interface system')).not.toBeNull();
    expect(findTermInText('électrode', 'electrode')).not.toBeNull();
  });

  it('中文词按子串匹配，不做词边界判断', () => {
    expect(findTermInText('脑机接口', '非侵入式脑机接口系统')).not.toBeNull();
  });

  it('空词与无命中返回 null', () => {
    expect(findTermInText('   ', 'anything')).toBeNull();
    expect(findTermInText('quantum', 'nothing here')).toBeNull();
  });

  it('findTermHits 按页产出命中', () => {
    const hits = findTermHits('impedance', [
      { page: 1, text: 'The impedance was low.' },
      { page: 2, text: 'No match here.' },
      { page: 3, text: 'Electrode impedance matters.' },
    ]);
    expect(hits.map((hit) => hit.page)).toEqual([1, 3]);
    expect(hits[1].offset).toBe('Electrode '.length);
  });
});
