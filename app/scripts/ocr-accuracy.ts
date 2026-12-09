import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '../server/config';
import { runOcrOnFixtures } from './lib/ocrRunner';

const FIXTURE_DIR = path.join(APP_ROOT, 'tests', 'fixtures', 'ocr');
const LANG_PATH = path.join(APP_ROOT, 'public', 'ocr');
const REPORT_JSON = path.join(FIXTURE_DIR, 'last-run.json');

async function main() {
  const summary = await runOcrOnFixtures(FIXTURE_DIR, {
    langPath: LANG_PATH,
    langs: ['eng'],
    cachePath: path.join(APP_ROOT, '.cache', 'tess'),
  });

  fs.writeFileSync(REPORT_JSON, JSON.stringify(summary, null, 2));

  console.log(`[ocr] 样本 ${summary.total}，命中 ${summary.hits}`);
  console.log(`[ocr] 耗时中位数 ${summary.median_ms.toFixed(0)} ms，最大 ${summary.max_ms.toFixed(0)} ms`);
  for (const r of summary.results) {
    console.log(`  ${r.matched ? '✔' : '✘'} ${r.file} (${r.ms.toFixed(0)} ms)`);
    if (!r.matched) console.log(`      识别结果：${r.recognized.join(' ')}`);
  }

  const pass = summary.hits >= 17 && summary.median_ms <= 2000;
  console.log(pass ? '[ocr] G1 通过' : '[ocr] G1 未通过');
  process.exit(pass ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
