import type { Entry } from '../types';

/**
 * 词库指纹的规范化序列化：把每条词条的 source.packHash 置空后再序列化，
 * 避免「指纹写进词条、词条又参与指纹」的循环。
 * 校验方按同样规则重算即可比对。
 */
export function canonicalEntriesJson(entries: Entry[]): string {
  const blanked = entries.map((entry) => ({
    ...entry,
    source: { ...entry.source, packHash: '' },
  }));
  return JSON.stringify(blanked);
}
