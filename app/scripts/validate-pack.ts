import fs from 'node:fs';
import path from 'node:path';
import { computePackHash, loadPack } from '../server/lib/packIo';
import { validatePack } from '../src/lib/packSchema';

function main() {
  const dir = process.argv[2];
  if (!dir) {
    console.error('用法：tsx scripts/validate-pack.ts <词库目录>');
    process.exit(1);
  }
  const abs = path.resolve(dir);
  if (!fs.existsSync(path.join(abs, 'manifest.json'))) {
    console.error(`缺少 manifest.json：${abs}`);
    process.exit(1);
  }

  const pack = loadPack(abs);
  const result = validatePack(pack.manifest, pack.entries);
  const hash = computePackHash(pack.entries);
  const hashOk = hash === pack.manifest.sha256;

  if (result.ok && hashOk) {
    console.log(`[validate] ${pack.manifest.id} 通过：${pack.entries.length} 条，sha256 ${hash}`);
    return;
  }

  console.error(`[validate] ${pack.manifest.id} 未通过`);
  for (const err of result.errors.slice(0, 30)) console.error(`  - ${err}`);
  if (!hashOk) {
    console.error(`  - 指纹不一致：manifest ${pack.manifest.sha256}，实际 ${hash}`);
  }
  process.exit(1);
}

main();
