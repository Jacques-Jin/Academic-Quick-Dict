import fs from 'node:fs';
import path from 'node:path';
import type { ScanDb, ScanDocInput } from '../../db/scanDb';
import type { ScanStats } from '../../../src/types';
import { countHitDocs, sentenceRowsOf } from './cache';
import { extractPdf, hasNoTextLayer, type PdfText } from './pdfText';
import { academicTerms } from './stats';

export interface CorpusFile {
  /** 绝对路径，posix 分隔符；多个语料根目录下唯一 */
  path: string;
  abs: string;
  size: number;
  mtime: number;
  kind: 'pdf' | 'md';
}

export interface ScanOptions {
  roots: string[];
  includeMd: boolean;
  /** false 表示重扫：清空缓存后全量重新解析 */
  incremental: boolean;
}

export interface ScanProgress {
  done: number;
  total: number;
  file: string;
  percent: number;
  /** 预计剩余毫秒；还没有进度时为 null */
  etaMs: number | null;
}

export interface ScanResult {
  cancelled: boolean;
  stats: ScanStats;
  failures: { path: string; error: string }[];
  /** 本次真正解析的文档数 */
  extracted: number;
  /** 命中缓存直接复用的文档数 */
  reused: number;
}

export interface ScanDeps {
  extractPdf?: (file: string) => Promise<PdfText>;
  readText?: (file: string) => string;
  terms?: string[];
}

function countChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

/** 各个语料根下的 PDF 与（可选）Markdown；PRD 的 190 篇含 `_暂存` 在内的全部 PDF */
export function listCorpusFiles(roots: string[], includeMd: boolean): CorpusFile[] {
  const files: CorpusFile[] = [];
  const seen = new Set<string>();

  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      const kind = lower.endsWith('.pdf') ? 'pdf' : lower.endsWith('.md') && includeMd ? 'md' : null;
      if (!kind) continue;
      const key = abs.split(path.sep).join('/');
      if (seen.has(key)) continue;
      seen.add(key);
      const stat = fs.statSync(abs);
      files.push({ path: key, abs, size: stat.size, mtime: stat.mtimeMs, kind });
    }
  };

  for (const root of roots) {
    if (fs.existsSync(root)) walk(root);
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/** 新增 / 改动 / 已删除的文档数，用于「检测到 N 篇新文献」提示 */
export function pendingChanges(db: ScanDb, files: CorpusFile[]): { added: number; changed: number; removed: number } {
  const known = new Map(db.listDocs().map((doc) => [doc.path, doc]));
  let added = 0;
  let changed = 0;
  for (const file of files) {
    const doc = known.get(file.path);
    if (!doc) added += 1;
    else if (doc.mtime !== file.mtime || doc.size !== file.size) changed += 1;
  }
  const alive = new Set(files.map((file) => file.path));
  let removed = 0;
  for (const docPath of known.keys()) if (!alive.has(docPath)) removed += 1;
  return { added, changed, removed };
}

export async function scanCorpus(
  db: ScanDb,
  options: ScanOptions,
  emit: (progress: ScanProgress) => void,
  signal: AbortSignal,
  deps: ScanDeps = {},
): Promise<ScanResult> {
  const { roots, includeMd, incremental } = options;
  const extract = deps.extractPdf ?? extractPdf;
  const readText = deps.readText ?? ((file: string) => fs.readFileSync(file, 'utf8'));
  const terms = deps.terms ?? academicTerms();

  const startedAt = performance.now();
  if (!incremental) db.clear();

  const files = listCorpusFiles(roots, includeMd);
  const known = new Map(db.listDocs().map((doc) => [doc.path, doc]));
  const elapsed = (): number => performance.now() - startedAt;

  let done = 0;
  let extracted = 0;
  let reused = 0;
  let cancelled = false;

  for (const file of files) {
    if (signal.aborted) {
      cancelled = true;
      break;
    }

    const cached = known.get(file.path);
    const reusable =
      incremental &&
      cached !== undefined &&
      cached.mtime === file.mtime &&
      cached.size === file.size &&
      cached.status !== 'failed';

    if (reusable) {
      reused += 1;
    } else {
      const doc: ScanDocInput = {
        path: file.path,
        mtime: file.mtime,
        size: file.size,
        pages: 0,
        chars: 0,
        status: 'ok',
        error: null,
        scannedAt: new Date().toISOString(),
        sentences: [],
      };

      try {
        if (file.kind === 'pdf') {
          const pdf = await extract(file.abs);
          doc.pages = pdf.pageCount;
          doc.chars = pdf.charCount;
          if (hasNoTextLayer(pdf.pages)) {
            doc.status = 'skipped';
          } else {
            doc.sentences = sentenceRowsOf(pdf.pages);
          }
        } else {
          const text = readText(file.abs);
          doc.pages = 1;
          doc.chars = countChars(text);
          doc.sentences = sentenceRowsOf([{ page: 1, text }]);
        }
      } catch (error) {
        doc.status = 'failed';
        doc.error = error instanceof Error ? error.message : String(error);
        doc.pages = 0;
        doc.chars = 0;
        doc.sentences = [];
      }

      // 解析过程中被取消：这一篇不写缓存，保留「已完成文档的缓存」
      if (signal.aborted) {
        cancelled = true;
        break;
      }

      db.writeDoc(doc);
      extracted += 1;
    }

    done += 1;
    emit({
      done,
      total: files.length,
      file: file.path,
      percent: files.length === 0 ? 100 : Math.round((done / files.length) * 100),
      etaMs: done === 0 ? null : Math.round((elapsed() / done) * (files.length - done)),
    });
  }

  // 语料里已删除的文档从缓存里清掉
  const alive = new Set(files.map((file) => file.path));
  for (const doc of db.listDocs()) {
    if (!alive.has(doc.path)) db.deleteDoc(doc.path);
  }

  const counts = db.countByStatus();
  const stats: ScanStats = {
    scanned: files.length,
    docs_hit: countHitDocs(db, terms),
    skipped_no_text: counts.skipped,
    failed: counts.failed,
    duration_ms: Math.round(elapsed()),
  };

  const failures = db
    .listDocs()
    .filter((doc) => doc.status === 'failed')
    .map((doc) => ({ path: doc.path, error: doc.error ?? '解析失败' }));

  if (!cancelled) {
    db.setMeta('last_scan_at', new Date().toISOString());
    db.setMeta('last_stats', JSON.stringify(stats));
    db.setMeta('roots', JSON.stringify(roots));
    db.setMeta('include_md', String(includeMd));
  }

  return { cancelled, stats, failures, extracted, reused };
}
