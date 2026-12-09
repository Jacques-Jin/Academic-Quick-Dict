import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { APP_ROOT, CACHE_DIR } from '../config';
import type { CacheInfo, OcrAssets } from '../../src/types';

export type { CacheInfo, OcrAssets };

export interface SettingsRouterOptions {
  cacheDir?: string;
  /** 清空扫描缓存内容（保留库文件） */
  clearScanCache?: () => void;
  /** 扫描进行中时不允许清缓存 */
  isScanRunning?: () => boolean;
  /** OCR 资产目录，默认 app/public/ocr */
  ocrDir?: string;
}

const CACHE_PREFIX = 'scan.db';
const MODEL_RE = /\.traineddata(\.gz)?$/;

function cacheInfo(cacheDir: string): CacheInfo {
  if (!fs.existsSync(cacheDir)) return { bytes: 0, files: [] };
  const files = fs.readdirSync(cacheDir).filter((name) => name.startsWith(CACHE_PREFIX));
  const bytes = files.reduce((sum, name) => sum + fs.statSync(path.join(cacheDir, name)).size, 0);
  return { bytes, files: files.sort() };
}

function modelBytes(dir: string): { present: boolean; bytes: number } {
  if (!fs.existsSync(dir)) return { present: false, bytes: 0 };
  const models = fs.readdirSync(dir).filter((name) => MODEL_RE.test(name));
  if (models.length === 0) return { present: false, bytes: 0 };
  const bytes = models.reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
  return { present: true, bytes };
}

export function readOcrAssets(ocrDir = path.join(APP_ROOT, 'public', 'ocr')): OcrAssets {
  return { quantized: modelBytes(ocrDir), standard: modelBytes(path.join(ocrDir, 'standard')) };
}

export function createSettingsRouter(options: SettingsRouterOptions = {}): Router {
  const router = Router();
  const cacheDir = options.cacheDir ?? CACHE_DIR;
  const ocrDir = options.ocrDir ?? path.join(APP_ROOT, 'public', 'ocr');
  router.get('/settings/cache', (_req, res) => {
    res.json(cacheInfo(cacheDir));
  });

  router.delete('/settings/cache', (_req, res) => {
    if (options.isScanRunning?.()) {
      res.status(409).json({ error: 'scan_running', message: '扫描进行中，先取消再清缓存' });
      return;
    }
    options.clearScanCache?.();
    res.json({ ok: true, ...cacheInfo(cacheDir) });
  });

  router.get('/settings/ocr-assets', (_req, res) => {
    res.json(readOcrAssets(ocrDir));
  });

  return router;
}
