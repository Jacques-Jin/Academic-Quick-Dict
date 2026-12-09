import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { api } from '../../lib/api';
import type { Entry, IndexShardDoc, SearchIndexMeta } from '../../types';

interface OfflineSchema extends DBSchema {
  meta: { key: string; value: { key: string; doc: SearchIndexMeta } };
  shards: { key: string; value: { key: string; doc: IndexShardDoc } };
  entries: { key: string; value: Entry };
}

export interface PrefetchResult {
  packs: number;
  shards: number;
  entries: number;
  at: string;
}

export interface OfflineCache {
  saveMeta(doc: SearchIndexMeta): Promise<void>;
  loadMeta(): Promise<SearchIndexMeta | null>;
  saveShard(key: string, doc: IndexShardDoc): Promise<void>;
  loadShard(key: string): Promise<IndexShardDoc | null>;
  saveEntries(entries: Entry[]): Promise<void>;
  loadEntry(id: string): Promise<Entry | null>;
  /** 联网时把索引清单、全部分片与全部词条拉进本机 */
  prefetch(): Promise<PrefetchResult>;
  clear(): Promise<void>;
  size(): Promise<{ entries: number; shards: number }>;
}

/** 一次事务写太多条会被浏览器拖死，分批提交 */
const ENTRY_CHUNK = 2000;

export function createOfflineCache(name = 'quickdict-offline'): OfflineCache {
  let dbPromise: Promise<IDBPDatabase<OfflineSchema>> | null = null;

  function db(): Promise<IDBPDatabase<OfflineSchema>> {
    dbPromise ??= openDB<OfflineSchema>(name, 1, {
      upgrade(database) {
        database.createObjectStore('meta', { keyPath: 'key' });
        database.createObjectStore('shards', { keyPath: 'key' });
        database.createObjectStore('entries', { keyPath: 'id' });
      },
    });
    return dbPromise;
  }

  const cache: OfflineCache = {
    async saveMeta(doc) {
      await (await db()).put('meta', { key: 'index', doc });
    },

    async loadMeta() {
      const row = await (await db()).get('meta', 'index');
      return row?.doc ?? null;
    },

    async saveShard(key, doc) {
      await (await db()).put('shards', { key, doc });
    },

    async loadShard(key) {
      const row = await (await db()).get('shards', key);
      return row?.doc ?? null;
    },

    async saveEntries(entries) {
      const database = await db();
      for (let at = 0; at < entries.length; at += ENTRY_CHUNK) {
        const tx = database.transaction('entries', 'readwrite');
        for (const entry of entries.slice(at, at + ENTRY_CHUNK)) await tx.store.put(entry);
        await tx.done;
      }
    },

    async loadEntry(id) {
      return (await (await db()).get('entries', id)) ?? null;
    },

    async prefetch() {
      const meta = await api.searchIndex();
      await cache.saveMeta(meta);

      let shards = 0;
      for (const shard of meta.shards) {
        await cache.saveShard(shard.key, await api.searchShard(shard.key));
        shards += 1;
      }

      const { entries } = await api.entriesAll();
      await cache.saveEntries(entries);

      return { packs: meta.packs.length, shards, entries: entries.length, at: new Date().toISOString() };
    },

    async clear() {
      const database = await db();
      const tx = database.transaction(['meta', 'shards', 'entries'], 'readwrite');
      await tx.objectStore('meta').clear();
      await tx.objectStore('shards').clear();
      await tx.objectStore('entries').clear();
      await tx.done;
    },

    async size() {
      const database = await db();
      return { entries: await database.count('entries'), shards: await database.count('shards') };
    },
  };

  return cache;
}
