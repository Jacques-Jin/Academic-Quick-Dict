import type { Entry, PackManifest } from '../types';
import { normalizeTerm } from '../modules/search/normalize';

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStringArray(value: unknown, requireNonEmpty: boolean): boolean {
  if (!Array.isArray(value)) return false;
  if (requireNonEmpty && value.length === 0) return false;
  return value.every((v) => typeof v === 'string');
}

export function validateManifest(manifest: unknown): string[] {
  const errors: string[] = [];
  if (!manifest || typeof manifest !== 'object') return ['manifest 不是对象'];
  const m = manifest as Record<string, unknown>;
  for (const key of ['id', 'name', 'version', 'sha256', 'note', 'built_at']) {
    if (!isNonEmptyString(m[key])) errors.push(`manifest.${key} 缺失或为空`);
  }
  if (typeof m.schema_version !== 'number') errors.push('manifest.schema_version 必须为数字');
  if (typeof m.entry_count !== 'number') errors.push('manifest.entry_count 必须为数字');
  if (typeof m.highlight_default !== 'boolean') errors.push('manifest.highlight_default 必须为布尔');
  return errors;
}

export function validateEntry(entry: unknown, packId: string): string[] {
  const errors: string[] = [];
  if (!entry || typeof entry !== 'object') return ['词条不是对象'];
  const e = entry as Record<string, unknown>;

  if (!isNonEmptyString(e.id)) errors.push('id 缺失');
  else if (!e.id.startsWith(`${packId}:`)) errors.push(`id 未以 ${packId}: 开头`);
  else {
    const normalized = normalizeTerm(String(e.term ?? ''));
    if (e.id !== `${packId}:${normalized}`) {
      errors.push(`id 与词形不匹配，应为 ${packId}:${normalized}`);
    }
  }

  if (!isNonEmptyString(e.term)) errors.push('term 缺失');
  if (typeof e.term_zh !== 'string') errors.push('term_zh 必须为字符串');
  if (typeof e.phonetic !== 'string') errors.push('phonetic 必须为字符串');
  if (!isStringArray(e.definitions, true)) errors.push('definitions 必须为非空字符串数组');
  if (!isStringArray(e.examples, false)) errors.push('examples 必须为字符串数组');
  if (!isStringArray(e.fields, true)) errors.push('fields 必须为非空字符串数组');
  if (!isStringArray(e.related, false)) errors.push('related 必须为字符串数组');
  if (!isStringArray(e.synonyms, false)) errors.push('synonyms 必须为字符串数组');
  if (typeof e.highlight !== 'boolean') errors.push('highlight 必须为布尔');
  if (e.weight !== undefined && typeof e.weight !== 'number') errors.push('weight 必须为数字');

  const aliases = e.aliases as Record<string, unknown> | undefined;
  if (!aliases || typeof aliases !== 'object') {
    errors.push('aliases 缺失');
  } else {
    for (const key of ['pinyin', 'initials', 'acronym', 'fr']) {
      if (typeof aliases[key] !== 'string') errors.push(`aliases.${key} 必须为字符串`);
    }
  }

  const source = e.source as Record<string, unknown> | undefined;
  if (!source || typeof source !== 'object') {
    errors.push('source 缺失');
  } else {
    for (const key of ['packId', 'packHash', 'updatedAt']) {
      if (!isNonEmptyString(source[key])) errors.push(`source.${key} 缺失`);
    }
  }

  return errors;
}

export function validatePack(manifest: unknown, entries: unknown): ValidationResult {
  const errors = validateManifest(manifest);
  const m = manifest as PackManifest | undefined;
  if (!Array.isArray(entries)) {
    errors.push('entries 必须为数组');
    return { ok: false, errors };
  }
  const packId = typeof m?.id === 'string' ? m.id : '';
  const seen = new Set<string>();
  entries.forEach((entry, index) => {
    const entryErrors = validateEntry(entry, packId);
    for (const err of entryErrors) errors.push(`entries[${index}]: ${err}`);
    const id = (entry as Entry)?.id;
    if (typeof id === 'string') {
      if (seen.has(id)) errors.push(`entries[${index}]: id 重复 ${id}`);
      seen.add(id);
    }
  });
  if (m && typeof m.entry_count === 'number' && m.entry_count !== entries.length) {
    errors.push(`manifest.entry_count(${m.entry_count}) 与实际条数(${entries.length}) 不一致`);
  }
  return { ok: errors.length === 0, errors };
}
