import { PACKS_DIR } from '../server/config';
import { rebuildIndex } from '../server/services/packs/install';

function main() {
  let summary;
  try {
    summary = rebuildIndex(PACKS_DIR);
  } catch (error) {
    console.error(`[index] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }

  const mb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(2);
  console.log(`[index] 词库 ${summary.packs} 个，索引行 ${summary.entryCount} 条`);
  console.log(
    `[index] 分片 ${summary.shards} 个，合计 ${mb(summary.shardBytes)} MB，最大单片 ${mb(summary.maxShardBytes)} MB`,
  );
  console.log(`[index] 写入 ${PACKS_DIR}/index.json（${(summary.metaBytes / 1024).toFixed(1)} KB）`);
}

main();
