import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RECENT_MAX } from '../../src/modules/userdata/transfer';
import type {
  RecentQuery,
  Tag,
  TagWithCount,
  UserDataPayload,
  WordFilter,
  WordSnapshot,
  WordbookItem,
} from '../../src/types';

/** tag 配色按创建顺序轮转 */
export const TAG_COLORS = ['#e95420', '#ffc46b', '#7dd3fc', '#86efac', '#f9a8d4', '#c4b5fd'];

export const TAG_NAME_MAX = 24;

export function normalizeTagName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}

export interface UserDb {
  listWords(filter?: WordFilter, knownPackIds?: Set<string>): WordbookItem[];
  getWord(entryId: string, knownPackIds?: Set<string>): WordbookItem | null;
  addWord(entryId: string, addedAt: string, snapshot: WordSnapshot): WordbookItem;
  removeWord(entryId: string): boolean;
  listTags(): TagWithCount[];
  createTag(name: string, color?: string): Tag | null;
  renameTag(id: number, name?: string, color?: string): Tag | null;
  deleteTag(id: number): boolean;
  tagEntry(entryId: string, tagId: number): boolean;
  untagEntry(entryId: string, tagId: number): boolean;
  listSettings(): Record<string, string>;
  getSetting(key: string): string | null;
  setSetting(key: string, value: string): void;
  listRecent(): RecentQuery[];
  pushRecent(query: string, at: string): void;
  clearRecent(): void;
  exportPayload(): UserDataPayload;
  importPayload(payload: UserDataPayload): void;
  close(): void;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS wordbook (
  entry_id TEXT PRIMARY KEY,
  added_at TEXT NOT NULL,
  snapshot TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS entry_tags (
  entry_id TEXT NOT NULL,
  tag_id INTEGER NOT NULL,
  PRIMARY KEY (entry_id, tag_id),
  FOREIGN KEY (entry_id) REFERENCES wordbook(entry_id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS recent (
  query TEXT PRIMARY KEY COLLATE NOCASE,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export function createUserDb(dir: string): UserDb {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'user.db'));
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);

  let closed = false;

  function tagsOf(): Map<string, Tag[]> {
    const map = new Map<string, Tag[]>();
    const rows = db
      .prepare(
        'SELECT et.entry_id, t.id, t.name, t.color FROM entry_tags et JOIN tags t ON t.id = et.tag_id ORDER BY t.name COLLATE NOCASE',
      )
      .all() as { entry_id: string; id: number; name: string; color: string }[];
    for (const row of rows) {
      const list = map.get(row.entry_id) ?? [];
      list.push({ id: Number(row.id), name: row.name, color: row.color });
      map.set(row.entry_id, list);
    }
    return map;
  }

  function toItem(
    row: { entry_id: string; added_at: string; snapshot: string },
    tags: Tag[],
    knownPackIds?: Set<string>,
  ): WordbookItem {
    const snapshot = JSON.parse(row.snapshot) as WordSnapshot;
    return {
      entryId: row.entry_id,
      addedAt: row.added_at,
      snapshot,
      tags,
      packMissing: knownPackIds ? !knownPackIds.has(snapshot.packId) : false,
    };
  }

  function tagIdByName(name: string): number | null {
    const row = db
      .prepare('SELECT id FROM tags WHERE name = ? COLLATE NOCASE')
      .get(normalizeTagName(name)) as { id: number } | undefined;
    return row ? Number(row.id) : null;
  }

  const userDb: UserDb = {
    listWords(filter = {}, knownPackIds) {
      const tagIds = (filter.tagIds ?? []).filter((id) => Number.isInteger(id));
      let sql = 'SELECT entry_id, added_at, snapshot FROM wordbook';
      const params: number[] = [];
      if (tagIds.length > 0) {
        sql += ` WHERE EXISTS (SELECT 1 FROM entry_tags et WHERE et.entry_id = wordbook.entry_id AND et.tag_id IN (${tagIds
          .map(() => '?')
          .join(',')}))`;
        params.push(...tagIds);
      }
      const rows = db.prepare(sql).all(...params) as {
        entry_id: string;
        added_at: string;
        snapshot: string;
      }[];
      const tags = tagsOf();
      const items = rows.map((row) => toItem(row, tags.get(row.entry_id) ?? [], knownPackIds));
      if (filter.sort === 'alpha') {
        items.sort((a, b) =>
          a.snapshot.term.localeCompare(b.snapshot.term, 'en', { sensitivity: 'base' }),
        );
      } else {
        items.sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.entryId.localeCompare(b.entryId));
      }
      return items;
    },

    getWord(entryId, knownPackIds) {
      const row = db
        .prepare('SELECT entry_id, added_at, snapshot FROM wordbook WHERE entry_id = ?')
        .get(entryId) as { entry_id: string; added_at: string; snapshot: string } | undefined;
      if (!row) return null;
      return toItem(row, tagsOf().get(entryId) ?? [], knownPackIds);
    },

    addWord(entryId, addedAt, snapshot) {
      db.prepare(
        'INSERT INTO wordbook (entry_id, added_at, snapshot) VALUES (?, ?, ?) ON CONFLICT(entry_id) DO UPDATE SET added_at = excluded.added_at, snapshot = excluded.snapshot',
      ).run(entryId, addedAt, JSON.stringify(snapshot));
      const item = userDb.getWord(entryId);
      if (!item) throw new Error('写入生词本失败');
      return item;
    },

    removeWord(entryId) {
      const result = db.prepare('DELETE FROM wordbook WHERE entry_id = ?').run(entryId);
      return Number(result.changes) > 0;
    },

    listTags() {
      const rows = db
        .prepare(
          'SELECT t.id, t.name, t.color, COUNT(et.entry_id) AS count FROM tags t LEFT JOIN entry_tags et ON et.tag_id = t.id GROUP BY t.id ORDER BY t.name COLLATE NOCASE',
        )
        .all() as { id: number; name: string; color: string; count: number }[];
      return rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        color: row.color,
        count: Number(row.count),
      }));
    },

    createTag(name, color) {
      const clean = normalizeTagName(name);
      if (!clean || clean.length > TAG_NAME_MAX) return null;
      if (tagIdByName(clean) !== null) return null;
      const next = db.prepare('SELECT COUNT(*) AS count FROM tags').get() as { count: number };
      const picked = color ?? TAG_COLORS[Number(next.count) % TAG_COLORS.length];
      const result = db.prepare('INSERT INTO tags (name, color) VALUES (?, ?)').run(clean, picked);
      return { id: Number(result.lastInsertRowid), name: clean, color: picked };
    },

    renameTag(id, name, color) {
      const current = db.prepare('SELECT id, name, color FROM tags WHERE id = ?').get(id) as
        | { id: number; name: string; color: string }
        | undefined;
      if (!current) return null;
      const clean = name === undefined ? current.name : normalizeTagName(name);
      if (!clean || clean.length > TAG_NAME_MAX) return null;
      const clash = tagIdByName(clean);
      if (clash !== null && clash !== id) return null;
      const nextColor = color ?? current.color;
      db.prepare('UPDATE tags SET name = ?, color = ? WHERE id = ?').run(clean, nextColor, id);
      return { id, name: clean, color: nextColor };
    },

    deleteTag(id) {
      const result = db.prepare('DELETE FROM tags WHERE id = ?').run(id);
      return Number(result.changes) > 0;
    },

    tagEntry(entryId, tagId) {
      const word = db.prepare('SELECT 1 AS ok FROM wordbook WHERE entry_id = ?').get(entryId);
      const tag = db.prepare('SELECT 1 AS ok FROM tags WHERE id = ?').get(tagId);
      if (!word || !tag) return false;
      db.prepare('INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)').run(entryId, tagId);
      return true;
    },

    untagEntry(entryId, tagId) {
      const result = db
        .prepare('DELETE FROM entry_tags WHERE entry_id = ? AND tag_id = ?')
        .run(entryId, tagId);
      return Number(result.changes) > 0;
    },

    listSettings() {
      const rows = db.prepare('SELECT key, value FROM settings').all() as {
        key: string;
        value: string;
      }[];
      const result: Record<string, string> = {};
      for (const row of rows) result[row.key] = row.value;
      return result;
    },

    getSetting(key) {
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
        | { value: string }
        | undefined;
      return row ? row.value : null;
    },

    setSetting(key, value) {
      db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).run(key, value);
    },

    listRecent() {
      const rows = db
        .prepare('SELECT query, at FROM recent ORDER BY at DESC LIMIT ?')
        .all(RECENT_MAX) as { query: string; at: string }[];
      return rows.map((row) => ({ query: row.query, at: row.at }));
    },

    pushRecent(query, at) {
      const clean = query.trim();
      if (!clean) return;
      db.prepare(
        'INSERT INTO recent (query, at) VALUES (?, ?) ON CONFLICT(query) DO UPDATE SET query = excluded.query, at = excluded.at',
      ).run(clean, at);
      db.prepare(
        'DELETE FROM recent WHERE query NOT IN (SELECT query FROM recent ORDER BY at DESC LIMIT ?)',
      ).run(RECENT_MAX);
    },

    clearRecent() {
      db.exec('DELETE FROM recent');
    },

    exportPayload() {
      const words = (
        db.prepare('SELECT entry_id, added_at, snapshot FROM wordbook').all() as {
          entry_id: string;
          added_at: string;
          snapshot: string;
        }[]
      ).map((row) => ({
        entryId: row.entry_id,
        addedAt: row.added_at,
        snapshot: JSON.parse(row.snapshot) as WordSnapshot,
      }));

      const tags = (
        db.prepare('SELECT name, color FROM tags ORDER BY name COLLATE NOCASE').all() as {
          name: string;
          color: string;
        }[]
      ).map((row) => ({ name: row.name, color: row.color }));

      const entryTags = (
        db
          .prepare(
            'SELECT et.entry_id, t.name FROM entry_tags et JOIN tags t ON t.id = et.tag_id ORDER BY et.entry_id, t.name COLLATE NOCASE',
          )
          .all() as { entry_id: string; name: string }[]
      ).map((row) => ({ entryId: row.entry_id, tagName: row.name }));

      const recent = userDb.listRecent();

      return { words, tags, entryTags, settings: userDb.listSettings(), recent };
    },

    importPayload(payload) {
      db.exec('BEGIN');
      try {
        const upsertTag = db.prepare(
          'INSERT INTO tags (name, color) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET color = excluded.color',
        );
        for (const tag of payload.tags) {
          const clean = normalizeTagName(tag.name);
          if (clean) upsertTag.run(clean, tag.color);
        }

        const upsertWord = db.prepare(
          'INSERT INTO wordbook (entry_id, added_at, snapshot) VALUES (?, ?, ?) ON CONFLICT(entry_id) DO UPDATE SET added_at = excluded.added_at, snapshot = excluded.snapshot',
        );
        for (const word of payload.words) {
          upsertWord.run(word.entryId, word.addedAt, JSON.stringify(word.snapshot));
        }

        const insertLink = db.prepare(
          'INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)',
        );
        for (const link of payload.entryTags) {
          const tagId = tagIdByName(link.tagName);
          if (tagId !== null) insertLink.run(link.entryId, tagId);
        }

        const upsertSetting = db.prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        );
        for (const [key, value] of Object.entries(payload.settings)) upsertSetting.run(key, value);

        db.exec('DELETE FROM recent');
        const insertRecent = db.prepare('INSERT OR IGNORE INTO recent (query, at) VALUES (?, ?)');
        for (const item of payload.recent) {
          const clean = item.query.trim();
          if (clean) insertRecent.run(clean, item.at);
        }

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

  return userDb;
}
