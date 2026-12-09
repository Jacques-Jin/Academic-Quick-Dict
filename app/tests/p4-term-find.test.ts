import { describe, expect, it } from 'vitest';
import { findTermMatches, matchKeyInNorm, normalizeForMatch, splitByTerm } from '../src/lib/termFind';

describe('matchKeyInNorm：直接在缓存的归一文本上找词', () => {
  it('命中返回下标，未命中返回 -1', () => {
    const { norm } = normalizeForMatch('The Electrode impedance is low.');
    expect(matchKeyInNorm('electrode', norm)).toBe(4);
    expect(matchKeyInNorm('impedance', norm)).toBe(14);
    expect(matchKeyInNorm('elect', norm)).toBe(-1);
  });

  it('词内出现不算命中，复数算命中', () => {
    expect(matchKeyInNorm('electrode', 'electrodes are dry')).toBe(0);
    expect(matchKeyInNorm('electrode', 'electrode')).toBe(0);
    expect(matchKeyInNorm('electrode', 'microelectrode')).toBe(-1);
  });

  it('空键返回 -1', () => {
    expect(matchKeyInNorm('', 'anything')).toBe(-1);
  });
});

describe('findTermMatches：全部命中', () => {
  it('按出现顺序返回，互不重叠', () => {
    const matches = findTermMatches('electrode', 'electrode and electrodes and electrode');
    expect(matches.map((match) => match.offset)).toEqual([0, 14, 29]);
    expect(matches.map((match) => match.length)).toEqual([9, 9, 9]);
  });

  it('连字符当空格、重音不敏感，偏移换算回原文', () => {
    const text = 'Électro-encéphalographie';
    const matches = findTermMatches('électro encéphalographie', text);
    expect(matches).toHaveLength(1);
    expect(text.slice(matches[0].offset, matches[0].offset + matches[0].length)).toBe('Électro-encéphalographie');
  });

  it('没有命中时返回空数组', () => {
    expect(findTermMatches('electrode', 'nothing here')).toEqual([]);
    expect(findTermMatches('', 'electrode')).toEqual([]);
  });
});

describe('splitByTerm：切成可高亮的片段', () => {
  it('命中片段与普通片段交替', () => {
    expect(splitByTerm('an electrode here', 'electrode')).toEqual([
      { text: 'an ', hit: false },
      { text: 'electrode', hit: true },
      { text: ' here', hit: false },
    ]);
  });

  it('没有命中时整段原样返回', () => {
    expect(splitByTerm('nothing here', 'electrode')).toEqual([{ text: 'nothing here', hit: false }]);
  });
});
