import type { IndexPackInfo, IndexRow, IndexShardDoc, SearchHit, SearchIndexDoc, SearchMode } from '../../types';
import { buildIndexShards, shardKeyOf } from '../../lib/indexBuilder';
import { normalizeKey } from './normalize';
import { compareHits, fieldsForMode, matchRow, toHit, type RankedHit } from './rank';

/** 检索范围：`academic` 只查学术词库，`all` 追加兜底词库 */
export type SearchScope = 'all' | 'academic';

/** 精确匹配范围：`highlight` 只认开启高亮且词条参与高亮的词库（取词用） */
export type ExactScope = SearchScope | 'highlight';

export class SearchIndex {
  private readonly shards = new Map<string, IndexRow[]>();
  private readonly academicPacks: Set<string>;
  private readonly highlightPacks: Set<string>;
  /** 清单里存在的分片键；null 表示离线全量索引，不限制 */
  private readonly knownShards: Set<string> | null;

  constructor(packs: IndexPackInfo[] = [], knownShards: Iterable<string> | null = null) {
    this.academicPacks = new Set(packs.filter((p) => p.academic && p.enabled).map((p) => p.id));
    this.highlightPacks = new Set(packs.filter((p) => p.highlight && p.enabled).map((p) => p.id));
    this.knownShards = knownShards === null ? null : new Set(knownShards);
  }

  /** 由完整索引文档构建（基准脚本与离线全量加载用） */
  static fromDoc(doc: SearchIndexDoc): SearchIndex {
    const index = new SearchIndex(doc.packs);
    for (const [key, rows] of buildIndexShards(doc.entries)) index.shards.set(key, rows);
    return index;
  }

  static fromRows(rows: IndexRow[], packs: IndexPackInfo[] = []): SearchIndex {
    const index = new SearchIndex(packs);
    for (const [key, list] of buildIndexShards(rows)) index.shards.set(key, list);
    return index;
  }

  loadShard(doc: IndexShardDoc): void {
    this.shards.set(doc.key, doc.rows);
  }

  isShardLoaded(key: string): boolean {
    return this.shards.has(key);
  }

  /** 清单里有没有这个分片：没有就是没有任何词以它开头，不必请求 */
  hasShard(key: string): boolean {
    return this.knownShards === null || this.knownShards.has(key);
  }

  loadedShardKeys(): string[] {
    return [...this.shards.keys()].sort();
  }

  /** 一次查询只会用到查询键首字符所在的那一片 */
  requiredShard(query: string): string | null {
    const key = normalizeKey(query);
    if (!key) return null;
    return shardKeyOf(key);
  }

  query(query: string, mode: SearchMode = 'auto', limit = 8, scope: SearchScope = 'all'): SearchHit[] {
    const key = normalizeKey(query);
    if (!key) return [];
    const rows = this.shards.get(shardKeyOf(key));
    if (!rows) return [];

    const fields = fieldsForMode(mode);
    const hits: RankedHit[] = [];
    for (const row of rows) {
      if (scope === 'academic' && !this.academicPacks.has(row.p)) continue;
      const match = matchRow(row, key, fields);
      if (match) hits.push(toHit(row, match, this.academicPacks.has(row.p)));
    }
    hits.sort(compareHits);
    return hits.slice(0, limit).map(({ tier: _tier, ...hit }) => hit);
  }

  /** 词库是否属于学术词库（默认检索范围与取词高亮口径都用它） */
  isAcademicPack(packId: string): boolean {
    return this.academicPacks.has(packId);
  }

  /** 词库是否开启取词高亮 */
  isHighlightPack(packId: string): boolean {
    return this.highlightPacks.has(packId);
  }

  /**
   * 取词匹配用：词形或别名与 key 完全相等才算命中（不做前缀匹配）。
   * 学术词库优先，其次参与高亮的词条，再按权重与词形稳定排序。
   */
  exact(key: string, scope: ExactScope = 'all'): IndexRow | null {
    const normalized = normalizeKey(key);
    if (!normalized) return null;
    const rows = this.shards.get(shardKeyOf(normalized));
    if (!rows) return null;

    const rank = (row: IndexRow, asTerm: boolean): number[] => [
      this.academicPacks.has(row.p) ? 0 : 1,
      row.h === 1 ? 0 : 1,
      asTerm ? 0 : 1,
      row.f,
    ];

    let best: IndexRow | null = null;
    let bestRank: number[] = [];
    for (const row of rows) {
      if (scope === 'academic' && !this.academicPacks.has(row.p)) continue;
      if (scope === 'highlight' && (row.h !== 1 || !this.highlightPacks.has(row.p))) continue;
      const asTerm = row.n === normalized;
      if (!asTerm && !row.a.includes(normalized)) continue;
      const candidate = rank(row, asTerm);
      if (!best || compareRank(candidate, bestRank) < 0) {
        best = row;
        bestRank = candidate;
      }
    }
    return best;
  }
}

function compareRank(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}
