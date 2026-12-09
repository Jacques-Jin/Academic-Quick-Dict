import type { ScanDb } from '../../db/scanDb';
import type { ScanHit } from '../../../src/types';
import { findTermInText, matchKeyInNorm, normalizeForMatch, splitSentences } from './sentences';

export interface SentenceRow {
  page: number;
  offset: number;
  text: string;
  norm: string;
}

/** 把逐页文本切成带页码的句子行；norm 供 FTS 粗筛，text 保留原文供展示 */
export function sentenceRowsOf(pages: { page: number; text: string }[]): SentenceRow[] {
  const rows: SentenceRow[] = [];
  for (const page of pages) {
    for (const sentence of splitSentences(page.text)) {
      rows.push({
        page: page.page,
        offset: sentence.offset,
        text: sentence.text,
        norm: normalizeForMatch(sentence.text).norm,
      });
    }
  }
  return rows;
}

/**
 * 出处查询：FTS 子串粗筛 + 词边界精筛。
 * 精筛直接用缓存里的 norm，只有要留下展示的命中才回原文换算偏移。
 */
export function queryTerm(db: ScanDb, term: string, limit = 500): { hits: ScanHit[]; total: number } {
  const key = normalizeForMatch(term).norm;
  if (!key) return { hits: [], total: 0 };

  const hits: ScanHit[] = [];
  let total = 0;
  for (const row of db.searchSentences(key)) {
    if (matchKeyInNorm(key, row.norm) < 0) continue;
    total += 1;
    if (hits.length >= limit) continue;
    const match = findTermInText(term, row.text);
    if (!match) continue;
    hits.push({ doc: row.doc, page: row.page, sentence: row.text, term, offset: match.offset });
  }
  return { hits, total };
}

/** 至少出现一个给定词的文献数（扫描统计里的命中文献数） */
export function countHitDocs(db: ScanDb, terms: string[]): number {
  const docs = new Set<string>();
  for (const term of terms) {
    const key = normalizeForMatch(term).norm;
    if (!key) continue;
    for (const row of db.searchSentences(key)) {
      if (matchKeyInNorm(key, row.norm) >= 0) docs.add(row.doc);
    }
  }
  return docs.size;
}

export function cachedAt(db: ScanDb): string | null {
  return db.getMeta('last_scan_at');
}
