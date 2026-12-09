// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildIndexDoc, buildIndexShards } from '../src/lib/indexBuilder';
import { createOfflineCache, type OfflineCache } from '../src/modules/packs/offlineCache';
import { createOfflineDictionarySource } from '../src/modules/packs/offlineSource';
import { SearchIndex } from '../src/modules/search/engine';
import type { Entry, IndexShardDoc, PackManifest, SearchIndexMeta } from '../src/types';

const MANIFEST: PackManifest = {
  id: 'neuro-en',
  name: '神经工程学术词库',
  version: '1.0.0',
  schema_version: 1,
  entry_count: 2,
  sha256: 'pack-hash-1',
  note: '',
  highlight_default: true,
  built_at: '2026-12-08T01:00:00.000Z',
};

function entryOf(term: string, termZh: string): Entry {
  return {
    id: `neuro-en:${term.toLowerCase()}`,
    term,
    term_zh: termZh,
    phonetic: `/${term.toLowerCase()}/`,
    definitions: [`${termZh}的释义`],
    examples: [],
    fields: ['神经工程'],
    related: [],
    synonyms: [],
    aliases: { pinyin: '', initials: '', acronym: term.toUpperCase(), fr: '' },
    highlight: true,
    source: { packId: 'neuro-en', packHash: 'pack-hash-1', updatedAt: '2026-12-08T01:00:00.000Z' },
  };
}

const ENTRIES: Entry[] = [entryOf('EEG', '脑电图'), entryOf('BCI', '脑机接口')];

const DOC = buildIndexDoc([{ manifest: MANIFEST, entries: ENTRIES }], '2026-12-08T02:00:00.000Z');
const SHARDS = buildIndexShards(DOC.entries);
const META: SearchIndexMeta = {
  version: 1,
  built_at: DOC.built_at,
  packs: DOC.packs,
  entry_count: DOC.entries.length,
  shards: [...SHARDS.keys()].sort().map((key) => ({
    key,
    file: `index/${key}.json`,
    rows: SHARDS.get(key)?.length ?? 0,
    bytes: 1,
  })),
};

const requests: string[] = [];

/** 只认三个预取接口的假服务 */
function stubService(): void {
  requests.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = new URL(url, 'http://127.0.0.1:8765').pathname;
      requests.push(path);
      const body = (value: unknown) => ({ ok: true, status: 200, json: async () => value }) as Response;

      if (path === '/api/index') return body(META);
      if (path.startsWith('/api/index/')) {
        const key = decodeURIComponent(path.slice('/api/index/'.length));
        const rows = SHARDS.get(key);
        if (!rows) return { ok: false, status: 404, json: async () => ({}) } as Response;
        return body({ key, rows } satisfies IndexShardDoc);
      }
      if (path === '/api/entries') return body({ entries: ENTRIES });
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    }),
  );
}

let seq = 0;
let cache: OfflineCache;

beforeEach(() => {
  seq += 1;
  cache = createOfflineCache(`quickdict-offline-${seq}`);
  stubService();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('词库离线副本', () => {
  it('预取把清单、全部分片与全部词条都写进本机', async () => {
    const result = await cache.prefetch();

    expect(result.packs).toBe(1);
    expect(result.shards).toBe(META.shards.length);
    expect(result.entries).toBe(ENTRIES.length);
    expect(requests).toContain('/api/index');
    expect(requests).toContain('/api/entries');
    for (const shard of META.shards) expect(requests).toContain(`/api/index/${shard.key}`);

    expect(await cache.size()).toEqual({ entries: ENTRIES.length, shards: META.shards.length });
    expect((await cache.loadMeta())?.built_at).toBe(META.built_at);
    expect((await cache.loadEntry('neuro-en:eeg'))?.term).toBe('EEG');
  });

  it('离线来源读本机副本，不再发任何请求', async () => {
    await cache.prefetch();
    const before = requests.length;
    const source = createOfflineDictionarySource(cache);

    const meta = await source.loadIndexMeta();
    expect(meta.packs.map((pack) => pack.id)).toEqual(['neuro-en']);
    const shard = await source.loadShard(meta.shards[0].key);
    expect(shard.rows.length).toBeGreaterThan(0);
    expect((await source.getEntry('neuro-en:bci'))?.term_zh).toBe('脑机接口');
    expect(await source.getEntry('neuro-en:missing')).toBeNull();
    expect(requests.length).toBe(before);
  });

  it('离线搜索能查到词，并且带出完整词条', async () => {
    await cache.prefetch();
    const source = createOfflineDictionarySource(cache);
    const meta = await source.loadIndexMeta();
    const index = new SearchIndex(
      meta.packs,
      meta.shards.map((shard) => shard.key),
    );

    for (const shard of meta.shards) index.loadShard(await source.loadShard(shard.key));

    const hits = index.query('eeg', 'auto', 8, 'all');
    expect(hits.map((hit) => hit.term)).toContain('EEG');

    const hit = hits.find((item) => item.term === 'EEG');
    expect(hit?.academic).toBe(true);
    const full = await source.getEntry(hit?.id ?? '');
    expect(full?.definitions).toEqual(['脑电图的释义']);
  });

  it('副本没建立时给出能照做的提示，而不是空结果', async () => {
    const source = createOfflineDictionarySource(cache);
    await expect(source.loadIndexMeta()).rejects.toThrow('离线副本还没有建立');
    await expect(source.loadShard('a')).rejects.toThrow('离线副本缺少分片 a');
  });

  it('clear 清空副本', async () => {
    await cache.prefetch();
    await cache.clear();
    expect(await cache.loadMeta()).toBeNull();
    expect(await cache.size()).toEqual({ entries: 0, shards: 0 });
  });
});
