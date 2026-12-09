import { unionRect, type Rect } from '../capture/cropRect';
import { normalizeKey } from '../search/normalize';
import { normalizeOcrWord } from './worker';
import type { OcrWord } from './types';

/** 词组最多合并的词数 */
export const MAX_PHRASE_WORDS = 4;

export interface OcrToken {
  /** 原始 OCR 文本（跨行连字符已拼接） */
  raw: string;
  /** 小写、去首尾标点后的文本 */
  text: string;
  bbox: Rect;
  line: number;
  /** 覆盖的原始 OCR 词下标 */
  wordIndexes: number[];
}

export interface Candidate {
  key: string;
  start: number;
  end: number;
}

export interface TermRef {
  id: string;
  term: string;
  term_zh: string;
  packId: string;
}

export type TermResolver = (key: string) => TermRef | null;

export interface Match extends TermRef {
  /** 图上原文 */
  text: string;
  bbox: Rect;
  /** 覆盖的 token 下标 */
  tokens: number[];
}

export interface MatchResult {
  matches: Match[];
  /** 已识别但未命中高亮词库的词，点击走兜底查询 */
  fallback: OcrToken[];
  /** 识别出的词数 */
  recognized: number;
  /** 命中高亮词库的数量 */
  hits: number;
}

const HYPHEN_END = /[-‐‑‒–—]+$/u;

function verticalOverlap(a: Rect, b: Rect): number {
  return Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
}

/**
 * 把 OCR 词排成 token：按阅读顺序分行，跨行连字符与下一行首词拼成一个词。
 * PRD 9.2：忽略大小写与首尾标点；跨行连字符拼接后参与匹配。
 */
export function tokenize(words: OcrWord[]): OcrToken[] {
  const tokens: OcrToken[] = [];
  for (const [index, word] of words.entries()) {
    const text = normalizeOcrWord(word.text);
    if (!text) continue;

    const previous = tokens[tokens.length - 1];
    const sameLine =
      previous !== undefined && verticalOverlap(previous.bbox, word.bbox) > Math.min(previous.bbox.height, word.bbox.height) * 0.4;
    const line = previous === undefined ? 0 : sameLine ? previous.line : previous.line + 1;

    if (previous && line > previous.line && HYPHEN_END.test(previous.raw.trim())) {
      const joined = `${previous.raw.trim().replace(HYPHEN_END, '')}${word.text.trim()}`;
      tokens[tokens.length - 1] = {
        raw: joined,
        text: normalizeOcrWord(joined),
        bbox: unionRect(previous.bbox, word.bbox),
        line: previous.line,
        wordIndexes: [...previous.wordIndexes, index],
      };
      continue;
    }

    tokens.push({ raw: word.text.trim(), text, bbox: word.bbox, line, wordIndexes: [index] });
  }
  return tokens;
}

/** 每个起点按最长到最短列出候选词组；匹配键去掉空格、连字符与重音 */
export function buildCandidates(tokens: OcrToken[], maxWords = MAX_PHRASE_WORDS): Candidate[] {
  const candidates: Candidate[] = [];
  for (let start = 0; start < tokens.length; start += 1) {
    const longest = Math.min(maxWords, tokens.length - start);
    for (let length = longest; length >= 1; length -= 1) {
      const key = normalizeKey(tokens.slice(start, start + length).map((token) => token.raw).join(' '));
      if (key) candidates.push({ key, start, end: start + length });
    }
  }
  return candidates;
}

/**
 * 取词匹配：从左到右，每个位置先试最长词组，命中就整组吃掉（PRD 9.2 最长匹配合并词组）。
 * 未命中的 token 留给兜底查询。
 */
export function matchTerms(tokens: OcrToken[], resolve: TermResolver): MatchResult {
  const matches: Match[] = [];
  const covered = new Set<number>();

  let index = 0;
  while (index < tokens.length) {
    const longest = Math.min(MAX_PHRASE_WORDS, tokens.length - index);
    let matched = false;
    for (let length = longest; length >= 1; length -= 1) {
      const slice = tokens.slice(index, index + length);
      const key = normalizeKey(slice.map((token) => token.raw).join(' '));
      if (!key) continue;
      const ref = resolve(key);
      if (!ref) continue;
      matches.push({
        ...ref,
        text: slice.map((token) => token.raw).join(' '),
        bbox: slice.map((token) => token.bbox).reduce(unionRect),
        tokens: slice.map((_, offset) => index + offset),
      });
      for (let offset = 0; offset < length; offset += 1) covered.add(index + offset);
      index += length;
      matched = true;
      break;
    }
    if (!matched) index += 1;
  }

  const fallback = tokens.filter((_, at) => !covered.has(at));
  return { matches, fallback, recognized: tokens.length, hits: matches.length };
}

/** 一次完整的匹配流程：分词 → 候选 → 查词库 */
export function matchWords(words: OcrWord[], resolve: TermResolver): MatchResult {
  return matchTerms(tokenize(words), resolve);
}
