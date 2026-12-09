import { describe, expect, it } from 'vitest';
import {
  MAX_PHRASE_WORDS,
  buildCandidates,
  matchTerms,
  matchWords,
  tokenize,
  type OcrToken,
  type TermRef,
  type TermResolver,
} from '../src/modules/ocr/match';
import type { OcrWord } from '../src/modules/ocr/types';

function word(text: string, x: number, y: number, width = 40, height = 12): OcrWord {
  return { text, bbox: { x, y, width, height }, confidence: 90 };
}

function ref(term: string, overrides: Partial<TermRef> = {}): TermRef {
  return {
    id: `neuro-en:${term}`,
    term,
    term_zh: `${term} 的中文名`,
    packId: 'neuro-en',
    ...overrides,
  };
}

function resolverOf(terms: Record<string, TermRef>): TermResolver {
  return (key) => terms[key] ?? null;
}

describe('OCR 分词', () => {
  it('忽略大小写与首尾标点，纯标点的词被丢掉', () => {
    const tokens = tokenize([word(' Electrode.', 0, 0), word('—', 50, 0), word('(EEG)', 80, 0)]);
    expect(tokens.map((token) => token.text)).toEqual(['electrode', 'eeg']);
    expect(tokens[1].wordIndexes).toEqual([2]);
  });

  it('同一行按行号归并，换行才进下一行', () => {
    const tokens = tokenize([word('brain', 0, 0), word('computer', 50, 2), word('interface', 0, 30)]);
    expect(tokens.map((token) => token.line)).toEqual([0, 0, 1]);
  });

  it('跨行连字符与下一行首词拼成一个词', () => {
    const tokens = tokenize([word('electro-', 0, 0), word('encephalography', 0, 30)]);
    expect(tokens).toHaveLength(1);
    expect(tokens[0].raw).toBe('electroencephalography');
    expect(tokens[0].text).toBe('electroencephalography');
    expect(tokens[0].wordIndexes).toEqual([0, 1]);
    expect(tokens[0].bbox).toEqual({ x: 0, y: 0, width: 40, height: 42 });
  });

  it('同一行内的连字符不拼接', () => {
    const tokens = tokenize([word('signal-', 0, 0), word('to', 50, 1)]);
    expect(tokens.map((token) => token.raw)).toEqual(['signal-', 'to']);
  });
});

describe('候选词组', () => {
  it('每个起点从最长到最短列出候选', () => {
    const tokens = tokenize([word('brain', 0, 0), word('computer', 50, 0), word('interface', 100, 0)]);
    const candidates = buildCandidates(tokens);
    expect(candidates.slice(0, 3).map((candidate) => candidate.key)).toEqual([
      'braincomputerinterface',
      'braincomputer',
      'brain',
    ]);
    expect(candidates[0]).toMatchObject({ start: 0, end: 3 });
  });

  it('候选最多合并 MAX_PHRASE_WORDS 个词', () => {
    const tokens = tokenize(
      Array.from({ length: 6 }, (_, i) => word(`w${i}`, i * 50, 0)),
    );
    const fromStart = buildCandidates(tokens).filter((candidate) => candidate.start === 0);
    expect(Math.max(...fromStart.map((candidate) => candidate.end - candidate.start))).toBe(
      MAX_PHRASE_WORDS,
    );
  });

  it('候选键去掉空格、连字符与重音', () => {
    const tokens = tokenize([word('électro-', 0, 0), word('encéphalographie', 50, 0)]);
    expect(buildCandidates(tokens)[0].key).toBe('electroencephalographie');
  });
});

describe('取词匹配', () => {
  const terms = {
    braincomputerinterface: ref('brain computer interface'),
    eeg: ref('EEG'),
    electrode: ref('electrode'),
    signaltonoise: ref('signal to noise ratio'),
    impedance: ref('impedance'),
  };

  it('相邻词按最长匹配合并成一个词组', () => {
    const result = matchWords(
      [word('brain', 0, 0), word('computer', 50, 0), word('interface', 100, 0)],
      resolverOf(terms),
    );
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].term).toBe('brain computer interface');
    expect(result.matches[0].text).toBe('brain computer interface');
    expect(result.matches[0].bbox).toEqual({ x: 0, y: 0, width: 140, height: 12 });
    expect(result.recognized).toBe(3);
    expect(result.hits).toBe(1);
    expect(result.fallback).toEqual([]);
  });

  it('词组命中后不再重复匹配其中的单词', () => {
    const result = matchWords(
      [word('signal', 0, 0), word('to', 50, 0), word('noise', 80, 0), word('ratio', 130, 0)],
      resolverOf({ signaltonoise: ref('signal to noise ratio') }),
    );
    expect(result.matches).toHaveLength(1);
    expect(result.fallback.map((token) => token.text)).toEqual(['ratio']);
  });

  it('未命中的词进兜底列表，命中数与识别数分开统计', () => {
    const result = matchWords(
      [word('EEG', 0, 0), word('quantum', 50, 0), word('electrode', 120, 0)],
      resolverOf(terms),
    );
    expect(result.hits).toBe(2);
    expect(result.recognized).toBe(3);
    expect(result.fallback.map((token) => token.text)).toEqual(['quantum']);
  });

  it('法文别名去重音后参与匹配', () => {
    const result = matchWords(
      [word('électroencéphalographie', 0, 0)],
      resolverOf({ electroencephalographie: ref('electroencephalography') }),
    );
    expect(result.matches[0].term).toBe('electroencephalography');
  });

  it('跨行连字符拼接后命中', () => {
    const result = matchWords(
      [word('electro-', 0, 0), word('encephalography', 0, 30)],
      resolverOf({ electroencephalography: ref('electroencephalography') }),
    );
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].tokens).toEqual([0]);
  });

  it('命中结果带着词库里的词条信息', () => {
    const result = matchWords([word('impedance', 0, 0)], resolverOf(terms));
    expect(result.matches[0]).toMatchObject({
      id: 'neuro-en:impedance',
      term: 'impedance',
      term_zh: 'impedance 的中文名',
      packId: 'neuro-en',
    });
  });

  it('大小写与首尾标点不影响命中', () => {
    const result = matchWords([word('(EEG),', 0, 0)], resolverOf(terms));
    expect(result.matches[0].term).toBe('EEG');
  });

  it('matchTerms 接受已分好的 token', () => {
    const tokens: OcrToken[] = tokenize([word('EEG', 0, 0)]);
    const result = matchTerms(tokens, resolverOf(terms));
    expect(result.matches[0].id).toBe('neuro-en:EEG');
    expect(result.matches[0].tokens).toEqual([0]);
  });
});
