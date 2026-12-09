import type { AliasKind, IndexRow, SearchHit, SearchMode } from '../../types';

export type MatchField = AliasKind | 'term';

export interface RowMatch {
  /** 0 = 完全匹配，1 = 前缀匹配（PRD 3.3） */
  tier: 0 | 1;
  matchKind: 'term' | 'alias';
  matchField: MatchField;
}

const MODE_FIELDS: Record<SearchMode, MatchField[]> = {
  auto: ['term', 'acr', 'py', 'ini', 'fr'],
  en: ['term', 'fr'],
  pinyin: ['py', 'ini'],
  acronym: ['acr'],
};

export function fieldsForMode(mode: SearchMode): MatchField[] {
  return MODE_FIELDS[mode];
}

/**
 * 在一行里找最佳匹配：完全匹配优先，其次词形优先于别名。
 * 缩写与全拼同等参与排序（PRD 3.3 第 3 条），因此别名之间不区分先后。
 */
export function matchRow(row: IndexRow, key: string, fields: MatchField[]): RowMatch | null {
  if (!key) return null;
  let best: RowMatch | null = null;

  if (fields.includes('term')) {
    if (row.n === key) best = { tier: 0, matchKind: 'term', matchField: 'term' };
    else if (row.n.startsWith(key)) best = { tier: 1, matchKind: 'term', matchField: 'term' };
  }

  for (let i = 0; i < row.a.length; i += 1) {
    const field = row.ak[i];
    if (!fields.includes(field)) continue;
    const value = row.a[i];
    if (!value) continue;
    if (value === key) {
      if (!best || best.tier > 0) best = { tier: 0, matchKind: 'alias', matchField: field };
    } else if (value.startsWith(key)) {
      if (!best) best = { tier: 1, matchKind: 'alias', matchField: field };
    }
  }
  return best;
}

export interface RankedHit extends SearchHit {
  tier: 0 | 1;
  academic: boolean;
}

/** PRD 3.3：完全匹配 → 前缀；同级内学术词库先于兜底词库；再按权重升序；最后按词形稳定排序 */
export function compareHits(a: RankedHit, b: RankedHit): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  if (a.academic !== b.academic) return a.academic ? -1 : 1;
  if (a.weight !== b.weight) return a.weight - b.weight;
  const byTerm = a.term.localeCompare(b.term);
  if (byTerm !== 0) return byTerm;
  return a.id.localeCompare(b.id);
}

export function toHit(row: IndexRow, match: RowMatch, academic: boolean): RankedHit {
  return {
    id: row.i,
    term: row.t,
    term_zh: row.z,
    phonetic: row.ph,
    field: row.fd,
    packId: row.p,
    academic,
    highlight: row.h === 1,
    matchKind: match.matchKind,
    matchField: match.matchField,
    acronym: row.a[row.ak.indexOf('acr')] ?? '',
    weight: row.f,
    tier: match.tier,
  };
}
