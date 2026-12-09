import type { ChangedEntry, Entry, PackDiff } from '../../../src/types';

export type { ChangedEntry, PackDiff };

/** 参与「修改」判定的字段；source 只随包指纹变化，不算内容修改 */
const COMPARED_FIELDS = [
  'term',
  'term_zh',
  'phonetic',
  'definitions',
  'examples',
  'fields',
  'related',
  'synonyms',
  'aliases',
  'highlight',
  'weight',
] as const;

function changedFields(before: Entry, after: Entry): string[] {
  const fields: string[] = [];
  const a = before as unknown as Record<string, unknown>;
  const b = after as unknown as Record<string, unknown>;
  for (const field of COMPARED_FIELDS) {
    if (JSON.stringify(a[field]) !== JSON.stringify(b[field])) fields.push(field);
  }
  return fields;
}

/** 按词条 id 比对新旧两包，产出新增 / 删除 / 修改三份清单 */
export function diffPacks(oldEntries: Entry[], newEntries: Entry[]): PackDiff {
  const before = new Map(oldEntries.map((entry) => [entry.id, entry]));
  const after = new Map(newEntries.map((entry) => [entry.id, entry]));

  const added: Entry[] = [];
  const removed: Entry[] = [];
  const changed: ChangedEntry[] = [];

  for (const entry of newEntries) {
    const old = before.get(entry.id);
    if (!old) {
      added.push(entry);
      continue;
    }
    const fields = changedFields(old, entry);
    if (fields.length > 0) {
      changed.push({ id: entry.id, term: entry.term, fields, before: old, after: entry });
    }
  }

  for (const entry of oldEntries) {
    if (!after.has(entry.id)) removed.push(entry);
  }

  return {
    added,
    removed,
    changed,
    counts: { added: added.length, removed: removed.length, changed: changed.length },
  };
}
