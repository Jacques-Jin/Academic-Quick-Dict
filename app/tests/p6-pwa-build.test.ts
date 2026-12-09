import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(APP_ROOT, 'dist');

function read(file: string): string {
  return readFileSync(path.join(DIST, file), 'utf8');
}

beforeAll(() => {
  // 构建产物就是 PWA 的交付物：每次都重新构建，不吃上一次留下的 dist
  execFileSync(process.execPath, [path.join(APP_ROOT, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: APP_ROOT,
    stdio: 'pipe',
  });
}, 180_000);

describe('PWA 构建产物', () => {
  it('清单可安装：名称、显示方式、起始地址与图标齐全', () => {
    const manifest = JSON.parse(read('manifest.webmanifest')) as {
      name: string;
      short_name: string;
      display: string;
      start_url: string;
      icons: { src: string; sizes: string; purpose?: string }[];
    };

    expect(manifest.name).toBe('快速词典');
    expect(manifest.short_name).toBe('词典');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(['192x192', '512x512', '512x512']);
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
    for (const icon of manifest.icons) {
      expect(existsSync(path.join(DIST, icon.src.replace(/^\//, '')))).toBe(true);
    }
  });

  it('页面挂上清单与主屏图标', () => {
    const html = read('index.html');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');
  });

  it('预缓存覆盖应用壳、图标与 OCR 的 worker、wasm、模型', () => {
    const sw = read('sw.js');
    expect(sw).toContain('"index.html"');
    expect(sw).toContain('"manifest.webmanifest"');
    expect(sw).toContain('icons/icon-192.png');
    expect(sw).toContain('icons/icon-512.png');
    expect(sw).toContain('icons/maskable-512.png');
    expect(sw).toContain('ocr/worker.min.js');
    expect(sw).toMatch(/ocr\/core\/tesseract-core-[a-z-]*\.wasm"/);
    expect(sw).toContain('ocr/eng.traineddata');
    expect(sw).toContain('ocr/chi_sim.traineddata');
  });

  it('packs/index.json 不在构建产物里，索引与词条走接口的运行时缓存', () => {
    const sw = read('sw.js');
    expect(sw).not.toContain('packs/index.json');
    expect(existsSync(path.join(DIST, 'packs'))).toBe(false);

    // 压缩与否只影响排版，去掉转义、引号与空白后再比对
    const flat = sw.replace(/\\/g, '').replace(/"/g, '').replace(/\s+/g, ' ');
    expect(flat).toContain('/api/index(?|$)');
    expect(flat).toContain('/api/index/[^?]+');
    expect(flat).toContain('/api/entries/[^?]+');
    for (const cacheName of ['quickdict-index', 'quickdict-index-shard', 'quickdict-entries']) {
      expect(flat).toContain(`cacheName: ${cacheName},`);
    }
    // 三条运行时路由都是联网优先、离线回退
    expect(flat.match(/NetworkFirst/g)?.length).toBe(3);
  });
});
