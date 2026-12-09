import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import {
  buildExport,
  mergePayload,
  parseExport,
  parseSnapshot,
  payloadOf,
  verifyExport,
} from '../../src/modules/userdata/transfer';
import type { ExportResult, WordSort } from '../../src/types';
import { PACKS_DIR, USERDATA_DIR } from '../config';
import { TAG_NAME_MAX, normalizeTagName, type UserDb } from '../db/userDb';
import { readIndexMeta } from './packs';

const ENTRY_ID_RE = /^[A-Za-z0-9._-]+:.+$/;

function fail(res: import('express').Response, status: number, error: string, message: string): void {
  res.status(status).json({ error, message });
}

function knownPackIds(packsDir: string): Set<string> {
  const meta = readIndexMeta(packsDir);
  return new Set((meta?.packs ?? []).map((pack) => pack.id));
}

function parseId(raw: string): number | null {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function createUserdataRouter(db: UserDb, userdataDir = USERDATA_DIR, packsDir = PACKS_DIR): Router {
  const router = Router();

  router.get('/userdata/words', (req, res) => {
    const tagIds = String(req.query.tags ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== '')
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item));
    const sort: WordSort = req.query.sort === 'alpha' ? 'alpha' : 'added';
    res.json(db.listWords({ tagIds, sort }, knownPackIds(packsDir)));
  });

  router.post('/userdata/words', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const entryId = typeof body.entryId === 'string' ? body.entryId : '';
    if (!ENTRY_ID_RE.test(entryId)) {
      fail(res, 400, 'bad_entry_id', '词条 id 格式不对');
      return;
    }
    const snapshot = parseSnapshot(body.snapshot);
    if (!snapshot) {
      fail(res, 400, 'bad_snapshot', '词条快照不完整');
      return;
    }
    const addedAt =
      typeof body.addedAt === 'string' && body.addedAt !== '' ? body.addedAt : new Date().toISOString();
    res.status(201).json(db.addWord(entryId, addedAt, snapshot));
  });

  router.delete('/userdata/words/:entryId', (req, res) => {
    const entryId = String(req.params.entryId);
    if (!db.removeWord(entryId)) {
      fail(res, 404, 'not_found', '生词本里没有这个词');
      return;
    }
    res.json({ ok: true });
  });

  router.get('/userdata/tags', (_req, res) => {
    res.json(db.listTags());
  });

  router.post('/userdata/tags', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? normalizeTagName(body.name) : '';
    if (!name) {
      fail(res, 400, 'bad_tag_name', 'tag 名不能为空');
      return;
    }
    if (name.length > TAG_NAME_MAX) {
      fail(res, 400, 'bad_tag_name', `tag 名最多 ${TAG_NAME_MAX} 个字符`);
      return;
    }
    const color = typeof body.color === 'string' && body.color !== '' ? body.color : undefined;
    const tag = db.createTag(name, color);
    if (!tag) {
      fail(res, 409, 'tag_exists', '已有同名 tag');
      return;
    }
    res.status(201).json(tag);
  });

  router.patch('/userdata/tags/:id', (req, res) => {
    const id = parseId(String(req.params.id));
    if (id === null) {
      fail(res, 400, 'bad_tag_id', 'tag id 不对');
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name : undefined;
    const color = typeof body.color === 'string' ? body.color : undefined;
    if (name !== undefined && !normalizeTagName(name)) {
      fail(res, 400, 'bad_tag_name', 'tag 名不能为空');
      return;
    }
    const tag = db.renameTag(id, name, color);
    if (!tag) {
      fail(res, 404, 'tag_not_found', 'tag 不存在或重名');
      return;
    }
    res.json(tag);
  });

  router.delete('/userdata/tags/:id', (req, res) => {
    const id = parseId(String(req.params.id));
    if (id === null || !db.deleteTag(id)) {
      fail(res, 404, 'tag_not_found', 'tag 不存在');
      return;
    }
    res.json({ ok: true });
  });

  router.post('/userdata/words/:entryId/tags', (req, res) => {
    const entryId = String(req.params.entryId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tagId = parseId(String(body.tagId ?? ''));
    if (tagId === null) {
      fail(res, 400, 'bad_tag_id', 'tag id 不对');
      return;
    }
    if (!db.tagEntry(entryId, tagId)) {
      fail(res, 404, 'not_found', '生词或 tag 不存在');
      return;
    }
    res.json(db.getWord(entryId, knownPackIds(packsDir)));
  });

  router.delete('/userdata/words/:entryId/tags/:tagId', (req, res) => {
    const entryId = String(req.params.entryId);
    const tagId = parseId(String(req.params.tagId));
    if (tagId === null || !db.untagEntry(entryId, tagId)) {
      fail(res, 404, 'not_found', '这条关联不存在');
      return;
    }
    res.json(db.getWord(entryId, knownPackIds(packsDir)));
  });

  router.get('/userdata/settings', (_req, res) => {
    res.json(db.listSettings());
  });

  router.put('/userdata/settings/:key', (req, res) => {
    const key = String(req.params.key);
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.value !== 'string') {
      fail(res, 400, 'bad_value', '设置值必须是字符串');
      return;
    }
    db.setSetting(key, body.value);
    res.json({ ok: true });
  });

  router.get('/userdata/recent', (_req, res) => {
    res.json(db.listRecent());
  });

  router.post('/userdata/recent', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query) {
      fail(res, 400, 'bad_query', '查询不能为空');
      return;
    }
    db.pushRecent(query, new Date().toISOString());
    res.json(db.listRecent());
  });

  router.delete('/userdata/recent', (_req, res) => {
    db.clearRecent();
    res.json({ ok: true });
  });

  router.get('/userdata/export', async (_req, res) => {
    res.json(await buildExport(db.exportPayload()));
  });

  /** 导出并落盘到 userdata/export-YYYYMMDD.json（PRD 5.4） */
  router.post('/userdata/export', async (_req, res) => {
    const data = await buildExport(db.exportPayload());
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate(),
    ).padStart(2, '0')}`;
    const name = `export-${stamp}.json`;
    fs.mkdirSync(userdataDir, { recursive: true });
    fs.writeFileSync(path.join(userdataDir, name), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    res.json({ data, file: `userdata/${name}` } satisfies ExportResult);
  });

  router.post('/userdata/import', async (req, res) => {
    const parsed = parseExport(req.body);
    if (!parsed.ok) {
      fail(res, 400, 'bad_export', parsed.error);
      return;
    }
    if (!(await verifyExport(parsed.data))) {
      fail(res, 400, 'payload_hash_mismatch', '载荷校验值不一致，文件可能被改动');
      return;
    }
    const merged = mergePayload(db.exportPayload(), payloadOf(parsed.data));
    db.importPayload(merged.payload);
    res.json(merged.summary);
  });

  return router;
}
