import type {
  AliasKind,
  Entry,
  IndexPackInfo,
  IndexRow,
  PackManifest,
  PackState,
  SearchIndexDoc,
} from '../types';
import { makeAcronym, normalizeKey } from '../modules/search/normalize';

export interface BuildPackInput {
  manifest: PackManifest;
  entries: Entry[];
  state?: PackState;
}

const ALIAS_ORDER: AliasKind[] = ['acr', 'py', 'ini', 'fr'];

export function entryAliasPairs(entry: Entry): { kind: AliasKind; value: string }[] {
  const raw: Record<AliasKind, string> = {
    acr: entry.aliases.acronym || makeAcronym(entry.term),
    py: entry.aliases.pinyin,
    ini: entry.aliases.initials,
    fr: entry.aliases.fr,
  };
  const seen = new Set<string>();
  const pairs: { kind: AliasKind; value: string }[] = [];
  for (const kind of ALIAS_ORDER) {
    const value = normalizeKey(raw[kind] ?? '');
    if (!value || seen.has(value)) continue;
    seen.add(value);
    pairs.push({ kind, value });
  }
  return pairs;
}

export function buildIndexRows(input: BuildPackInput): IndexRow[] {
  const { manifest, entries, state } = input;
  const highlightOn = state ? state.highlight : manifest.highlight_default;
  const rows: IndexRow[] = [];
  for (const entry of entries) {
    const termKey = normalizeKey(entry.term);
    if (!termKey) continue;
    const pairs = entryAliasPairs(entry).filter((p) => p.value !== termKey);
    rows.push({
      i: entry.id,
      t: entry.term,
      n: termKey,
      a: pairs.map((p) => p.value),
      ak: pairs.map((p) => p.kind),
      f: typeof entry.weight === 'number' ? entry.weight : 0,
      p: manifest.id,
      h: highlightOn && entry.highlight ? 1 : 0,
      z: entry.term_zh,
      ph: entry.phonetic,
      fd: entry.fields[0] ?? '',
    });
  }
  return rows;
}

export function buildIndexDoc(packs: BuildPackInput[], builtAt = new Date().toISOString()): SearchIndexDoc {
  const packInfos: IndexPackInfo[] = [];
  const entries: IndexRow[] = [];
  for (const pack of packs) {
    const enabled = pack.state ? pack.state.enabled : true;
    const highlight = pack.state ? pack.state.highlight : pack.manifest.highlight_default;
    packInfos.push({
      id: pack.manifest.id,
      name: pack.manifest.name,
      version: pack.manifest.version,
      academic: pack.manifest.highlight_default,
      enabled,
      highlight,
      entry_count: pack.manifest.entry_count,
    });
    if (!enabled) continue;
    entries.push(...buildIndexRows(pack));
  }
  return { version: 1, built_at: builtAt, packs: packInfos, entries };
}

/** 分片键取检索键首字符：a–z、0–9 各自一片，其余归 other */
export function shardKeyOf(key: string): string {
  const c = key.charAt(0);
  if (!c) return 'other';
  if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) return c;
  return 'other';
}

/** 一行会出现在词形与每个别名的首字符分片里，保证按首字符只需读一片 */
export function rowShardKeys(row: IndexRow): string[] {
  const keys = new Set<string>([shardKeyOf(row.n)]);
  for (const alias of row.a) keys.add(shardKeyOf(alias));
  return [...keys].sort();
}

export function buildIndexShards(rows: IndexRow[]): Map<string, IndexRow[]> {
  const shards = new Map<string, IndexRow[]>();
  for (const row of rows) {
    for (const key of rowShardKeys(row)) {
      const list = shards.get(key);
      if (list) list.push(row);
      else shards.set(key, [row]);
    }
  }
  return shards;
}
