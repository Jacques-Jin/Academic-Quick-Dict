import type { Entry, IndexShardDoc, SearchIndexMeta } from '../../types';

export interface DictionarySource {
  /** 索引清单：词库信息与分片清单 */
  loadIndexMeta(): Promise<SearchIndexMeta>;
  /** 按首字符加载单个索引分片 */
  loadShard(key: string): Promise<IndexShardDoc>;
  /** 按 id 取完整词条 */
  getEntry(id: string): Promise<Entry | null>;
}
