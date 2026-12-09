/** 词形归一与词边界匹配：扫描写入、出处查询、阅读器高亮共用同一套规则 */

const HYPHENS = /[-‐‑‒–—−­]/u;
const LETTER = /[\p{L}\p{N}]/u;
const HAN = /\p{Script=Han}/u;

export interface TermMatch {
  /** 命中起点在原文里的下标 */
  offset: number;
  /** 命中长度（按原文计） */
  length: number;
}

/** 命中在归一化文本里的区间 */
interface NormHit {
  at: number;
  end: number;
}

function foldChar(ch: string): string {
  return ch.normalize('NFD').replace(/[̀-ͯ]/gu, '').toLowerCase();
}

/**
 * 匹配用归一：小写、去重音、连字符当空格、空白压成单个空格。
 * map[i] 是归一后第 i 个字符在原文里的下标，用来把命中位置换算回原文。
 */
export function normalizeForMatch(text: string): { norm: string; map: number[] } {
  let norm = '';
  const map: number[] = [];
  let pendingSpace = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (/\s/u.test(ch) || HYPHENS.test(ch)) {
      pendingSpace = norm.length > 0;
      continue;
    }
    if (pendingSpace) {
      norm += ' ';
      map.push(i);
      pendingSpace = false;
    }
    for (const folded of foldChar(ch)) {
      norm += folded;
      map.push(i);
    }
  }

  return { norm, map };
}

function isBoundary(norm: string, at: number, end: number): boolean {
  const before = at === 0 ? '' : norm[at - 1];
  if (before !== '' && LETTER.test(before)) return false;

  const after = end === norm.length ? '' : norm[end];
  if (after === '' || !LETTER.test(after)) return true;

  // 允许英文复数：electrode → electrodes
  const rest = norm.slice(end);
  const plural = /^(es|s)/u.exec(rest);
  if (!plural) return false;
  const next = rest[plural[0].length] ?? '';
  return next === '' || !LETTER.test(next);
}

function nextNormHit(key: string, loose: boolean, norm: string, from: number): NormHit | null {
  let cursor = from;
  while (cursor <= norm.length - key.length) {
    const at = norm.indexOf(key, cursor);
    if (at < 0) return null;
    const end = at + key.length;
    if (loose || isBoundary(norm, at, end)) return { at, end };
    cursor = at + 1;
  }
  return null;
}

function toMatch(hit: NormHit, map: number[]): TermMatch {
  return { offset: map[hit.at], length: map[hit.end - 1] - map[hit.at] + 1 };
}

/**
 * 在已经归一化的文本里找词（缓存行自带 norm，不必再归一一遍）：
 * 返回命中起点下标，没有命中返回 -1。
 */
export function matchKeyInNorm(key: string, norm: string): number {
  if (!key) return -1;
  return nextNormHit(key, HAN.test(key), norm, 0)?.at ?? -1;
}

/**
 * 在一段文本里找词：词形归一后按词边界匹配（允许英文复数），
 * 中文词不做词边界判断。返回第一处命中。
 */
export function findTermInText(term: string, text: string): TermMatch | null {
  const key = normalizeForMatch(term).norm;
  if (!key) return null;
  const { norm, map } = normalizeForMatch(text);
  const hit = nextNormHit(key, HAN.test(key), norm, 0);
  return hit ? toMatch(hit, map) : null;
}

/** 找出文本里的全部命中（阅读器高亮与出处句高亮用），按出现顺序、互不重叠 */
export function findTermMatches(term: string, text: string): TermMatch[] {
  const key = normalizeForMatch(term).norm;
  if (!key) return [];
  const { norm, map } = normalizeForMatch(text);
  const loose = HAN.test(key);

  const matches: TermMatch[] = [];
  let cursor = 0;
  for (;;) {
    const hit = nextNormHit(key, loose, norm, cursor);
    if (!hit) break;
    matches.push(toMatch(hit, map));
    cursor = hit.end;
  }
  return matches;
}

export interface TextSegment {
  text: string;
  hit: boolean;
}

/** 把文本按命中切成片段，命中片段由调用方包 <mark> */
export function splitByTerm(text: string, term: string): TextSegment[] {
  const matches = findTermMatches(term, text);
  if (matches.length === 0) return [{ text, hit: false }];

  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.offset > cursor) segments.push({ text: text.slice(cursor, match.offset), hit: false });
    segments.push({ text: text.slice(match.offset, match.offset + match.length), hit: true });
    cursor = match.offset + match.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), hit: false });
  return segments;
}
