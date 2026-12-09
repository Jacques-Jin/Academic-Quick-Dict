import type { DictionarySource } from '../packs/source';
import type { IndexRow } from '../../types';
import { shardKeyOf } from '../../lib/indexBuilder';
import { SearchIndex } from '../search/engine';
import { normalizeKey } from '../search/normalize';
import type { Candidate, TermRef, TermResolver } from '../ocr/match';

/** 词库按候选键的首字符懒加载分片，加载后同步查词 */
export interface TermMatcher {
  prepare(candidates: Candidate[]): Promise<void>;
  resolve: TermResolver;
}

export function rowToTermRef(row: IndexRow): TermRef {
  return {
    id: row.i,
    term: row.t,
    term_zh: row.z,
    packId: row.p,
  };
}

/**
 * 取词匹配用的词库读取器：一次准备把候选键涉及的分片全部加载，
 * 之后 `resolve` 是同步的，方便对每个候选反复查。
 */
export function createTermMatcher(source: DictionarySource): TermMatcher {
  let index: SearchIndex | null = null;
  const loading = new Map<string, Promise<void>>();

  async function ensureIndex(): Promise<SearchIndex> {
    if (index) return index;
    const meta = await source.loadIndexMeta();
    index = new SearchIndex(
      meta.packs,
      meta.shards.map((shard) => shard.key),
    );
    return index;
  }

  return {
    async prepare(candidates: Candidate[]): Promise<void> {
      const ready = await ensureIndex();
      const keys = new Set<string>();
      for (const candidate of candidates) {
        const key = normalizeKey(candidate.key);
        if (!key) continue;
        const shardKey = shardKeyOf(key);
        // 索引里没有以该字符开头的词（如截图里的数字），不必请求分片
        if (ready.hasShard(shardKey)) keys.add(shardKey);
      }
      await Promise.all(
        [...keys].map(async (shardKey) => {
          if (ready.isShardLoaded(shardKey)) return;
          let task = loading.get(shardKey);
          if (!task) {
            task = source.loadShard(shardKey).then((doc) => {
              ready.loadShard(doc);
            });
            loading.set(shardKey, task);
          }
          await task;
        }),
      );
    },

    resolve(key: string): TermRef | null {
      if (!index) return null;
      // 只有参与取词高亮的词条才算命中；其余词留给兜底查询（PRD A6、A18）
      const row = index.exact(key, 'highlight');
      return row ? rowToTermRef(row) : null;
    },
  };
}
