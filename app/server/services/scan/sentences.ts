/** 句子切分与词形匹配：扫描写入与出处查询共用同一套归一规则 */
import { findTermInText, matchKeyInNorm, normalizeForMatch, type TermMatch } from '../../../src/lib/termFind';

export { findTermInText, matchKeyInNorm, normalizeForMatch };
export type { TermMatch };

const TERMINATORS = new Set(['.', '!', '?', '。', '！', '？']);
const CLOSERS = new Set(['"', "'", '”', '’', ')', '）', '」', '』', '】', ']']);
const LETTER = /[\p{L}\p{N}]/u;

/** 单句超过这个长度就按空白处切开，避免 PDF 里没有句号的整段被当成一句 */
export const MAX_SENTENCE_CHARS = 400;

const ABBREVIATIONS = new Set([
  'fig', 'figs', 'eq', 'eqs', 'no', 'nos', 'vs', 'cf', 'et', 'al', 'e.g', 'i.e', 'approx',
  'dr', 'prof', 'inc', 'ltd', 'vol', 'pp', 'ch', 'sec', 'ref', 'refs', 'ca', 'mr', 'mrs', 'ms', 'st', 'jr', 'sr',
]);

export interface Sentence {
  text: string;
  /** 这句话在归一化页面文本里的起点 */
  offset: number;
}

/** 空白（含换行）压成单个空格并去掉首尾空白 */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

function tokenBefore(text: string, at: number): string {
  let start = at;
  while (start > 0 && /[\p{L}.]/u.test(text[start - 1])) start -= 1;
  return text.slice(start, at);
}

function isSentenceEnd(text: string, at: number): boolean {
  const prev = text[at - 1] ?? '';
  const next = text[at + 1] ?? '';
  // 小数点：3.14
  if (/\d/u.test(prev) && /\d/u.test(next)) return false;
  const token = tokenBefore(text, at).toLowerCase();
  if (ABBREVIATIONS.has(token)) return false;
  // 单字母后跟字母是作者姓名首字母（Smith A. wrote）；后跟标点或结尾则是短句
  if (token.length === 1) {
    const following = /^\s*(\S)/u.exec(text.slice(at + 1))?.[1] ?? '';
    return !LETTER.test(following);
  }
  return true;
}

const JUNK = /[\s\-–—*#•·|/\\+=~^<>]/u;

function pushPiece(text: string, start: number, end: number, out: Sentence[]): void {
  let from = start;
  let to = end;
  // 去掉首尾的空白与分隔符噪声（PDF 里常有 --- 、 • 之类）
  while (from < to && JUNK.test(text[from])) from += 1;
  while (to > from && JUNK.test(text[to - 1])) to -= 1;
  if (to - from < 2) return;
  if (!LETTER.test(text.slice(from, to))) return;

  let cursor = from;
  while (to - cursor > MAX_SENTENCE_CHARS) {
    let cut = cursor + MAX_SENTENCE_CHARS;
    while (cut > cursor && text[cut] !== ' ') cut -= 1;
    if (cut <= cursor) cut = cursor + MAX_SENTENCE_CHARS;
    out.push({ text: text.slice(cursor, cut).trim(), offset: cursor });
    cursor = cut;
  }
  out.push({ text: text.slice(cursor, to).trim(), offset: cursor });
}

/** 中英句末标点切分，保留每句在归一化文本里的起点 */
export function splitSentences(text: string): Sentence[] {
  const normalized = normalizeWhitespace(text);
  const sentences: Sentence[] = [];
  let start = 0;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (!TERMINATORS.has(ch)) continue;
    if (ch === '.' && !isSentenceEnd(normalized, i)) continue;

    let end = i + 1;
    while (end < normalized.length && CLOSERS.has(normalized[end])) end += 1;
    pushPiece(normalized, start, end, sentences);

    start = end;
    while (start < normalized.length && normalized[start] === ' ') start += 1;
    i = start - 1;
  }

  if (start < normalized.length) pushPiece(normalized, start, normalized.length, sentences);
  return sentences;
}


/** 在一批句子里找词，产出出处命中 */
export function findTermHits(
  term: string,
  sentences: { page: number; text: string }[],
): { page: number; sentence: string; offset: number }[] {
  const hits: { page: number; sentence: string; offset: number }[] = [];
  for (const item of sentences) {
    const match = findTermInText(term, item.text);
    if (match) hits.push({ page: item.page, sentence: item.text, offset: match.offset });
  }
  return hits;
}
