import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DictionarySource } from '../packs/source';
import { useIndexEpoch } from '../packs/indexEpoch';
import type { IndexPackInfo, IndexRow, SearchHit, SearchMode } from '../../types';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { SearchIndex, type SearchScope } from './engine';
import { detectMode, normalizeKey, type ModeHint } from './normalize';

export const SEARCH_DEBOUNCE_MS = 120;
export const SUGGESTION_LIMIT = 8;

export type IndexStatus = 'loading' | 'ready' | 'error';

export interface UseSearchOptions {
  query: string;
  mode: SearchMode;
  scope: SearchScope;
  /** Tab 补全后保持当前列表，不再按新输入重查 */
  hold?: boolean;
  limit?: number;
}

export interface UseSearchResult {
  status: IndexStatus;
  packs: IndexPackInfo[];
  hits: SearchHit[];
  /** 正在等待分片加载 */
  searching: boolean;
  error: string | null;
  hint: ModeHint;
  /** 已经送去检索的输入值；与当前输入不同说明还在防抖窗口内 */
  debouncedQuery: string;
  reload: () => void;
  /** 直接按词形解析一条命中（关联词跳转用），必要时加载分片 */
  resolve: (term: string, scope?: SearchScope) => Promise<SearchHit | null>;
  /** 按词形或别名完全相等解析（图钉兜底查询用） */
  resolveExact: (term: string, scope?: SearchScope) => Promise<IndexRow | null>;
}

export function useSearch(source: DictionarySource, options: UseSearchOptions): UseSearchResult {
  const { query, mode, scope, hold = false, limit = SUGGESTION_LIMIT } = options;
  const debounced = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);

  const [status, setStatus] = useState<IndexStatus>('loading');
  const [packs, setPacks] = useState<IndexPackInfo[]>([]);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  // 词库变更后索引已重建，丢弃本页缓存的分片重新加载
  const epoch = useIndexEpoch();

  const indexRef = useRef<SearchIndex | null>(null);
  const tokenRef = useRef(0);

  const reload = useCallback(() => setReloadToken((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    source
      .loadIndexMeta()
      .then((meta) => {
        if (cancelled) return;
        indexRef.current = new SearchIndex(
          meta.packs,
          meta.shards.map((shard) => shard.key),
        );
        setPacks(meta.packs);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        indexRef.current = null;
        setStatus('error');
        setError(err instanceof Error ? err.message : '索引清单加载失败');
      });
    return () => {
      cancelled = true;
    };
  }, [source, reloadToken, epoch]);

  useEffect(() => {
    if (status !== 'ready') return;
    if (hold) {
      setSearching(false);
      return;
    }
    const index = indexRef.current;
    if (!index) return;

    if (!normalizeKey(debounced)) {
      setHits([]);
      setSearching(false);
      return;
    }

    const shardKey = index.requiredShard(debounced);
    if (!shardKey || !index.hasShard(shardKey)) {
      setHits([]);
      setSearching(false);
      return;
    }

    const token = (tokenRef.current += 1);
    if (index.isShardLoaded(shardKey)) {
      setHits(index.query(debounced, mode, limit, scope));
      setSearching(false);
      return;
    }

    let cancelled = false;
    setHits([]);
    setSearching(true);
    source
      .loadShard(shardKey)
      .then((doc) => {
        if (cancelled || token !== tokenRef.current) return;
        index.loadShard(doc);
        setHits(index.query(debounced, mode, limit, scope));
        setSearching(false);
      })
      .catch((err: unknown) => {
        if (cancelled || token !== tokenRef.current) return;
        setSearching(false);
        setError(err instanceof Error ? err.message : '索引分片加载失败');
      });

    return () => {
      cancelled = true;
    };
  }, [source, debounced, mode, scope, hold, limit, status, reloadToken, epoch]);

  const resolve = useCallback(
    async (term: string, resolveScope: SearchScope = 'all'): Promise<SearchHit | null> => {
      const index = indexRef.current;
      if (!index || status !== 'ready') return null;
      const shardKey = index.requiredShard(term);
      if (!shardKey || !index.hasShard(shardKey)) return null;
      if (!index.isShardLoaded(shardKey)) index.loadShard(await source.loadShard(shardKey));
      return index.query(term, 'auto', 1, resolveScope)[0] ?? null;
    },
    [source, status, epoch],
  );

  /** 兜底查询用：词形或别名完全相等才算命中，不做前缀匹配 */
  const resolveExact = useCallback(
    async (term: string, resolveScope: SearchScope = 'all'): Promise<IndexRow | null> => {
      const index = indexRef.current;
      if (!index || status !== 'ready') return null;
      const shardKey = index.requiredShard(term);
      if (!shardKey || !index.hasShard(shardKey)) return null;
      if (!index.isShardLoaded(shardKey)) index.loadShard(await source.loadShard(shardKey));
      return index.exact(term, resolveScope);
    },
    [source, status, epoch],
  );

  const hint = useMemo(() => detectMode(query), [query]);

  return { status, packs, hits, searching, error, hint, debouncedQuery: debounced, reload, resolve, resolveExact };
}
