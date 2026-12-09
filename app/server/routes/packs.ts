import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { PACKS_DIR } from '../config';
import { listPackDirs, loadPack, readEntry, readState } from '../lib/packIo';
import type { Entry, IndexShardDoc, SearchIndexMeta } from '../../src/types';

const SHARD_KEY_RE = /^[a-z0-9]+$/;
const PACK_ID_RE = /^[A-Za-z0-9._-]+$/;

function sendJsonFile(res: import('express').Response, file: string): void {
  if (!fs.existsSync(file)) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  res.type('application/json').send(fs.readFileSync(file, 'utf8'));
}

export function createPacksRouter(packsDir = PACKS_DIR): Router {
  const router = Router();

  router.get('/index', (_req, res) => {
    sendJsonFile(res, path.join(packsDir, 'index.json'));
  });

  router.get('/index/:key', (req, res) => {
    const key = String(req.params.key);
    if (!SHARD_KEY_RE.test(key)) {
      res.status(400).json({ error: 'bad_shard_key' });
      return;
    }
    sendJsonFile(res, path.join(packsDir, 'index', `${key}.json`));
  });

  router.get('/entries', (req, res) => {
    const wanted = req.query.pack === undefined ? null : String(req.query.pack);
    if (wanted !== null && !PACK_ID_RE.test(wanted)) {
      res.status(400).json({ error: 'bad_pack_id' });
      return;
    }

    const state = readState(packsDir);
    const dirs = listPackDirs(packsDir).filter((dir) => {
      const id = path.basename(dir);
      if (wanted !== null) return id === wanted;
      // 不指定词库时只给启用中的，和索引口径一致
      return state[id]?.enabled !== false;
    });
    if (wanted !== null && dirs.length === 0) {
      res.status(404).json({ error: 'pack_not_found' });
      return;
    }

    const entries: Entry[] = [];
    for (const dir of dirs) entries.push(...loadPack(dir).entries);
    res.json({ entries });
  });

  router.get('/entries/:id', (req, res) => {
    const id = String(req.params.id);
    const sep = id.indexOf(':');
    if (sep <= 0) {
      res.status(400).json({ error: 'bad_entry_id' });
      return;
    }
    const packId = id.slice(0, sep);
    if (!PACK_ID_RE.test(packId)) {
      res.status(400).json({ error: 'bad_pack_id' });
      return;
    }
    const dir = path.join(packsDir, packId);
    if (!fs.existsSync(path.join(dir, 'manifest.json'))) {
      res.status(404).json({ error: 'pack_not_found' });
      return;
    }
    const entry = readEntry(dir, id);
    if (!entry) {
      res.status(404).json({ error: 'entry_not_found' });
      return;
    }
    res.json(entry);
  });

  return router;
}

export function readIndexMeta(packsDir = PACKS_DIR): SearchIndexMeta | null {
  const file = path.join(packsDir, 'index.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as SearchIndexMeta;
}

export function readShard(key: string, packsDir = PACKS_DIR): IndexShardDoc | null {
  const file = path.join(packsDir, 'index', `${key}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as IndexShardDoc;
}
