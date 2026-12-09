import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type ScanDocStatus = 'ok' | 'skipped' | 'failed';

export interface ScanDocRow {
  id: number;
  /** 相对语料根的路径，posix 分隔符 */
  path: string;
  mtime: number;
  size: number;
  pages: number;
  chars: number;
  status: ScanDocStatus;
  error: string | null;
  scannedAt: string;
}

export interface ScanSentenceRow {
  doc: string;
  page: number;
  offset: number;
  text: string;
  /** text 的匹配用归一形式；词边界精筛直接用它，省掉逐行归一 */
  norm: string;
}

export interface ScanDocInput {
  path: string;
  mtime: number;
  size: number;
  pages: number;
  chars: number;
  status: ScanDocStatus;
  error: string | null;
  scannedAt: string;
  sentences: { page: number; offset: number; text: string; norm: string }[];
}

export interface ScanDb {
  listDocs(): ScanDocRow[];
  writeDoc(doc: ScanDocInput): void;
  deleteDoc(path: string): void;
  /** trigram 子串粗筛；phrase 短于 3 个字符时走 LIKE */
  searchSentences(phrase: string): ScanSentenceRow[];
  countByStatus(): Record<ScanDocStatus, number>;
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
  clear(): void;
  close(): void;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL UNIQUE,
  mtime REAL NOT NULL,
  size INTEGER NOT NULL,
  pages INTEGER NOT NULL,
  chars INTEGER NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  scanned_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sentences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  offset INTEGER NOT NULL,
  text TEXT NOT NULL,
  norm TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sentences_doc ON sentences(doc_id, page);
CREATE VIRTUAL TABLE IF NOT EXISTS sentences_fts USING fts5(
  norm, content='sentences', content_rowid='id', tokenize='trigram'
);
CREATE TRIGGER IF NOT EXISTS sentences_ai AFTER INSERT ON sentences BEGIN
  INSERT INTO sentences_fts(rowid, norm) VALUES (new.id, new.norm);
END;
CREATE TRIGGER IF NOT EXISTS sentences_ad AFTER DELETE ON sentences BEGIN
  INSERT INTO sentences_fts(sentences_fts, rowid, norm) VALUES ('delete', old.id, old.norm);
END;
CREATE TABLE IF NOT EXISTS scan_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const TRIGRAM_MIN = 3;

export function createScanDb(dir: string): ScanDb {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'scan.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA recursive_triggers = ON');
  db.exec(SCHEMA);

  let closed = false;

  const toDoc = (row: Record<string, unknown>): ScanDocRow => ({
    id: Number(row.id),
    path: String(row.path),
    mtime: Number(row.mtime),
    size: Number(row.size),
    pages: Number(row.pages),
    chars: Number(row.chars),
    status: String(row.status) as ScanDocStatus,
    error: row.error === null || row.error === undefined ? null : String(row.error),
    scannedAt: String(row.scanned_at),
  });

  const scanDb: ScanDb = {
    listDocs() {
      const rows = db.prepare('SELECT * FROM docs ORDER BY path').all() as Record<string, unknown>[];
      return rows.map(toDoc);
    },

    writeDoc(doc) {
      db.exec('BEGIN');
      try {
        // 先删句子再删文档：外键级联不保证触发 FTS 的删除触发器
        db.prepare('DELETE FROM sentences WHERE doc_id IN (SELECT id FROM docs WHERE path = ?)').run(doc.path);
        db.prepare('DELETE FROM docs WHERE path = ?').run(doc.path);
        const inserted = db
          .prepare(
            'INSERT INTO docs (path, mtime, size, pages, chars, status, error, scanned_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .run(doc.path, doc.mtime, doc.size, doc.pages, doc.chars, doc.status, doc.error, doc.scannedAt);
        const docId = Number(inserted.lastInsertRowid);
        const insertSentence = db.prepare(
          'INSERT INTO sentences (doc_id, page, offset, text, norm) VALUES (?, ?, ?, ?, ?)',
        );
        for (const sentence of doc.sentences) {
          insertSentence.run(docId, sentence.page, sentence.offset, sentence.text, sentence.norm);
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    deleteDoc(docPath) {
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM sentences WHERE doc_id IN (SELECT id FROM docs WHERE path = ?)').run(docPath);
        db.prepare('DELETE FROM docs WHERE path = ?').run(docPath);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    searchSentences(phrase) {
      const clean = phrase.trim();
      if (!clean) return [];
      const select = 'SELECT d.path AS doc, s.page AS page, s.offset AS offset, s.text AS text, s.norm AS norm FROM ';
      if (clean.length >= TRIGRAM_MIN) {
        const query = `"${clean.replace(/"/g, '""')}"`;
        return db
          .prepare(
            `${select}sentences_fts JOIN sentences s ON s.id = sentences_fts.rowid JOIN docs d ON d.id = s.doc_id WHERE sentences_fts MATCH ? ORDER BY d.path, s.page, s.id`,
          )
          .all(query) as unknown as ScanSentenceRow[];
      }
      return db
        .prepare(
          `${select}sentences s JOIN docs d ON d.id = s.doc_id WHERE s.norm LIKE ? ORDER BY d.path, s.page, s.id`,
        )
        .all(`%${clean}%`) as unknown as ScanSentenceRow[];
    },

    countByStatus() {
      const counts: Record<ScanDocStatus, number> = { ok: 0, skipped: 0, failed: 0 };
      const rows = db.prepare('SELECT status, COUNT(*) AS count FROM docs GROUP BY status').all() as {
        status: string;
        count: number;
      }[];
      for (const row of rows) counts[row.status as ScanDocStatus] = Number(row.count);
      return counts;
    },

    getMeta(key) {
      const row = db.prepare('SELECT value FROM scan_meta WHERE key = ?').get(key) as { value: string } | undefined;
      return row ? row.value : null;
    },

    setMeta(key, value) {
      db.prepare('INSERT INTO scan_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
        key,
        value,
      );
    },

    clear() {
      db.exec('BEGIN');
      try {
        db.exec('DELETE FROM sentences');
        db.exec('DELETE FROM docs');
        db.exec('DELETE FROM scan_meta');
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    close() {
      if (closed) return;
      closed = true;
      db.close();
    },
  };

  return scanDb;
}
