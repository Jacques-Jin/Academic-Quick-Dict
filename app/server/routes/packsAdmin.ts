import path from 'node:path';
import { Router } from 'express';
import { PACKS_DIR } from '../config';
import { loadPack } from '../lib/packIo';
import { diffPacks } from '../services/packs/diff';
import { installPack, listInstalledPacks, removePack, setPackState } from '../services/packs/install';
import { MAX_LISTED_ERRORS, PACK_ID_RE, validatePackInput } from '../services/packs/validate';
import type { Entry, ImportApplied, ImportPreview, PackManifest } from '../../src/types';

export type { ImportApplied, ImportPreview };

function fail(res: import('express').Response, status: number, error: string, message: string): void {
  res.status(status).json({ error, message });
}

function readInput(body: unknown): { manifest: unknown; entries: unknown } | null {
  if (!body || typeof body !== 'object') return null;
  const raw = body as Record<string, unknown>;
  if (!('manifest' in raw) || !('entries' in raw)) return null;
  return { manifest: raw.manifest, entries: raw.entries };
}

export function createPacksAdminRouter(packsDir = PACKS_DIR): Router {
  const router = Router();

  router.get('/packs/installed', (_req, res) => {
    res.json({ packs: listInstalledPacks(packsDir) });
  });

  router.post('/packs/import/preview', (req, res) => {
    const input = readInput(req.body);
    if (!input) {
      fail(res, 400, 'bad_request', '需要同时提供 manifest 与 entries');
      return;
    }

    const check = validatePackInput(input);
    const manifest = check.manifest;
    if (!manifest || typeof manifest.id !== 'string') {
      res.json({
        ok: false,
        errors: check.errors.slice(0, MAX_LISTED_ERRORS),
        hashOk: false,
        computedHash: check.computedHash,
        manifest: null,
        installed: null,
        diff: null,
        totals: { before: 0, after: 0 },
      } satisfies ImportPreview);
      return;
    }

    const dir = path.join(packsDir, manifest.id);
    let installed: PackManifest | null = null;
    let oldEntries: Entry[] = [];
    try {
      const current = loadPack(dir);
      installed = current.manifest;
      oldEntries = current.entries;
    } catch {
      // 目录不存在或读不出来：按新词库处理
    }

    const diff = diffPacks(oldEntries, check.entries);
    res.json({
      ok: check.ok,
      errors: check.errors.slice(0, MAX_LISTED_ERRORS),
      hashOk: check.hashOk,
      computedHash: check.computedHash,
      manifest,
      installed,
      diff,
      totals: { before: oldEntries.length, after: check.entries.length },
    } satisfies ImportPreview);
  });

  router.post('/packs/import/apply', (req, res) => {
    const input = readInput(req.body);
    if (!input) {
      fail(res, 400, 'bad_request', '需要同时提供 manifest 与 entries');
      return;
    }
    const acknowledgeRisk = (req.body as Record<string, unknown>).acknowledgeRisk === true;

    const check = validatePackInput(input);
    if (!check.ok || !check.manifest) {
      res.status(422).json({
        error: 'invalid_pack',
        message: `词库格式有误：${check.errors[0] ?? '未知错误'}`,
        errors: check.errors.slice(0, MAX_LISTED_ERRORS),
      });
      return;
    }
    if (!check.hashOk && !acknowledgeRisk) {
      fail(res, 409, 'hash_mismatch', '指纹与注释不匹配，勾选「知悉风险」后才能继续');
      return;
    }

    try {
      const result = installPack(packsDir, { manifest: check.manifest, entries: check.entries });
      res.json(result satisfies ImportApplied);
    } catch (error) {
      fail(res, 500, 'install_failed', error instanceof Error ? error.message : '安装失败');
    }
  });

  router.patch('/packs/:id/state', (req, res) => {
    const packId = String(req.params.id);
    if (!PACK_ID_RE.test(packId)) {
      fail(res, 400, 'bad_pack_id', '词库 id 不合法');
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: { enabled?: boolean; highlight?: boolean } = {};
    if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
    if (typeof body.highlight === 'boolean') patch.highlight = body.highlight;
    if (patch.enabled === undefined && patch.highlight === undefined) {
      fail(res, 400, 'bad_request', '需要 enabled 或 highlight');
      return;
    }

    let pack;
    try {
      pack = setPackState(packsDir, packId, patch);
    } catch (error) {
      fail(res, 500, 'state_failed', error instanceof Error ? error.message : '写状态失败');
      return;
    }
    if (!pack) {
      fail(res, 404, 'pack_not_found', '词库不存在');
      return;
    }
    res.json({ pack });
  });

  router.delete('/packs/:id', (req, res) => {
    const packId = String(req.params.id);
    if (!PACK_ID_RE.test(packId)) {
      fail(res, 400, 'bad_pack_id', '词库 id 不合法');
      return;
    }
    let result;
    try {
      result = removePack(packsDir, packId);
    } catch (error) {
      fail(res, 500, 'remove_failed', error instanceof Error ? error.message : '移除失败');
      return;
    }
    if (!result) {
      fail(res, 404, 'pack_not_found', '词库不存在');
      return;
    }
    res.json({ ok: true, ...result });
  });

  return router;
}
