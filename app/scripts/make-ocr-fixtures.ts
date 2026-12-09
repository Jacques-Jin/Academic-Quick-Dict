import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createCanvas } from '@napi-rs/canvas';
import { APP_ROOT, DEFAULT_CORPUS_ROOT } from '../server/config';

const require = createRequire(import.meta.url);
const pdfjsRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
// Node 端 pdfjs 用 fs.readFile 读取这些目录，必须是普通路径且以 / 结尾
const CMAP_URL = path.join(pdfjsRoot, 'cmaps') + '/';
const STANDARD_FONT_URL = path.join(pdfjsRoot, 'standard_fonts') + '/';

const OUT_DIR = path.join(APP_ROOT, 'tests', 'fixtures', 'ocr');
const SCALE = 2.0;
const PER_PDF = 2;
const PDF_COUNT = 10;

const TERMS = [
  'electroencephalography', 'electrode', 'impedance', 'amplifier', 'frequency',
  'sampling', 'artifact', 'reference', 'amplitude', 'latency',
  'classification', 'accuracy', 'wireless', 'channel', 'digital',
  'filter', 'signal', 'noise', 'battery', 'ground',
];

interface Fixture {
  file: string;
  expected: string;
  pdf: string;
  page: number;
}

interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
}

class NodeCanvasFactory {
  create(width: number, height: number) {
    const canvas = createCanvas(Math.ceil(width), Math.ceil(height));
    return { canvas, context: canvas.getContext('2d') };
  }
  reset(cc: { canvas: ReturnType<typeof createCanvas> }, width: number, height: number) {
    cc.canvas.width = Math.ceil(width);
    cc.canvas.height = Math.ceil(height);
  }
  destroy(cc: { canvas: ReturnType<typeof createCanvas> | null; context: unknown }) {
    if (cc.canvas) {
      cc.canvas.width = 0;
      cc.canvas.height = 0;
    }
    cc.canvas = null;
    cc.context = null;
  }
  getNoAlphaContext(canvas: unknown) {
    return (canvas as ReturnType<typeof createCanvas>).getContext('2d');
  }
}

function listPdfs(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('_')) continue;
        walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) {
        out.push(full);
      }
    }
  };
  walk(root);
  return out.sort();
}

function pickPdfs(all: string[], count: number): string[] {
  const step = Math.max(1, Math.floor(all.length / count));
  const picked: string[] = [];
  for (let i = 0; i < all.length && picked.length < count; i += step) picked.push(all[i]);
  return picked;
}

async function main() {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const all = listPdfs(DEFAULT_CORPUS_ROOT);
  if (all.length === 0) throw new Error(`语料目录为空：${DEFAULT_CORPUS_ROOT}`);
  const pdfs = pickPdfs(all, PDF_COUNT);
  console.log(`[fixtures] 语料 ${all.length} 篇，选取 ${pdfs.length} 篇`);

  const fixtures: Fixture[] = [];
  let termCursor = 0;

  for (const pdfPath of pdfs) {
    const data = new Uint8Array(fs.readFileSync(pdfPath));
    const loadingTask = getDocument({
      data,
      CanvasFactory: NodeCanvasFactory,
      cMapUrl: CMAP_URL,
      cMapPacked: true,
      standardFontDataUrl: STANDARD_FONT_URL,
    });
    const doc = await loadingTask.promise;

    let found = 0;
    const maxPage = Math.min(doc.numPages, 6);

    for (let pageNo = 1; pageNo <= maxPage && found < PER_PDF; pageNo += 1) {
      const page = await doc.getPage(pageNo);
      const viewport = page.getViewport({ scale: SCALE });
      const content = await page.getTextContent();
      const items = content.items as unknown as TextItemLike[];

      for (let t = 0; t < TERMS.length && found < PER_PDF; t += 1) {
        const term = TERMS[(termCursor + t) % TERMS.length];
        const re = new RegExp(`\\b${term}\\b`, 'i');
        const item = items.find((it) => typeof it.str === 'string' && re.test(it.str));
        if (!item) continue;

        const match = re.exec(item.str)!;
        const idx = match.index;
        const [, , c, d, e, f] = item.transform;
        const fontSize = Math.hypot(c, d) || 10;
        const x0 = e + (idx / item.str.length) * item.width;
        const x1 = e + ((idx + term.length) / item.str.length) * item.width;
        const p0 = viewport.convertToViewportPoint(x0, f - fontSize * 0.25);
        const p1 = viewport.convertToViewportPoint(x1, f + fontSize * 0.8);
        const left = Math.min(p0[0], p1[0]);
        const right = Math.max(p0[0], p1[0]);
        const top = Math.min(p0[1], p1[1]);
        const bottom = Math.max(p0[1], p1[1]);

        const padX = fontSize * SCALE * 1.0;
        const padY = fontSize * SCALE * 0.35;
        const sx = Math.max(0, Math.floor(left - padX));
        const sy = Math.max(0, Math.floor(top - padY));
        const sw = Math.min(Math.ceil(viewport.width) - sx, Math.ceil(right - left + padX * 2));
        const sh = Math.min(Math.ceil(viewport.height) - sy, Math.ceil(bottom - top + padY * 2));
        if (sw <= 4 || sh <= 4) continue;

        const pageCanvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const pageCtx = pageCanvas.getContext('2d');
        await page.render({
          canvas: pageCanvas as unknown as HTMLCanvasElement,
          canvasContext: pageCtx as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;

        const crop = createCanvas(sw, sh);
        const cropCtx = crop.getContext('2d');
        cropCtx.drawImage(pageCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

        const index = fixtures.length + 1;
        const file = `${String(index).padStart(2, '0')}-${term}.png`;
        fs.writeFileSync(path.join(OUT_DIR, file), crop.toBuffer('image/png'));

        fixtures.push({
          file,
          expected: term,
          pdf: path.relative(DEFAULT_CORPUS_ROOT, pdfPath).replace(/\\/g, '/'),
          page: pageNo,
        });
        found += 1;
        termCursor = (termCursor + t + 1) % TERMS.length;
        console.log(`[fixtures] ${file} ← ${path.basename(pdfPath)} 第 ${pageNo} 页`);
        break;
      }
    }

    await doc.cleanup();
    await loadingTask.destroy();
  }

  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(fixtures, null, 2));
  console.log(`[fixtures] 共 ${fixtures.length} 张，输出 ${OUT_DIR}`);
  if (fixtures.length < 20) {
    console.error(`[fixtures] 不足 20 张（实际 ${fixtures.length}）`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
