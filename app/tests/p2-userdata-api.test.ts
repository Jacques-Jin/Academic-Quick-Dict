import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUserDb, type UserDb } from '../server/db/userDb';
import { startServer } from '../server/index';
import { sha256Hex } from '../src/lib/hash';
import {
  canonicalJson,
  payloadOf,
  USERDATA_SCHEMA,
  USERDATA_VERSION,
} from '../src/modules/userdata/transfer';
import type {
  ExportResult,
  ImportSummary,
  TagWithCount,
  UserDataExport,
  WordSnapshot,
  WordbookItem,
} from '../src/types';
import { makeTempDir, removeDir } from './helpers/temp';

const EEG = 'neuro-en:electroencephalography';
const ELECTRODE = 'neuro-en:electrode';
const DRY = 'neuro-en:dry-electrode';

function snapshot(term: string, packId = 'neuro-en'): WordSnapshot {
  return {
    term,
    term_zh: `${term} 的中文名`,
    phonetic: `/${term}/`,
    definitions: [`${term} 的释义`],
    packId,
    packHash: 'pack-hash-1',
  };
}

interface Reply<T> {
  status: number;
  body: T;
}

function makeClient(base: string) {
  return async function call<T>(path: string, init: RequestInit = {}): Promise<Reply<T>> {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  };
}

describe('用户数据接口', () => {
  let dir: string;
  let db: UserDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof makeClient>;

  beforeAll(async () => {
    dir = makeTempDir('userdata-api');
    db = createUserDb(dir);
    server = await startServer(0, { userDb: db, userdataDir: dir });
    const addr = server.address() as AddressInfo;
    call = makeClient(`http://127.0.0.1:${addr.port}`);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    removeDir(dir);
  });

  it('加入生词并按加入时间倒序列出', async () => {
    const created = await call<WordbookItem>('/api/userdata/words', {
      method: 'POST',
      body: JSON.stringify({ entryId: EEG, addedAt: '2026-12-08T01:00:00.000Z', snapshot: snapshot('EEG') }),
    });
    expect(created.status).toBe(201);
    expect(created.body.entryId).toBe(EEG);
    expect(created.body.snapshot.definitions).toEqual(['EEG 的释义']);
    expect(created.body.packMissing).toBe(false);

    await call('/api/userdata/words', {
      method: 'POST',
      body: JSON.stringify({
        entryId: ELECTRODE,
        addedAt: '2026-12-08T02:00:00.000Z',
        snapshot: snapshot('electrode'),
      }),
    });
    await call('/api/userdata/words', {
      method: 'POST',
      body: JSON.stringify({
        entryId: DRY,
        addedAt: '2026-12-08T03:00:00.000Z',
        snapshot: snapshot('dry electrode'),
      }),
    });

    const list = await call<WordbookItem[]>('/api/userdata/words');
    expect(list.status).toBe(200);
    expect(list.body.map((item) => item.entryId)).toEqual([DRY, ELECTRODE, EEG]);
  });

  it('词条 id 或快照不合法时返回 400', async () => {
    const badId = await call<{ error: string }>('/api/userdata/words', {
      method: 'POST',
      body: JSON.stringify({ entryId: '没有冒号', snapshot: snapshot('x') }),
    });
    expect(badId.status).toBe(400);
    expect(badId.body.error).toBe('bad_entry_id');

    const badSnapshot = await call<{ error: string }>('/api/userdata/words', {
      method: 'POST',
      body: JSON.stringify({ entryId: 'neuro-en:x', snapshot: { term: 'x' } }),
    });
    expect(badSnapshot.status).toBe(400);
    expect(badSnapshot.body.error).toBe('bad_snapshot');
  });

  it('词库已移除的生词标记 packMissing', async () => {
    await call('/api/userdata/words', {
      method: 'POST',
      body: JSON.stringify({
        entryId: 'gone-pack:ghost',
        addedAt: '2026-12-08T00:30:00.000Z',
        snapshot: snapshot('ghost', 'gone-pack'),
      }),
    });

    const list = await call<WordbookItem[]>('/api/userdata/words');
    const ghost = list.body.find((item) => item.entryId === 'gone-pack:ghost');
    expect(ghost?.packMissing).toBe(true);
    expect(list.body.find((item) => item.entryId === EEG)?.packMissing).toBe(false);
  });

  it('tag 增删改与重名冲突', async () => {
    const created = await call<{ id: number; name: string }>('/api/userdata/tags', {
      method: 'POST',
      body: JSON.stringify({ name: '  难词  ' }),
    });
    expect(created.status).toBe(201);
    expect(created.body.name).toBe('难词');

    const dup = await call<{ error: string }>('/api/userdata/tags', {
      method: 'POST',
      body: JSON.stringify({ name: '难词' }),
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('tag_exists');

    const empty = await call('/api/userdata/tags', { method: 'POST', body: JSON.stringify({ name: ' ' }) });
    expect(empty.status).toBe(400);

    const renamed = await call<{ name: string }>(`/api/userdata/tags/${created.body.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: '必背' }),
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('必背');

    const missing = await call(`/api/userdata/tags/9999`, {
      method: 'PATCH',
      body: JSON.stringify({ name: '必背' }),
    });
    expect(missing.status).toBe(404);

    const clash = await call<{ id: number }>('/api/userdata/tags', {
      method: 'POST',
      body: JSON.stringify({ name: '考试' }),
    });
    const clashRename = await call(`/api/userdata/tags/${clash.body.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: '必背' }),
    });
    expect(clashRename.status).toBe(404);

    const deleted = await call(`/api/userdata/tags/${clash.body.id}`, { method: 'DELETE' });
    expect(deleted.status).toBe(200);
    const deletedAgain = await call(`/api/userdata/tags/${clash.body.id}`, { method: 'DELETE' });
    expect(deletedAgain.status).toBe(404);
  });

  it('给生词打 tag、去 tag，并按 tag 筛选与排序', async () => {
    const hard = await call<{ id: number }>('/api/userdata/tags', {
      method: 'POST',
      body: JSON.stringify({ name: '难词' }),
    });
    const exam = await call<{ id: number }>('/api/userdata/tags', {
      method: 'POST',
      body: JSON.stringify({ name: '考试' }),
    });

    const tagged = await call<WordbookItem>(`/api/userdata/words/${EEG}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tagId: hard.body.id }),
    });
    expect(tagged.status).toBe(200);
    expect(tagged.body.tags.map((tag) => tag.name)).toEqual(['难词']);

    await call(`/api/userdata/words/${DRY}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tagId: exam.body.id }),
    });

    const tags = await call<TagWithCount[]>('/api/userdata/tags');
    expect(tags.body.map((tag) => [tag.name, tag.count])).toEqual([
      ['必背', 0],
      ['考试', 1],
      ['难词', 1],
    ]);

    const filtered = await call<WordbookItem[]>(`/api/userdata/words?tags=${hard.body.id},${exam.body.id}`);
    expect(filtered.body.map((item) => item.entryId).sort()).toEqual([DRY, EEG]);

    const alpha = await call<WordbookItem[]>(`/api/userdata/words?tags=${hard.body.id}&sort=alpha`);
    expect(alpha.body.map((item) => item.snapshot.term)).toEqual(['EEG']);

    const untagged = await call<WordbookItem>(`/api/userdata/words/${EEG}/tags/${hard.body.id}`, {
      method: 'DELETE',
    });
    expect(untagged.body.tags).toEqual([]);

    const again = await call(`/api/userdata/words/${EEG}/tags/${hard.body.id}`, { method: 'DELETE' });
    expect(again.status).toBe(404);

    const badLink = await call(`/api/userdata/words/${EEG}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tagId: 9999 }),
    });
    expect(badLink.status).toBe(404);
  });

  it('移除生词后再移除返回 404', async () => {
    const removed = await call<{ ok: boolean }>('/api/userdata/words/gone-pack:ghost', { method: 'DELETE' });
    expect(removed.status).toBe(200);
    expect(removed.body.ok).toBe(true);

    const again = await call<{ error: string }>('/api/userdata/words/gone-pack:ghost', { method: 'DELETE' });
    expect(again.status).toBe(404);
    expect(again.body.error).toBe('not_found');
  });

  it('设置项与最近查询可读写', async () => {
    const put = await call('/api/userdata/settings/motion', {
      method: 'PUT',
      body: JSON.stringify({ value: 'reduced' }),
    });
    expect(put.status).toBe(200);

    const bad = await call('/api/userdata/settings/motion', {
      method: 'PUT',
      body: JSON.stringify({ value: 1 }),
    });
    expect(bad.status).toBe(400);

    const settings = await call<Record<string, string>>('/api/userdata/settings');
    expect(settings.body).toEqual({ motion: 'reduced' });

    await call('/api/userdata/recent', { method: 'POST', body: JSON.stringify({ query: ' eeg ' }) });
    const recent = await call<{ query: string }[]>('/api/userdata/recent', {
      method: 'POST',
      body: JSON.stringify({ query: 'bci' }),
    });
    expect(recent.body.map((item) => item.query)).toEqual(['bci', 'eeg']);

    const empty = await call('/api/userdata/recent', { method: 'POST', body: JSON.stringify({ query: '  ' }) });
    expect(empty.status).toBe(400);
  });

  it('导出落盘到 userdata/export-YYYYMMDD.json，内容与接口一致', async () => {
    const saved = await call<ExportResult>('/api/userdata/export', { method: 'POST' });
    expect(saved.status).toBe(200);
    expect(saved.body.file).toMatch(/^userdata\/export-\d{8}\.json$/);

    const file = path.join(dir, path.basename(saved.body.file ?? ''));
    expect(fs.existsSync(file)).toBe(true);
    const written = JSON.parse(fs.readFileSync(file, 'utf8')) as UserDataExport;
    expect(written.payloadSha256).toBe(saved.body.data.payloadSha256);
    expect(written.words).toHaveLength(saved.body.data.words.length);
  });

  it('导出的文件再导入回来不重复不丢失', async () => {
    const exported = await call<UserDataExport>('/api/userdata/export');
    expect(exported.status).toBe(200);
    expect(exported.body.schema).toBe(USERDATA_SCHEMA);
    expect(exported.body.version).toBe(USERDATA_VERSION);
    expect(exported.body.payloadSha256).toMatch(/^[0-9a-f]{64}$/);
    const before = exported.body.words.length;

    const summary = await call<ImportSummary>('/api/userdata/import', {
      method: 'POST',
      body: JSON.stringify(exported.body),
    });
    expect(summary.status).toBe(200);
    expect(summary.body.words).toEqual({ added: 0, updated: 0 });
    expect(summary.body.tags).toEqual({ added: 0, updated: 0 });
    expect(summary.body.conflicts).toEqual([]);

    const after = await call<UserDataExport>('/api/userdata/export');
    expect(after.body.words).toHaveLength(before);
    expect(payloadOf(after.body)).toEqual(payloadOf(exported.body));
    expect(after.body.payloadSha256).toBe(exported.body.payloadSha256);
  });

  it('导入有差异的文件时按导入方覆盖并列出冲突', async () => {
    const exported = await call<UserDataExport>('/api/userdata/export');
    const next = structuredClone(exported.body);
    next.words[0].snapshot.definitions = ['改过的释义'];
    next.words.push({
      entryId: 'neuro-en:erp',
      addedAt: '2026-12-08T05:00:00.000Z',
      snapshot: snapshot('ERP'),
    });
    next.tags.push({ name: '新标签', color: '#7dd3fc' });
    next.payloadSha256 = await sha256Hex(canonicalJson(payloadOf(next)));

    const summary = await call<ImportSummary>('/api/userdata/import', {
      method: 'POST',
      body: JSON.stringify(next),
    });
    expect(summary.status).toBe(200);
    expect(summary.body.words).toEqual({ added: 1, updated: 1 });
    expect(summary.body.tags).toEqual({ added: 1, updated: 0 });
    expect(summary.body.conflicts).toEqual([
      { kind: 'word', key: next.words[0].entryId, detail: '快照或加入时间不同，已按导入方覆盖' },
    ]);

    const words = await call<WordbookItem[]>('/api/userdata/words?sort=alpha');
    expect(words.body.find((item) => item.entryId === next.words[0].entryId)?.snapshot.definitions).toEqual([
      '改过的释义',
    ]);
    expect(words.body.map((item) => item.entryId)).toContain('neuro-en:erp');
  });

  it('导入被改动或格式不对的文件直接拒收', async () => {
    const exported = await call<UserDataExport>('/api/userdata/export');

    const tampered = structuredClone(exported.body);
    tampered.words.push({
      entryId: 'neuro-en:tampered',
      addedAt: '2026-12-08T06:00:00.000Z',
      snapshot: snapshot('tampered'),
    });

    const mismatch = await call<{ error: string; message: string }>('/api/userdata/import', {
      method: 'POST',
      body: JSON.stringify(tampered),
    });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error).toBe('payload_hash_mismatch');
    expect(mismatch.body.message).toContain('校验值');

    const wrongSchema = await call<{ error: string }>('/api/userdata/import', {
      method: 'POST',
      body: JSON.stringify({ ...exported.body, schema: 'other' }),
    });
    expect(wrongSchema.status).toBe(400);
    expect(wrongSchema.body.error).toBe('bad_export');

    const words = await call<WordbookItem[]>('/api/userdata/words');
    expect(words.body.map((item) => item.entryId)).not.toContain('neuro-en:tampered');
  });
});

describe('A15：收藏后刷新并重启服务仍然在', () => {
  it('收藏 3 词并打 tag → 关闭服务 → 重新启动后仍在', async () => {
    const dir = makeTempDir('a15');
    const words = [
      { entryId: EEG, term: 'EEG' },
      { entryId: ELECTRODE, term: 'electrode' },
      { entryId: DRY, term: 'dry electrode' },
    ];

    try {
      const firstDb = createUserDb(dir);
      const first = await startServer(0, { userDb: firstDb, userdataDir: dir });
      const firstCall = makeClient(`http://127.0.0.1:${(first.address() as AddressInfo).port}`);

      for (const [index, word] of words.entries()) {
        const res = await firstCall('/api/userdata/words', {
          method: 'POST',
          body: JSON.stringify({
            entryId: word.entryId,
            addedAt: `2026-12-08T0${index + 1}:00:00.000Z`,
            snapshot: snapshot(word.term),
          }),
        });
        expect(res.status).toBe(201);
      }
      const tag = await firstCall<{ id: number }>('/api/userdata/tags', {
        method: 'POST',
        body: JSON.stringify({ name: '重点' }),
      });
      await firstCall(`/api/userdata/words/${EEG}/tags`, {
        method: 'POST',
        body: JSON.stringify({ tagId: tag.body.id }),
      });

      const refreshed = await firstCall<WordbookItem[]>('/api/userdata/words');
      expect(refreshed.body).toHaveLength(3);

      await new Promise<void>((resolve) => first.close(() => resolve()));
      firstDb.close();

      const secondDb = createUserDb(dir);
      const second = await startServer(0, { userDb: secondDb, userdataDir: dir });
      const secondCall = makeClient(`http://127.0.0.1:${(second.address() as AddressInfo).port}`);

      const afterRestart = await secondCall<WordbookItem[]>('/api/userdata/words');
      expect(afterRestart.body.map((item) => item.entryId)).toEqual([DRY, ELECTRODE, EEG]);
      expect(afterRestart.body.find((item) => item.entryId === EEG)?.tags.map((t) => t.name)).toEqual([
        '重点',
      ]);
      expect(afterRestart.body.every((item) => item.packMissing === false)).toBe(true);

      const tags = await secondCall<TagWithCount[]>('/api/userdata/tags');
      expect(tags.body).toEqual([
        { id: tag.body.id, name: '重点', color: expect.any(String), count: 1 },
      ]);

      await new Promise<void>((resolve) => second.close(() => resolve()));
      secondDb.close();
    } finally {
      removeDir(dir);
    }
  });
});
