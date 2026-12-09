import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_ROOT } from '../server/config';
import { createUserDb, type UserDb } from '../server/db/userDb';
import { startServer } from '../server/index';
import { readIndexMeta, readShard } from '../server/routes/packs';
import type { ImportApplied, ImportPreview } from '../server/routes/packsAdmin';
import type { Entry, PackManifest, WordSnapshot } from '../src/types';
import { makeTempDir, removeDir } from './helpers/temp';

const FIXTURES = path.join(APP_ROOT, 'tests', 'fixtures', 'packs');

function fixture(name: string): { manifest: PackManifest; entries: Entry[] } {
  const dir = path.join(FIXTURES, name);
  return {
    manifest: JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as PackManifest,
    entries: JSON.parse(fs.readFileSync(path.join(dir, 'entries.json'), 'utf8')) as Entry[],
  };
}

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
  return async function call<T>(url: string, init: RequestInit = {}): Promise<Reply<T>> {
    const res = await fetch(`${base}${url}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  };
}

describe('词库管理接口', () => {
  let packsDir: string;
  let userDir: string;
  let db: UserDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof makeClient>;

  beforeAll(async () => {
    packsDir = makeTempDir('packs-admin');
    userDir = makeTempDir('packs-admin-user');
    db = createUserDb(userDir);
    server = await startServer(0, { userDb: db, userdataDir: userDir, packsDir });
    call = makeClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    removeDir(packsDir);
    removeDir(userDir);
  });

  it('A16：先装 v0.1 基线，再导入 v0.2 的差异是 +12 / -2 / ~5', async () => {
    const v01 = fixture('neuro-en-v0.1');
    const installed = await call<ImportApplied>('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify(v01),
    });
    expect(installed.status).toBe(200);
    expect(installed.body.backup).toBeNull();
    expect(installed.body.pack.manifest.version).toBe('0.1.0');
    expect(installed.body.pack.state).toEqual({ enabled: true, highlight: true });
    expect(readIndexMeta(packsDir)!.entry_count).toBe(25);

    const v02 = fixture('neuro-en-v0.2');
    const preview = await call<ImportPreview>('/api/packs/import/preview', {
      method: 'POST',
      body: JSON.stringify(v02),
    });
    expect(preview.status).toBe(200);
    expect(preview.body.ok).toBe(true);
    expect(preview.body.hashOk).toBe(true);
    expect(preview.body.installed?.version).toBe('0.1.0');
    expect(preview.body.totals).toEqual({ before: 25, after: 35 });
    expect(preview.body.diff!.counts).toEqual({ added: 12, removed: 2, changed: 5 });

    const electrode = preview.body.diff!.changed.find((item) => item.id === 'neuro-en:electrode')!;
    expect(electrode.fields).toContain('definitions');
    expect(electrode.before.definitions.length).toBe(1);
    expect(electrode.after.definitions.length).toBe(2);

    const applied = await call<ImportApplied>('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify(v02),
    });
    expect(applied.status).toBe(200);
    expect(applied.body.pack.manifest.version).toBe('0.2.0');
    expect(applied.body.pack.manifest.entry_count).toBe(35);
    // 升级后旧版本进备份，启用与高亮状态沿用
    expect(applied.body.backup).toMatch(/^\.backup\/neuro-en-0\.1\.0-/);
    expect(fs.existsSync(path.join(packsDir, applied.body.backup!, 'entries.json'))).toBe(true);
    expect(applied.body.pack.state).toEqual({ enabled: true, highlight: true });
    expect(readIndexMeta(packsDir)!.entry_count).toBe(35);
  });

  it('A17：指纹被篡改时阻止导入，勾选知悉风险后可继续', async () => {
    const tampered = fixture('neuro-en-v0.2');
    tampered.manifest = { ...tampered.manifest, sha256: 'deadbeef'.repeat(8) };

    const preview = await call<ImportPreview>('/api/packs/import/preview', {
      method: 'POST',
      body: JSON.stringify(tampered),
    });
    expect(preview.body.ok).toBe(true);
    expect(preview.body.hashOk).toBe(false);
    expect(preview.body.computedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(preview.body.computedHash).not.toBe(tampered.manifest.sha256);

    const blocked = await call<{ error: string }>('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify(tampered),
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe('hash_mismatch');

    const allowed = await call<ImportApplied>('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify({ ...tampered, acknowledgeRisk: true }),
    });
    expect(allowed.status).toBe(200);
    // 装进去的包按词条重算指纹，磁盘上的 manifest 与词条自洽
    expect(allowed.body.pack.manifest.sha256).toBe(preview.body.computedHash);
    const onDisk = JSON.parse(
      fs.readFileSync(path.join(packsDir, 'neuro-en', 'manifest.json'), 'utf8'),
    ) as PackManifest;
    expect(onDisk.sha256).toBe(preview.body.computedHash);
  });

  it('A18：关掉高亮后词条不再参与取词高亮，但仍可查询', async () => {
    const off = await call<{ pack: { state: { highlight: boolean } } }>('/api/packs/neuro-en/state', {
      method: 'PATCH',
      body: JSON.stringify({ highlight: false }),
    });
    expect(off.status).toBe(200);
    expect(off.body.pack.state.highlight).toBe(false);

    const state = JSON.parse(fs.readFileSync(path.join(packsDir, 'state.json'), 'utf8')) as Record<
      string,
      { enabled: boolean; highlight: boolean }
    >;
    expect(state['neuro-en']).toEqual({ enabled: true, highlight: false });

    const meta = readIndexMeta(packsDir)!;
    expect(meta.entry_count).toBe(35);
    expect(meta.packs.find((pack) => pack.id === 'neuro-en')!.highlight).toBe(false);

    const shard = readShard('e', packsDir)!;
    const row = shard.rows.find((item) => item.i === 'neuro-en:electrode')!;
    expect(row.h).toBe(0);

    // 仍然查得到词条
    const entry = await call<Entry>('/api/entries/neuro-en:electrode');
    expect(entry.status).toBe(200);
    expect(entry.body.term).toBe('electrode');

    const on = await call<{ pack: { state: { highlight: boolean } } }>('/api/packs/neuro-en/state', {
      method: 'PATCH',
      body: JSON.stringify({ highlight: true }),
    });
    expect(on.body.pack.state.highlight).toBe(true);
    expect(readShard('e', packsDir)!.rows.find((item) => item.i === 'neuro-en:electrode')!.h).toBe(1);
  });

  it('停用词库后它的词条不进索引，重新启用后回来', async () => {
    const off = await call<{ pack: { state: { enabled: boolean } } }>('/api/packs/neuro-en/state', {
      method: 'PATCH',
      body: JSON.stringify({ enabled: false }),
    });
    expect(off.body.pack.state.enabled).toBe(false);
    expect(readIndexMeta(packsDir)!.entry_count).toBe(0);
    expect(readShard('e', packsDir)).toBeNull();

    const on = await call<{ pack: { state: { enabled: boolean } } }>('/api/packs/neuro-en/state', {
      method: 'PATCH',
      body: JSON.stringify({ enabled: true }),
    });
    expect(on.body.pack.state.enabled).toBe(true);
    expect(readIndexMeta(packsDir)!.entry_count).toBe(35);
  });

  it('移除词库：目录进备份、索引清空、生词本标记「词库已移除」', async () => {
    const added = await call<{ packMissing: boolean }>('/api/userdata/words', {
      method: 'POST',
      body: JSON.stringify({ entryId: 'neuro-en:electrode', snapshot: snapshot('electrode') }),
    });
    expect(added.status).toBe(201);
    expect(added.body.packMissing).toBe(false);

    const removed = await call<{ ok: boolean; backup: string }>('/api/packs/neuro-en', {
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    expect(removed.body.backup).toMatch(/^\.backup\/neuro-en-0\.2\.0-/);
    expect(fs.existsSync(path.join(packsDir, 'neuro-en'))).toBe(false);
    expect(readIndexMeta(packsDir)!.entry_count).toBe(0);

    const state = JSON.parse(fs.readFileSync(path.join(packsDir, 'state.json'), 'utf8')) as Record<string, unknown>;
    expect(state['neuro-en']).toBeUndefined();

    const words = await call<{ packMissing: boolean; snapshot: WordSnapshot }[]>('/api/userdata/words');
    expect(words.body[0].packMissing).toBe(true);
    expect(words.body[0].snapshot.definitions).toEqual(['electrode 的释义']);

    const entry = await call<{ error: string }>('/api/entries/neuro-en:electrode');
    expect(entry.status).toBe(404);

    const installed = await call<{ packs: unknown[] }>('/api/packs/installed');
    expect(installed.body.packs).toEqual([]);
  });

  it('状态与移除接口对不存在的词库返回 404，参数不合法返回 400', async () => {
    expect((await call('/api/packs/no-such-pack/state', { method: 'PATCH', body: '{"enabled":false}' })).status).toBe(404);
    expect((await call('/api/packs/no-such-pack', { method: 'DELETE' })).status).toBe(404);
    expect((await call('/api/packs/..%2Fevil/state', { method: 'PATCH', body: '{"enabled":false}' })).status).toBe(400);
    expect((await call('/api/packs/neuro-en/state', { method: 'PATCH', body: '{}' })).status).toBe(400);
  });

  it('导入请求缺 manifest 或 entries 时返回 400', async () => {
    const noEntries = await call<{ error: string }>('/api/packs/import/preview', {
      method: 'POST',
      body: JSON.stringify({ manifest: fixture('neuro-en-v0.1').manifest }),
    });
    expect(noEntries.status).toBe(400);
    expect(noEntries.body.error).toBe('bad_request');
  });

  it('词条格式有误时预览列出错误，应用被拒', async () => {
    const broken = fixture('neuro-en-v0.1');
    broken.entries = broken.entries.map((entry, index) =>
      index === 0 ? { ...entry, definitions: [] } : entry,
    );

    const preview = await call<ImportPreview>('/api/packs/import/preview', {
      method: 'POST',
      body: JSON.stringify(broken),
    });
    expect(preview.body.ok).toBe(false);
    expect(preview.body.errors[0]).toContain('definitions 必须为非空字符串数组');
    expect(preview.body.errors.length).toBeLessThanOrEqual(20);

    const applied = await call<{ error: string; errors: string[] }>('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify({ ...broken, acknowledgeRisk: true }),
    });
    expect(applied.status).toBe(422);
    expect(applied.body.error).toBe('invalid_pack');
  });

  it('词库 id 带路径字符时拒绝，不会在 packs 目录外建目录', async () => {
    const evil = fixture('neuro-en-v0.1');
    evil.manifest = { ...evil.manifest, id: '../evil' };

    const preview = await call<ImportPreview>('/api/packs/import/preview', {
      method: 'POST',
      body: JSON.stringify(evil),
    });
    expect(preview.body.ok).toBe(false);
    expect(preview.body.errors.join(' ')).toContain('manifest.id');

    const applied = await call<{ error: string }>('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify({ ...evil, acknowledgeRisk: true }),
    });
    expect(applied.status).toBe(422);
    expect(fs.existsSync(path.join(packsDir, '..', 'evil'))).toBe(false);
  });
});

describe('重启服务后词库状态保持', () => {
  const packsDir = makeTempDir('packs-admin-restart');
  const userDir = makeTempDir('packs-admin-restart-user');

  afterAll(() => {
    removeDir(packsDir);
    removeDir(userDir);
  });

  it('停用与关高亮在重启后仍然生效', async () => {
    const v01 = fixture('neuro-en-v0.1');
    const first = createUserDb(userDir);
    const firstServer = await startServer(0, { userDb: first, userdataDir: userDir, packsDir });
    const firstCall = makeClient(`http://127.0.0.1:${(firstServer.address() as AddressInfo).port}`);

    const applied = await firstCall<ImportApplied>('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify(v01),
    });
    expect(applied.status).toBe(200);

    const toggled = await firstCall<{ pack: { state: unknown } }>('/api/packs/neuro-en/state', {
      method: 'PATCH',
      body: JSON.stringify({ enabled: false, highlight: false }),
    });
    expect(toggled.body.pack.state).toEqual({ enabled: false, highlight: false });

    await new Promise<void>((resolve) => firstServer.close(() => resolve()));
    first.close();

    const second = createUserDb(userDir);
    const secondServer = await startServer(0, { userDb: second, userdataDir: userDir, packsDir });
    const secondCall = makeClient(`http://127.0.0.1:${(secondServer.address() as AddressInfo).port}`);

    const installed = await secondCall<{ packs: { manifest: PackManifest; state: unknown }[] }>(
      '/api/packs/installed',
    );
    expect(installed.body.packs).toHaveLength(1);
    expect(installed.body.packs[0].manifest.version).toBe('0.1.0');
    expect(installed.body.packs[0].state).toEqual({ enabled: false, highlight: false });

    // 停用的词库不进索引，重启后同样如此
    expect(readIndexMeta(packsDir)!.entry_count).toBe(0);

    await new Promise<void>((resolve) => secondServer.close(() => resolve()));
    second.close();
  });
});

describe('导入一个还没装过的词库', () => {
  let packsDir: string;
  let userDir: string;
  let db: UserDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof makeClient>;

  beforeAll(async () => {
    packsDir = makeTempDir('packs-admin-new');
    userDir = makeTempDir('packs-admin-new-user');
    db = createUserDb(userDir);
    server = await startServer(0, { userDb: db, userdataDir: userDir, packsDir });
    call = makeClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    removeDir(packsDir);
    removeDir(userDir);
  });

  it('预览时全部算新增，安装后按 manifest 的默认高亮落 state', async () => {
    const v01 = fixture('neuro-en-v0.1');
    const preview = await call<ImportPreview>('/api/packs/import/preview', {
      method: 'POST',
      body: JSON.stringify(v01),
    });
    expect(preview.body.installed).toBeNull();
    expect(preview.body.diff!.counts).toEqual({ added: 25, removed: 0, changed: 0 });
    expect(preview.body.totals).toEqual({ before: 0, after: 25 });

    const applied = await call<ImportApplied>('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify(v01),
    });
    expect(applied.status).toBe(200);
    expect(applied.body.backup).toBeNull();
    expect(applied.body.pack.state).toEqual({ enabled: true, highlight: true });

    const state = JSON.parse(fs.readFileSync(path.join(packsDir, 'state.json'), 'utf8')) as Record<
      string,
      { enabled: boolean; highlight: boolean }
    >;
    expect(state['neuro-en']).toEqual({ enabled: true, highlight: true });

    const installed = await call<{ packs: { manifest: PackManifest; state: unknown }[] }>('/api/packs/installed');
    expect(installed.body.packs).toHaveLength(1);
    expect(installed.body.packs[0].manifest.entry_count).toBe(25);
    expect(installed.body.packs[0].manifest.sha256).toBe(v01.manifest.sha256);
  });
});
