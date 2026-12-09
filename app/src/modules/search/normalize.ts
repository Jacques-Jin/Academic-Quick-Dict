import type { SearchMode } from '../../types';

/** 全角标点与常见符号统一清理后再归一 */
const PUNCT_RE = /[^\p{L}\p{N}\s-]/gu;

/** id 归一：全小写、去首尾空白、空白与连字符统一为 `-`、去除其余标点 */
export function normalizeTerm(term: string): string {
  return term
    .trim()
    .toLowerCase()
    .replace(PUNCT_RE, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 去除重音符号（法文别名用） */
export function stripAccents(input: string): string {
  return input.normalize('NFD').replace(/\p{M}/gu, '');
}

/** 匹配键：小写、去重音、去掉所有非字母数字（含空格与连字符），中文保留 */
export function normalizeKey(input: string): string {
  return stripAccents(input)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function makeEntryId(packId: string, term: string): string {
  return `${packId}:${normalizeTerm(term)}`;
}

const CJK_RE = /[\p{Script=Han}]/u;

export function hasCJK(input: string): boolean {
  return CJK_RE.test(input);
}

export function isAsciiAlphaNum(input: string): boolean {
  return /^[a-z0-9]+$/.test(input);
}

/** 由英文词形生成首字母缩写；单词数 < 2 时返回空串 */
export function makeAcronym(term: string): string {
  const words = term
    .toLowerCase()
    .split(/[\s-]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  if (words.length < 2) return '';
  return words.map((w) => w[0]).join('');
}

export type ModeHint = SearchMode | 'unknown';

export interface NormalizedQuery {
  raw: string;
  /** 匹配键：去重音、小写、去掉非字母数字 */
  key: string;
  /** 自动识别出的模式提示，仅用于模式 chips 的提示，不改变检索范围 */
  hint: ModeHint;
}

/**
 * 纯字符串层面的模式提示：
 * - 含中文或无法归类的字符 → unknown（chips 亮橙提示手动选择）
 * - 含空格/连字符/数字或较长的大写词 → en
 * - 短且无元音 → acronym
 * - 其余小写字母串 → pinyin
 */
export function detectMode(query: string): ModeHint {
  const text = stripAccents(query).trim();
  if (!text) return 'auto';
  if (hasCJK(text)) return 'unknown';
  if (/[\s-]/.test(text)) return 'en';
  if (/[^A-Za-z0-9]/.test(text)) return 'unknown';
  if (/[A-Z]/.test(text)) return text.length <= 6 ? 'acronym' : 'en';
  if (!/[aeiou]/.test(text)) return 'acronym';
  return text.length <= 3 ? 'acronym' : 'pinyin';
}

export function normalizeQuery(query: string): NormalizedQuery {
  return { raw: query, key: normalizeKey(query), hint: detectMode(query) };
}
