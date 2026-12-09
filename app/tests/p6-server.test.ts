import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_ROOT } from '../server/config';
import { createUserDb, type UserDb } from '../server/db/userDb';
import { parseCliArgs, readTls, startServer } from '../server/index';
import type { Entry } from '../src/types';
import { makeTempDir, removeDir } from './helpers/temp';

const FIXTURES = path.join(APP_ROOT, 'tests', 'fixtures', 'packs');

function fixture(name: string): { manifest: unknown; entries: Entry[] } {
  const dir = path.join(FIXTURES, name);
  return {
    manifest: JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as unknown,
    entries: JSON.parse(fs.readFileSync(path.join(dir, 'entries.json'), 'utf8')) as Entry[],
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

describe('批量词条接口（离线预取用）', () => {
  let packsDir: string;
  let userDir: string;
  let db: UserDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof makeClient>;

  beforeAll(async () => {
    packsDir = makeTempDir('p6-entries');
    userDir = makeTempDir('p6-entries-user');
    db = createUserDb(userDir);
    server = await startServer(0, { userDb: db, userdataDir: userDir, packsDir });
    call = makeClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);

    const v01 = fixture('neuro-en-v0.1');
    const applied = await call('/api/packs/import/apply', {
      method: 'POST',
      body: JSON.stringify(v01),
    });
    expect(applied.status).toBe(200);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    removeDir(packsDir);
    removeDir(userDir);
  });

  it('指定词库时返回该包全部词条', async () => {
    const res = await call<{ entries: Entry[] }>('/api/entries?pack=neuro-en');
    expect(res.status).toBe(200);
    expect(res.body.entries).toHaveLength(25);
    expect(res.body.entries[0].id.startsWith('neuro-en:')).toBe(true);
  });

  it('不指定词库时只给启用中的词库', async () => {
    const all = await call<{ entries: Entry[] }>('/api/entries');
    expect(all.body.entries).toHaveLength(25);

    await call('/api/packs/neuro-en/state', {
      method: 'PATCH',
      body: JSON.stringify({ enabled: false }),
    });

    const off = await call<{ entries: Entry[] }>('/api/entries');
    expect(off.body.entries).toEqual([]);
  });

  it('词库 id 不合法返回 400，不存在的词库返回 404', async () => {
    expect((await call('/api/entries?pack=..%2Fevil')).status).toBe(400);
    expect((await call('/api/entries?pack=no-such-pack')).status).toBe(404);
  });
});

describe('启动参数与 HTTPS', () => {
  it('解析 --https 与 --host', () => {
    expect(parseCliArgs([])).toEqual({ https: false, host: '127.0.0.1' });
    expect(parseCliArgs(['--https'])).toEqual({ https: true, host: '127.0.0.1' });
    expect(parseCliArgs(['--https', '--host', '0.0.0.0'])).toEqual({ https: true, host: '0.0.0.0' });
  });

  it('缺证书时提示先生成', () => {
    const empty = makeTempDir('p6-tls-missing');
    try {
      expect(() => readTls(empty)).toThrow(/gen-cert\.mjs/);
    } finally {
      removeDir(empty);
    }
  });

  it('用自签证书起 HTTPS 服务，平板走的就是这条链路', async () => {
    const tlsDir = makeTempDir('p6-tls');
    const userDir = makeTempDir('p6-tls-user');
    const packsDir = makeTempDir('p6-tls-packs');
    execFileSync('node', ['scripts/gen-cert.mjs', '--out', tlsDir], { cwd: APP_ROOT });

    for (const name of ['ca.crt', 'ca.key', 'server.crt', 'server.key']) {
      expect(fs.existsSync(path.join(tlsDir, name))).toBe(true);
    }
    const san = execFileSync('openssl', ['x509', '-in', path.join(tlsDir, 'server.crt'), '-noout', '-text'])
      .toString();
    expect(san).toContain('DNS:localhost');
    expect(san).toContain('IP Address:127.0.0.1');

    const tls = readTls(tlsDir);
    const db = createUserDb(userDir);
    const server = await startServer(0, { userDb: db, userdataDir: userDir, packsDir, tls });
    const port = (server.address() as AddressInfo).port;

    const body = await new Promise<string>((resolve, reject) => {
      const req = https.request(
        { host: '127.0.0.1', port, path: '/api/health', rejectUnauthorized: false },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => (text += chunk));
          res.on('end', () => resolve(text));
        },
      );
      req.on('error', reject);
      req.end();
    });

    expect(JSON.parse(body)).toMatchObject({ ok: true });

    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    removeDir(tlsDir);
    removeDir(userDir);
    removeDir(packsDir);
  });
});
