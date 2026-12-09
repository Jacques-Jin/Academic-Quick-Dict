import { computePackHash } from '../../lib/packIo';
import { validatePack } from '../../../src/lib/packSchema';
import type { Entry, PackManifest } from '../../../src/types';

/** 词库 id 既是目录名也是词条 id 前缀，只允许安全字符 */
export const PACK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** 界面最多列出的错误条数（设计文档：部分词条格式错误列出前 20 条） */
export const MAX_LISTED_ERRORS = 20;

export interface PackInput {
  manifest: unknown;
  entries: unknown;
}

export interface PackValidation {
  /** 格式与字段校验是否通过 */
  ok: boolean;
  errors: string[];
  manifest: PackManifest | null;
  entries: Entry[];
  /** 按词条重算的指纹 */
  computedHash: string;
  /** manifest.sha256 与重算值是否一致 */
  hashOk: boolean;
}

/** 校验导入源：schema、manifest 字段、id 安全性，以及指纹是否与词条一致 */
export function validatePackInput(input: PackInput): PackValidation {
  const result = validatePack(input.manifest, input.entries);
  const errors = [...result.errors];

  const manifest =
    input.manifest && typeof input.manifest === 'object' ? (input.manifest as PackManifest) : null;
  // 目录名不合法是最要紧的问题，放在最前面，避免被逐条词条错误挤掉
  if (manifest && typeof manifest.id === 'string' && !PACK_ID_RE.test(manifest.id)) {
    errors.unshift('manifest.id 只能由字母、数字、点、下划线与连字符组成，且不能以符号开头');
  }

  const entries = Array.isArray(input.entries) ? (input.entries as Entry[]) : [];
  const computedHash = Array.isArray(input.entries) ? computePackHash(entries) : '';
  const hashOk =
    manifest !== null && typeof manifest.sha256 === 'string' && manifest.sha256 === computedHash;

  return { ok: errors.length === 0, errors, manifest, entries, computedHash, hashOk };
}
