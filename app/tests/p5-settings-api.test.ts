import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScanDb, type ScanDb } from '../server/db/scanDb';
import { createUserDb, type UserDb } from '../server/db/userDb';
import { startServer } from '../server/index';
import type { CacheInfo, OcrAssets } from '../server/routes/settings';
import { makeTempDir, removeDir } from './helpers/temp';

interface Reply<T> {
  status: number;
  body: T;
}

function makeClient(base: string) {
  return async function call<T>(url: string, init: RequestInit = {}): Promise<Reply<T>> {
    const res = await fetch(`${base}${url}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  };
}

describe('设置接口：扫描缓存与 OCR 资产', () => {
  let cacheDir: string;
  let userDir: string;
  let ocrDir: string;
  let db: UserDb;
  let scanDb: ScanDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof makeClient>;

  beforeAll(async () => {
    cacheDir = makeTempDir('settings-cache');
    userDir = makeTempDir('settings-user');
    ocrDir = makeTempDir('settings-ocr');
    db = createUserDb(userDir);
    scanDb = createScanDb(cacheDir);
    server = await startServer(0, { userDb: db, userdataDir: userDir, scanDb, cacheDir, ocrDir });
    call = makeClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    scanDb.close();
    removeDir(cacheDir);
    removeDir(userDir);
    removeDir(ocrDir);
  });

  it('缓存占用按 scan.db 及其 WAL 文件字节数统计', async () => {
    scanDb.writeDoc({
      path: 'a.pdf',
      mtime: 1,
      size: 10,
      pages: 1,
      chars: 20,
      status: 'ok',
      error: null,
      scannedAt: '2026-12-08T00:00:00.000Z',
      sentences: [{ page: 1, offset: 0, text: 'The electrode is dry.', norm: 'the electrode is dry' }],
    });

    const info = await call<CacheInfo>('/api/settings/cache');
    expect(info.status).toBe(200);
    expect(info.body.files).toContain('scan.db');
    expect(info.body.bytes).toBeGreaterThan(0);
    const onDisk = fs
      .readdirSync(cacheDir)
      .filter((name) => name.startsWith('scan.db'))
      .reduce((sum, name) => sum + fs.statSync(path.join(cacheDir, name)).size, 0);
    expect(info.body.bytes).toBe(onDisk);
  });

  it('清除缓存后文档、句子与统计都清空，库文件保留', async () => {
    const cleared = await call<CacheInfo & { ok: boolean }>('/api/settings/cache', { method: 'DELETE' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.ok).toBe(true);

    expect(scanDb.listDocs()).toEqual([]);
    expect(scanDb.countByStatus()).toEqual({ ok: 0, skipped: 0, failed: 0 });
    expect(scanDb.getMeta('last_stats')).toBeNull();
    expect(fs.existsSync(path.join(cacheDir, 'scan.db'))).toBe(true);

    const meta = await call<{ cachedAt: string | null; stats: unknown }>('/api/scan/meta');
    expect(meta.body.cachedAt).toBeNull();
    expect(meta.body.stats).toBeNull();
  });

  it('OCR 资产：量化档在时算存在，标准档缺模型时标记为不存在', async () => {
    fs.writeFileSync(path.join(ocrDir, 'eng.traineddata.gz'), Buffer.alloc(2048));
    fs.writeFileSync(path.join(ocrDir, 'worker.min.js'), 'worker');

    const missing = await call<OcrAssets>('/api/settings/ocr-assets');
    expect(missing.status).toBe(200);
    expect(missing.body.quantized).toEqual({ present: true, bytes: 2048 });
    expect(missing.body.standard.present).toBe(false);

    fs.mkdirSync(path.join(ocrDir, 'standard'), { recursive: true });
    fs.writeFileSync(path.join(ocrDir, 'standard', 'eng.traineddata.gz'), Buffer.alloc(4096));

    const ready = await call<OcrAssets>('/api/settings/ocr-assets');
    expect(ready.body.standard).toEqual({ present: true, bytes: 4096 });
  });
});
