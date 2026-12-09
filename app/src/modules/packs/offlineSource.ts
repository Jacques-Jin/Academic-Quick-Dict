import type { DictionarySource } from './source';
import type { OfflineCache } from './offlineCache';

/** 离线时的词库来源：全部读本机 IndexedDB 副本 */
export function createOfflineDictionarySource(cache: OfflineCache): DictionarySource {
  return {
    async loadIndexMeta() {
      const doc = await cache.loadMeta();
      if (!doc) throw new Error('离线副本还没有建立，请先连上电脑同步一次');
      return doc;
    },

    async loadShard(key) {
      const doc = await cache.loadShard(key);
      if (!doc) throw new Error(`离线副本缺少分片 ${key}，请先连上电脑同步一次`);
      return doc;
    },

    getEntry(id) {
      return cache.loadEntry(id);
    },
  };
}
