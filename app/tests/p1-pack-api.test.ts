import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../server/index';
import type { Entry, IndexShardDoc, SearchIndexMeta } from '../src/types';

let server: Awaited<ReturnType<typeof startServer>>;
let base: string;

beforeAll(async () => {
  server = await startServer(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('GET /api/index', () => {
  it('返回词库信息与分片清单，不含索引行', async () => {
    const res = await fetch(`${base}/api/index`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as SearchIndexMeta & { entries?: unknown };
    expect(meta.version).toBe(1);
    expect(meta.packs.map((p) => p.id).sort()).toEqual(['ecdict-50k', 'neuro-en']);
    expect(meta.shards.length).toBeGreaterThan(0);
    expect(meta.entries).toBeUndefined();
  });
});

describe('GET /api/index/:key', () => {
  it('返回分片行', async () => {
    const res = await fetch(`${base}/api/index/b`);
    expect(res.status).toBe(200);
    const shard = (await res.json()) as IndexShardDoc;
    expect(shard.key).toBe('b');
    expect(shard.rows.length).toBeGreaterThan(0);
    expect(shard.rows[0]).toHaveProperty('n');
  });

  it('非法分片键返回 400，不会读到分片目录以外的文件', async () => {
    for (const key of ['A', 'a%2Fb', '..%2F..%2Fstate', 'b.json']) {
      const res = await fetch(`${base}/api/index/${key}`);
      expect(res.status).toBe(400);
    }
  });

  it('不存在的分片返回 404', async () => {
    const res = await fetch(`${base}/api/index/9`);
    expect(res.status).toBe(404);
  });
});

describe('GET /api/entries/:id', () => {
  it('返回完整词条', async () => {
    const res = await fetch(`${base}/api/entries/${encodeURIComponent('neuro-en:brain-computer-interface')}`);
    expect(res.status).toBe(200);
    const entry = (await res.json()) as Entry;
    expect(entry.term).toBe('brain computer interface');
    expect(entry.definitions.length).toBeGreaterThan(0);
    expect(entry.related).toContain('electroencephalography');
  });

  it('不存在的词条返回 404', async () => {
    const res = await fetch(`${base}/api/entries/${encodeURIComponent('neuro-en:nope')}`);
    expect(res.status).toBe(404);
  });

  it('不存在的词库返回 404', () => {
    return fetch(`${base}/api/entries/${encodeURIComponent('no-such-pack:x')}`).then((res) => {
      expect(res.status).toBe(404);
    });
  });

  it('非法 id 返回 400', async () => {
    for (const id of ['nocolon', ':leading', 'bad pack:x']) {
      const res = await fetch(`${base}/api/entries/${encodeURIComponent(id)}`);
      expect(res.status).toBe(400);
    }
  });
});
