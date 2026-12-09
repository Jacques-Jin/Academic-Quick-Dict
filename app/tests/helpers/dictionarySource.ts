import path from 'node:path';
import { PACKS_DIR } from '../../server/config';
import { readEntry } from '../../server/lib/packIo';
import { readIndexMeta, readShard } from '../../server/routes/packs';
import type { DictionarySource } from '../../src/modules/packs/source';

export interface TestSource extends DictionarySource {
  shardCalls: string[];
}

/** 用真实词库与真实索引分片做数据源，组件测试不打桩 */
export function createTestSource(): TestSource {
  return {
    shardCalls: [],
    async loadIndexMeta() {
      const meta = readIndexMeta();
      if (!meta) throw new Error('缺少 packs/index.json');
      return meta;
    },
    async loadShard(key) {
      this.shardCalls.push(key);
      const doc = readShard(key);
      if (!doc) throw new Error(`缺少分片 ${key}`);
      return doc;
    },
    async getEntry(id) {
      const sep = id.indexOf(':');
      return readEntry(path.join(PACKS_DIR, id.slice(0, sep)), id);
    },
  };
}
