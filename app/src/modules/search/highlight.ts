import { normalizeKey } from './normalize';

export interface MatchPart {
  text: string;
  matched: boolean;
}

interface Projection {
  key: string;
  /** 归一化后每个字符在原始串里的起始下标 */
  start: number[];
  /** 归一化后每个字符在原始串里的结束下标 */
  end: number[];
}

/** 逐字符归一化，并记下每个归一化字符来自原始串的哪一段（归一化会丢掉空格、连字符与重音） */
function project(value: string): Projection {
  let key = '';
  const start: number[] = [];
  const end: number[] = [];
  for (let at = 0; at < value.length; at += 1) {
    const piece = normalizeKey(value[at]);
    for (let i = 0; i < piece.length; i += 1) {
      key += piece[i];
      start.push(at);
      end.push(at + 1);
    }
  }
  return { key, start, end };
}

/** value 里与 query 归一化后相同的每一段原始区间 [起, 止)；不限于开头 */
export function matchRanges(value: string, query: string): Array<[number, number]> {
  const key = normalizeKey(query);
  if (!key) return [];
  const { key: projected, start, end } = project(value);

  const ranges: Array<[number, number]> = [];
  let at = projected.indexOf(key);
  while (at >= 0) {
    ranges.push([start[at], end[at + key.length - 1]]);
    at = projected.indexOf(key, at + key.length);
  }
  return ranges;
}

/** value 开头与 query 归一化后相同的原始字符数；query 不是 value 的开头时返回 0 */
export function matchedPrefixLength(value: string, query: string): number {
  const key = normalizeKey(query);
  if (!key) return 0;
  const { key: projected, end } = project(value);
  return projected.startsWith(key) ? end[key.length - 1] : 0;
}

/** 把 value 切成「与已键入内容相同的部分」和「其余」；每一处相同部分都算，不限于开头 */
export function splitMatch(value: string, query: string): MatchPart[] {
  const ranges = matchRanges(value, query);
  if (ranges.length === 0) return [{ text: value, matched: false }];

  const parts: MatchPart[] = [];
  let at = 0;
  for (const [from, to] of ranges) {
    if (from > at) parts.push({ text: value.slice(at, from), matched: false });
    parts.push({ text: value.slice(from, to), matched: true });
    at = to;
  }
  if (at < value.length) parts.push({ text: value.slice(at), matched: false });
  return parts;
}

export interface Completion {
  /** 追加补全：已键入内容是词形开头，灰字补出剩下的部分 */
  rest: string;
  /** 整词预览：已键入内容不是词形开头，Tab 会把框内整段换成这个词 */
  whole: string;
}

/** 框内灰字预览 Tab 回填后的内容；整词已键入或没有可补的内容时两段都为空 */
export function completionOf(term: string, query: string): Completion {
  const at = matchedPrefixLength(term, query);
  if (at > 0) return { rest: term.slice(at), whole: '' };
  return { rest: '', whole: normalizeKey(query) ? term : '' };
}
