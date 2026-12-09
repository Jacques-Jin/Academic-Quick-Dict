import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { listPackDirs, loadPack, readState, writePack, writeState } from '../../lib/packIo';
import { buildIndexDoc, buildIndexShards, type BuildPackInput } from '../../../src/lib/indexBuilder';
import { validatePack } from '../../../src/lib/packSchema';
import type {
  Entry,
  IndexShardDoc,
  IndexShardInfo,
  IndexSummary,
  InstalledPack,
  PackManifest,
  PackState,
  SearchIndexMeta,
} from '../../../src/types';

export type { IndexSummary, InstalledPack };

const SHARD_DIR = 'index';
const BACKUP_DIR = '.backup';

export interface InstallResult {
  pack: InstalledPack;
  /** 旧版本备份目录（相对 packs/），首次安装为 null */
  backup: string | null;
  index: IndexSummary;
}

function packDir(packsRoot: string, packId: string): string {
  return path.join(packsRoot, packId);
}
function readManifest(packsRoot: string, packId: string): PackManifest | null {
  const file = path.join(packDir(packsRoot, packId), 'manifest.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as PackManifest;
}

export function listInstalledPacks(packsRoot: string): InstalledPack[] {
  const state = readState(packsRoot);
  const packs: InstalledPack[] = [];
  for (const dir of listPackDirs(packsRoot)) {
    const manifest = readManifest(packsRoot, path.basename(dir));
    if (!manifest) continue;
    packs.push({
      manifest,
      state: state[manifest.id] ?? { enabled: true, highlight: manifest.highlight_default },
    });
  }
  return packs.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
}

/**
 * 按当前 packs/ 目录与 state.json 重建合并索引与分片。
 * 与 scripts/build-index.ts 同一套逻辑，脚本改为调用这里，避免两处漂移。
 */
export function rebuildIndex(packsRoot: string): IndexSummary {
  const dirs = listPackDirs(packsRoot);
  const state = readState(packsRoot);
  let stateChanged = false;
  const inputs: BuildPackInput[] = [];

  for (const dir of dirs) {
    const pack = loadPack(dir);
    const result = validatePack(pack.manifest, pack.entries);
    if (!result.ok) {
      throw new Error(`词库 ${pack.manifest.id} 校验失败：${result.errors.slice(0, 5).join('；')}`);
    }
    if (!state[pack.manifest.id]) {
      state[pack.manifest.id] = { enabled: true, highlight: pack.manifest.highlight_default };
      stateChanged = true;
    }
    inputs.push({ manifest: pack.manifest, entries: pack.entries, state: state[pack.manifest.id] });
  }

  if (stateChanged) writeState(packsRoot, state);

  const doc = buildIndexDoc(inputs);
  const shards = buildIndexShards(doc.entries);

  const shardDir = path.join(packsRoot, SHARD_DIR);
  fs.rmSync(shardDir, { recursive: true, force: true });
  fs.mkdirSync(shardDir, { recursive: true });

  const infos: IndexShardInfo[] = [];
  let shardBytes = 0;
  for (const key of [...shards.keys()].sort()) {
    const rows = shards.get(key)!;
    const payload: IndexShardDoc = { key, rows };
    const file = `${SHARD_DIR}/${key}.json`;
    const text = JSON.stringify(payload);
    fs.writeFileSync(path.join(packsRoot, file), text);
    const bytes = Buffer.byteLength(text);
    shardBytes += bytes;
    infos.push({ key, file, rows: rows.length, bytes });
  }

  const meta: SearchIndexMeta = {
    version: 1,
    built_at: doc.built_at,
    packs: doc.packs,
    entry_count: doc.entries.length,
    shards: infos,
  };
  const out = path.join(packsRoot, 'index.json');
  fs.writeFileSync(out, JSON.stringify(meta, null, 2));

  return {
    packs: doc.packs.length,
    entryCount: doc.entries.length,
    shards: infos.length,
    shardBytes,
    maxShardBytes: infos.reduce((max, shard) => Math.max(max, shard.bytes), 0),
    metaBytes: fs.statSync(out).size,
  };
}

function backupDir(packsRoot: string, packId: string, version: string): string {
  const root = path.join(packsRoot, BACKUP_DIR);
  fs.mkdirSync(root, { recursive: true });
  // 只取一个不存在的名字，不能先把目录建出来：Windows 上 rename 到已存在的目录会 EPERM
  return path.join(root, `${packId}-${version}-${randomUUID().slice(0, 8)}`);
}

function relativeDir(packsRoot: string, dir: string): string {
  return path.relative(packsRoot, dir).split(path.sep).join('/');
}

/**
 * 安装或升级一个词库包：先写临时目录，再把旧目录挪进 .backup，最后把新目录挪到位。
 * 任一步失败都不会留下半成品目录；启用与高亮状态沿用 state.json 里的现值。
 */
export function installPack(
  packsRoot: string,
  pack: { manifest: PackManifest; entries: Entry[] },
): InstallResult {
  const { manifest, entries } = pack;
  const target = packDir(packsRoot, manifest.id);

  fs.mkdirSync(packsRoot, { recursive: true });
  const temp = fs.mkdtempSync(path.join(packsRoot, `.tmp-${manifest.id}-`));
  let backup: string | null = null;

  try {
    const finalManifest = writePack(temp, manifest, entries);

    const previous = readManifest(packsRoot, manifest.id);
    if (previous) {
      const dir = backupDir(packsRoot, manifest.id, previous.version);
      fs.renameSync(target, dir);
      backup = relativeDir(packsRoot, dir);
    }

    fs.renameSync(temp, target);

    const state = readState(packsRoot);
    if (!state[manifest.id]) {
      state[manifest.id] = { enabled: true, highlight: finalManifest.highlight_default };
      writeState(packsRoot, state);
    }

    const index = rebuildIndex(packsRoot);
    return {
      pack: { manifest: finalManifest, state: state[manifest.id] },
      backup,
      index,
    };
  } catch (error) {
    // 新目录没到位就把旧版本放回去，避免出现「词库消失」
    if (backup && !fs.existsSync(target)) {
      fs.renameSync(path.join(packsRoot, backup), target);
    }
    fs.rmSync(temp, { recursive: true, force: true });
    throw error;
  }
}

/** 改启用或高亮状态并重建索引；词库不存在时返回 null */
export function setPackState(
  packsRoot: string,
  packId: string,
  patch: Partial<PackState>,
): InstalledPack | null {
  const manifest = readManifest(packsRoot, packId);
  if (!manifest) return null;

  const state = readState(packsRoot);
  const current = state[packId] ?? { enabled: true, highlight: manifest.highlight_default };
  const next: PackState = {
    enabled: patch.enabled ?? current.enabled,
    highlight: patch.highlight ?? current.highlight,
  };
  state[packId] = next;
  writeState(packsRoot, state);
  rebuildIndex(packsRoot);
  return { manifest, state: next };
}

/** 移除词库：备份后删目录、删 state、重建索引；生词本记录不动（PRD 5.6） */
export function removePack(packsRoot: string, packId: string): { backup: string | null; index: IndexSummary } | null {
  const manifest = readManifest(packsRoot, packId);
  if (!manifest) return null;

  const dir = backupDir(packsRoot, packId, manifest.version);
  fs.renameSync(packDir(packsRoot, packId), dir);
  const backup = relativeDir(packsRoot, dir);

  const state = readState(packsRoot);
  if (state[packId]) {
    delete state[packId];
    writeState(packsRoot, state);
  }

  return { backup, index: rebuildIndex(packsRoot) };
}
