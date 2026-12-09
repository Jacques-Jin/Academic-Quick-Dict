import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { APP_ROOT } from '../server/config';

const OCR_DIR = path.join(APP_ROOT, 'public', 'ocr');
const CORE_SRC = path.join(APP_ROOT, 'node_modules', 'tesseract.js-core');
const WORKER_SRC = path.join(APP_ROOT, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');

const CORE_FILES = [
  'tesseract-core-lstm.js',
  'tesseract-core-lstm.wasm',
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.js',
  'tesseract-core-simd-lstm.wasm',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.js',
  'tesseract-core-relaxedsimd-lstm.wasm',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
];

const MODELS = [
  { lang: 'eng', url: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz' },
  {
    lang: 'chi_sim',
    url: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz',
  },
];

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`下载失败 ${url}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  fs.mkdirSync(path.join(OCR_DIR, 'core'), { recursive: true });

  fs.copyFileSync(WORKER_SRC, path.join(OCR_DIR, 'worker.min.js'));
  console.log('[ocr] 复制 worker.min.js');

  for (const file of CORE_FILES) {
    const src = path.join(CORE_SRC, file);
    if (!fs.existsSync(src)) {
      console.warn(`[ocr] 缺少 ${file}，跳过`);
      continue;
    }
    fs.copyFileSync(src, path.join(OCR_DIR, 'core', file));
  }
  console.log(`[ocr] 复制核心 wasm ${CORE_FILES.length} 个文件`);

  // 模型落盘时不压缩：浏览器里的下载工具（如 IDM）会劫走 .gz 请求并给页面一个 204 空响应，
  // tesseract 拿到空数据后初始化失败
  for (const model of MODELS) {
    const dest = path.join(OCR_DIR, `${model.lang}.traineddata`);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 100_000) {
      console.log(`[ocr] ${model.lang} 模型已存在`);
      continue;
    }
    const raw = zlib.gunzipSync(await download(model.url));
    fs.writeFileSync(dest, raw);
    console.log(`[ocr] 写入 ${path.basename(dest)}（${(raw.length / 1024 / 1024).toFixed(2)} MB）`);
  }

  console.log(`[ocr] 资产目录 ${OCR_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
