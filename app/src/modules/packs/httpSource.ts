import type { Entry, IndexShardDoc, SearchIndexMeta } from '../../types';
import { api } from '../../lib/api';
import type { DictionarySource } from './source';

export class HttpDictionarySource implements DictionarySource {
  async loadIndexMeta(): Promise<SearchIndexMeta> {
    return api.searchIndex();
  }

  async loadShard(key: string): Promise<IndexShardDoc> {
    return api.searchShard(key);
  }

  async getEntry(id: string): Promise<Entry | null> {
    return api.getEntry(id);
  }
}

export function createDictionarySource(): DictionarySource {
  return new HttpDictionarySource();
}
