import fs from 'node:fs';
import path from 'node:path';
import type { Entry, PackManifest, PackStateMap } from '../../src/types';
import { canonicalEntriesJson } from '../../src/lib/packCanonical';
import { sha256Hex } from './hash';

export interface LoadedPack {
  dir: string;
  manifest: PackManifest;
  entries: Entry[];
}

export function computePackHash(entries: Entry[]): string {
  return sha256Hex(canonicalEntriesJson(entries));
}

export function listPackDirs(packsRoot: string): string[] {
  if (!fs.existsSync(packsRoot)) return [];
  return fs
    .readdirSync(packsRoot, { withFileTypes: true })
    // 点开头的目录是安装临时目录与 .backup，不是词库
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => path.join(packsRoot, d.name))
    .filter((dir) => fs.existsSync(path.join(dir, 'manifest.json')));
}

export function loadPack(dir: string): LoadedPack {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as PackManifest;
  const entries = JSON.parse(fs.readFileSync(path.join(dir, 'entries.json'), 'utf8')) as Entry[];
  return { dir, manifest, entries };
}

function offsetsPath(dir: string): string {
  return path.join(dir, 'entries.offsets.json');
}

export function writePack(dir: string, manifest: PackManifest, entries: Entry[]): PackManifest {
  fs.mkdirSync(dir, { recursive: true });
  const hash = computePackHash(entries);
  const stamped: Entry[] = entries.map((entry) => ({
    ...entry,
    source: { ...entry.source, packHash: hash },
  }));
  const finalManifest: PackManifest = { ...manifest, entry_count: stamped.length, sha256: hash };

  // 逐条序列化并记录字节区间，供按 id 单条读取而不必解析整个 entries.json
  const offsets: Record<string, [number, number]> = {};
  const parts: string[] = [];
  let cursor = 1; // 跳过开头的 '['
  stamped.forEach((entry, index) => {
    const text = JSON.stringify(entry);
    const bytes = Buffer.byteLength(text);
    offsets[entry.id] = [cursor, cursor + bytes];
    parts.push(text);
    cursor += bytes + 1; // 加上分隔的 ','
    if (index === stamped.length - 1) cursor -= 1;
  });
  fs.writeFileSync(path.join(dir, 'entries.json'), `[${parts.join(',')}]`);
  fs.writeFileSync(offsetsPath(dir), JSON.stringify(offsets));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(finalManifest, null, 2));
  return finalManifest;
}

const offsetsCache = new Map<string, { mtimeMs: number; offsets: Record<string, [number, number]> }>();

function readOffsets(dir: string): Record<string, [number, number]> | null {
  const file = offsetsPath(dir);
  if (!fs.existsSync(file)) return null;
  const mtimeMs = fs.statSync(file).mtimeMs;
  const cached = offsetsCache.get(file);
  if (cached && cached.mtimeMs === mtimeMs) return cached.offsets;
  const offsets = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, [number, number]>;
  offsetsCache.set(file, { mtimeMs, offsets });
  return offsets;
}

/** 按 id 读取单条词条；缺偏移文件时回退到整包解析 */
export function readEntry(dir: string, id: string): Entry | null {
  const offsets = readOffsets(dir);
  if (offsets) {
    const range = offsets[id];
    if (!range) return null;
    const fd = fs.openSync(path.join(dir, 'entries.json'), 'r');
    try {
      const buf = Buffer.alloc(range[1] - range[0]);
      fs.readSync(fd, buf, 0, buf.length, range[0]);
      return JSON.parse(buf.toString('utf8')) as Entry;
    } finally {
      fs.closeSync(fd);
    }
  }
  const pack = loadPack(dir);
  return pack.entries.find((e) => e.id === id) ?? null;
}

export function statePath(packsRoot: string): string {
  return path.join(packsRoot, 'state.json');
}

export function readState(packsRoot: string): PackStateMap {
  const file = statePath(packsRoot);
  if (!fs.existsSync(file)) return {};
  return JSON.parse(fs.readFileSync(file, 'utf8')) as PackStateMap;
}

export function writeState(packsRoot: string, state: PackStateMap): void {
  fs.mkdirSync(packsRoot, { recursive: true });
  fs.writeFileSync(statePath(packsRoot), JSON.stringify(state, null, 2));
}
