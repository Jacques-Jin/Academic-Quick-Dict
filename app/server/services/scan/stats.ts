import fs from 'node:fs';
import path from 'node:path';
import { PACKS_DIR } from '../../config';
import { loadPack } from '../../lib/packIo';
import type { SearchIndexMeta } from '../../../src/types';

function readIndexMeta(packsDir: string): SearchIndexMeta | null {
  const file = path.join(packsDir, 'index.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as SearchIndexMeta;
}

/**
 * 扫描统计里的「命中文献数」按学术词库的词形与别名算：
 * 词形、英文缩写、法文别名参与，中文名的拼音与首字母不参与（文献正文里不会出现）。
 */
export function academicTerms(packsDir = PACKS_DIR): string[] {
  const meta = readIndexMeta(packsDir);
  const packIds = (meta?.packs ?? []).filter((pack) => pack.academic && pack.enabled).map((pack) => pack.id);

  const terms = new Set<string>();
  for (const id of packIds) {
    const dir = path.join(packsDir, id);
    if (!fs.existsSync(path.join(dir, 'entries.json'))) continue;
    for (const entry of loadPack(dir).entries) {
      terms.add(entry.term);
      if (entry.aliases.acronym) terms.add(entry.aliases.acronym);
      if (entry.aliases.fr) terms.add(entry.aliases.fr);
    }
  }
  return [...terms];
}
