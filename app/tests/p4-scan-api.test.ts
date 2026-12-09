import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScanDb, type ScanDb } from '../server/db/scanDb';
import { createUserDb, type UserDb } from '../server/db/userDb';
import { startServer } from '../server/index';
import type {
  ScanDoneEvent,
  ScanHitsResult,
  ScanMeta,
  ScanProgressEvent,
} from '../src/types';
import { makePdf } from './helpers/pdf';
import { makeTempDir, removeDir } from './helpers/temp';

const TERMS = ['electrode', 'electroencephalography'];

/** 缓存与接口里的文档键：绝对路径、posix 分隔符 */
function posix(target: string): string {
  return target.split(path.sep).join('/');
}

interface SseEvent {
  event: string;
  data: unknown;
}

async function readSse(url: string, onEvent?: (event: SseEvent) => void): Promise<SseEvent[]> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`SSE 请求失败：${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const events: SseEvent[] = [];
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    for (let at = buffer.indexOf('\n\n'); at >= 0; at = buffer.indexOf('\n\n')) {
      const raw = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      const lines = raw.split('\n');
      const name = lines.find((line) => line.startsWith('event: '))?.slice(7) ?? 'message';
      const payload = lines.find((line) => line.startsWith('data: '))?.slice(6) ?? '';
      const parsed: SseEvent = { event: name, data: payload === '' ? null : JSON.parse(payload) };
      events.push(parsed);
      onEvent?.(parsed);
    }
  }
  return events;
}

const getJson = async <T>(url: string): Promise<{ status: number; body: T }> => {
  const res = await fetch(url);
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
};

describe('出处扫描接口', () => {
  let root: string;
  let outside: string;
  let cacheDir: string;
  let userDir: string;
  let userDb: UserDb;
  let scanDb: ScanDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let base: string;

  const docOf = (rel: string): string => `${posix(root)}/${rel}`;

  beforeAll(async () => {
    root = makeTempDir('scan-api-corpus');
    outside = makeTempDir('scan-api-outside');
    cacheDir = makeTempDir('scan-api-cache');
    userDir = makeTempDir('scan-api-user');

    fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(root, 'a.pdf'), makePdf('The electrode impedance was measured.'));
    fs.writeFileSync(path.join(root, 'sub', 'b.pdf'), makePdf('Electroencephalography signals were recorded.'));
    fs.writeFileSync(path.join(root, 'blank.pdf'), makePdf(''));
    fs.writeFileSync(path.join(root, 'broken.pdf'), Buffer.from('not a pdf'));
    fs.writeFileSync(path.join(root, 'notes.md'), '# 笔记\n\nThe electrode is dry.\n');
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'top secret');

    userDb = createUserDb(userDir);
    scanDb = createScanDb(cacheDir);
    server = await startServer(0, {
      userDb,
      userdataDir: userDir,
      scanDb,
      cacheDir,
      corpusRoot: root,
      scanTerms: TERMS,
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    userDb.close();
    scanDb.close();
    removeDir(root);
    removeDir(outside);
    removeDir(cacheDir);
    removeDir(userDir);
  });

  it('未扫描时给出语料摘要与待扫描数量', async () => {
    const { status, body } = await getJson<ScanMeta>(`${base}/api/scan/meta`);
    expect(status).toBe(200);
    expect(body.roots).toEqual([posix(root)]);
    expect(body.corpus).toEqual({ pdfs: 4, mds: 1, bytes: expect.any(Number) });
    expect(body.cachedAt).toBeNull();
    expect(body.stats).toBeNull();
    expect(body.pending).toEqual({ added: 5, changed: 0, removed: 0 });
    expect(body.running).toBe(false);
  });

  it('SSE 推送单调进度并以 done 收尾', async () => {
    const events = await readSse(`${base}/api/scan/stream?incremental=false`);
    const progress = events.filter((event) => event.event === 'progress').map((event) => event.data as ScanProgressEvent);
    const done = events.at(-1);

    expect(progress).toHaveLength(5);
    expect(progress.map((item) => item.done)).toEqual([1, 2, 3, 4, 5]);
    expect(progress.at(-1)?.percent).toBe(100);
    expect(done?.event).toBe('done');

    const result = done?.data as ScanDoneEvent;
    expect(result.cancelled).toBe(false);
    expect(result.stats).toMatchObject({ scanned: 5, docs_hit: 3, skipped_no_text: 1, failed: 1 });
    expect(result.failures.map((failure) => failure.path)).toEqual([docOf('broken.pdf')]);

    const meta = await getJson<ScanMeta>(`${base}/api/scan/meta`);
    expect(meta.body.cachedAt).not.toBeNull();
    expect(meta.body.stats?.scanned).toBe(5);
    expect(meta.body.pending).toEqual({ added: 0, changed: 0, removed: 0 });
  });

  it('同一词二次查询走缓存且不超过 300 ms', async () => {
    const first = await getJson<ScanHitsResult>(`${base}/api/scan/hits?term=electrode`);
    expect(first.status).toBe(200);
    expect(first.body.total).toBeGreaterThanOrEqual(2);
    expect(first.body.cachedAt).not.toBeNull();
    expect(first.body.hits.map((hit) => hit.doc).sort()).toEqual([docOf('a.pdf'), docOf('notes.md')].sort());
    expect(first.body.elapsedMs).toBeLessThanOrEqual(300);

    const startedAt = performance.now();
    const second = await getJson<ScanHitsResult>(`${base}/api/scan/hits?term=electrode`);
    const roundTrip = performance.now() - startedAt;
    console.log(`[A13] 二次查询 ${second.body.elapsedMs} ms（含往返 ${roundTrip.toFixed(0)} ms）`);

    expect(second.body.total).toBe(first.body.total);
    expect(second.body.elapsedMs).toBeLessThanOrEqual(300);
    expect(roundTrip).toBeLessThanOrEqual(300);
  });

  it('空查询词返回 400', async () => {
    const { status, body } = await getJson<{ error: string }>(`${base}/api/scan/hits?term=`);
    expect(status).toBe(400);
    expect(body.error).toBe('bad_term');
  });

  it('取消后扫描停止并以 cancelled 收尾', async () => {
    const events = await readSse(`${base}/api/scan/stream?incremental=false`, (event) => {
      if (event.event === 'progress') void fetch(`${base}/api/scan/cancel`, { method: 'POST' });
    });

    expect(events.at(-1)?.event).toBe('cancelled');
    const result = events.at(-1)?.data as ScanDoneEvent;
    expect(result.cancelled).toBe(true);
    expect(events.filter((event) => event.event === 'progress').length).toBeLessThan(5);

    const meta = await getJson<ScanMeta>(`${base}/api/scan/meta`);
    expect(meta.body.running).toBe(false);
  });

  it('已有扫描在进行时第二个流返回 409', async () => {
    const first = await fetch(`${base}/api/scan/stream?incremental=false`);
    const reader = first.body!.getReader();
    await reader.read();

    const second = await fetch(`${base}/api/scan/stream`);
    expect(second.status).toBe(409);
    await second.text();

    await fetch(`${base}/api/scan/cancel`, { method: 'POST' });
    for (;;) {
      const { done } = await reader.read();
      if (done) break;
    }
  });

  it('新增一篇 PDF 后提示增量扫描', async () => {
    // 前面的取消用例会留下半截缓存，先补一次完整扫描作为基线
    await readSse(`${base}/api/scan/stream?incremental=false`);

    fs.writeFileSync(path.join(root, 'c.pdf'), makePdf('Another electrode paper.'));
    const meta = await getJson<ScanMeta>(`${base}/api/scan/meta`);
    expect(meta.body.pending.added).toBe(1);

    const events = await readSse(`${base}/api/scan/stream`);
    const result = events.at(-1)?.data as ScanDoneEvent;
    expect(result.cancelled).toBe(false);
    expect(result.extracted).toBeGreaterThanOrEqual(1);

    const after = await getJson<ScanMeta>(`${base}/api/scan/meta`);
    expect(after.body.pending).toEqual({ added: 0, changed: 0, removed: 0 });
  });
});

describe('多语料根目录', () => {
  let first: string;
  let second: string;
  let outside: string;
  let cacheDir: string;
  let userDir: string;
  let userDb: UserDb;
  let scanDb: ScanDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let base: string;

  const bothRoots = (): string =>
    `root=${encodeURIComponent(first)}&root=${encodeURIComponent(second)}`;

  beforeAll(async () => {
    first = makeTempDir('multi-root-a');
    second = makeTempDir('multi-root-b');
    outside = makeTempDir('multi-root-outside');
    cacheDir = makeTempDir('multi-root-cache');
    userDir = makeTempDir('multi-root-user');

    fs.mkdirSync(path.join(first, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(first, 'a.pdf'), makePdf('The electrode impedance was measured.'));
    fs.writeFileSync(path.join(first, 'sub', 'b.pdf'), makePdf('Electrodes were dry during the whole recording session.'));
    fs.writeFileSync(path.join(second, 'c.pdf'), makePdf('Another electrode paper.'));
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'top secret');

    userDb = createUserDb(userDir);
    scanDb = createScanDb(cacheDir);
    server = await startServer(0, {
      userDb,
      userdataDir: userDir,
      scanDb,
      cacheDir,
      corpusRoot: first,
      scanTerms: TERMS,
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    userDb.close();
    scanDb.close();
    removeDir(first);
    removeDir(second);
    removeDir(outside);
    removeDir(cacheDir);
    removeDir(userDir);
  });

  it('统计与扫描覆盖两个根目录，出处按绝对路径区分', async () => {
    const meta = await getJson<ScanMeta>(`${base}/api/scan/meta?${bothRoots()}`);
    expect(meta.body.roots).toEqual([posix(first), posix(second)]);
    expect(meta.body.corpus.pdfs).toBe(3);

    const events = await readSse(`${base}/api/scan/stream?${bothRoots()}&incremental=false`);
    const done = events.at(-1)?.data as ScanDoneEvent;
    expect(done.stats.scanned).toBe(3);

    const hits = await getJson<ScanHitsResult>(`${base}/api/scan/hits?term=electrode`);
    expect(hits.body.hits.map((hit) => hit.doc).sort()).toEqual(
      [
        `${posix(first)}/a.pdf`,
        `${posix(first)}/sub/b.pdf`,
        `${posix(second)}/c.pdf`,
      ].sort(),
    );
  });

  it('被包含的根目录只算一次', async () => {
    const query = `root=${encodeURIComponent(first)}&root=${encodeURIComponent(path.join(first, 'sub'))}`;
    const meta = await getJson<ScanMeta>(`${base}/api/scan/meta?${query}`);
    expect(meta.body.roots).toEqual([posix(first)]);
    expect(meta.body.corpus.pdfs).toBe(2);
  });

  it('阅读器只放行设置里列出的根目录', async () => {
    const target = `${posix(second)}/c.pdf`;

    const before = await fetch(`${base}/api/file?path=${encodeURIComponent(target)}`);
    expect(before.status).toBe(403);
    await before.text();

    userDb.setSetting('scan_roots', JSON.stringify([first, second]));

    const after = await fetch(`${base}/api/file?path=${encodeURIComponent(target)}`);
    expect(after.status).toBe(200);
    expect((await after.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const secret = await fetch(`${base}/api/file?path=${encodeURIComponent(`${posix(outside)}/secret.txt`)}`);
    expect(secret.status).toBe(403);
    await secret.text();
  });
});

describe('语料文件读取', () => {
  let root: string;
  let outside: string;
  let cacheDir: string;
  let userDir: string;
  let userDb: UserDb;
  let scanDb: ScanDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let base: string;
  let pdfSize: number;

  const docOf = (rel: string): string => `${posix(root)}/${rel}`;
  const fileUrl = (target: string): string => `${base}/api/file?path=${encodeURIComponent(target)}`;

  beforeAll(async () => {
    root = makeTempDir('file-route-corpus');
    outside = makeTempDir('file-route-outside');
    cacheDir = makeTempDir('file-route-cache');
    userDir = makeTempDir('file-route-user');

    const pdf = makePdf('The electrode impedance was measured.');
    fs.writeFileSync(path.join(root, 'a.pdf'), pdf);
    fs.writeFileSync(path.join(root, 'notes.md'), '# 笔记\n');
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'top secret');
    pdfSize = pdf.length;

    userDb = createUserDb(userDir);
    scanDb = createScanDb(cacheDir);
    server = await startServer(0, {
      userDb,
      userdataDir: userDir,
      scanDb,
      cacheDir,
      corpusRoot: root,
      scanTerms: TERMS,
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    userDb.close();
    scanDb.close();
    removeDir(root);
    removeDir(outside);
    removeDir(cacheDir);
    removeDir(userDir);
  });

  it('整文件返回并带 accept-ranges', async () => {
    const res = await fetch(fileUrl(docOf('a.pdf')));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(Number(res.headers.get('content-length'))).toBe(pdfSize);
    expect((await res.arrayBuffer()).byteLength).toBe(pdfSize);
  });

  it('PDF 响应不会被下载工具当成 PDF 下载', async () => {
    // IDM 先看 Content-Disposition 的文件名，再看 URL 路径末尾，最后才按 MIME 猜扩展名
    const res = await fetch(fileUrl(docOf('a.pdf')));
    const type = res.headers.get('content-type') ?? '';
    expect(type).not.toContain('pdf');
    expect(res.headers.get('content-disposition')).toBeNull();
    expect(new URL(res.url).pathname).not.toMatch(/\.[A-Za-z0-9]+$/);
    expect((await res.arrayBuffer()).byteLength).toBe(pdfSize);
  });

  it('Range 请求返回 206 与对应片段', async () => {
    const res = await fetch(fileUrl(docOf('a.pdf')), { headers: { range: 'bytes=0-9' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 0-9/${pdfSize}`);
    expect((await res.arrayBuffer()).byteLength).toBe(10);

    const open = await fetch(fileUrl(docOf('a.pdf')), { headers: { range: 'bytes=5-' } });
    expect(open.status).toBe(206);
    expect((await open.arrayBuffer()).byteLength).toBe(pdfSize - 5);
  });

  it('越界与非法 Range 返回 416', async () => {
    const beyond = await fetch(fileUrl(docOf('a.pdf')), { headers: { range: `bytes=${pdfSize + 10}-` } });
    expect(beyond.status).toBe(416);
    expect(beyond.headers.get('content-range')).toBe(`bytes */${pdfSize}`);

    const invalid = await fetch(fileUrl(docOf('a.pdf')), { headers: { range: 'bytes=abc' } });
    expect(invalid.status).toBe(416);
  });

  it('Markdown 按文本返回', async () => {
    const res = await fetch(fileUrl(docOf('notes.md')));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(await res.text()).toContain('# 笔记');
  });

  it('拒绝语料根之外的文件，缺失文件返回 404', async () => {
    const absolute = await fetch(fileUrl(`${posix(outside)}/secret.txt`));
    expect(absolute.status).toBe(403);

    const traversal = await fetch(fileUrl(`${posix(root)}/../${path.basename(outside)}/secret.txt`));
    expect(traversal.status).toBe(403);

    const missing = await fetch(fileUrl(docOf('missing.pdf')));
    expect(missing.status).toBe(404);

    const empty = await fetch(`${base}/api/file`);
    expect(empty.status).toBe(400);
  });

  it('旧缓存里的相对路径按当前根目录解析', async () => {
    const res = await fetch(fileUrl('a.pdf'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect((await res.arrayBuffer()).byteLength).toBe(pdfSize);
  });

  it('相对路径不能越出根目录，缺失文件返回 404', async () => {
    const traversal = await fetch(fileUrl(`../${path.basename(outside)}/secret.txt`));
    expect(traversal.status).toBe(403);
    await traversal.text();

    const missing = await fetch(fileUrl('missing.pdf'));
    expect(missing.status).toBe(404);
    await missing.text();
  });

  it('多个根目录下都有同一相对路径时不猜，提示重新扫描', async () => {
    const extra = makeTempDir('file-extra-root');
    try {
      fs.writeFileSync(path.join(extra, 'a.pdf'), makePdf('A different electrode paper.'));
      userDb.setSetting('scan_roots', JSON.stringify([root, extra]));

      const { status, body } = await getJson<{ error: string; message: string }>(fileUrl('a.pdf'));
      expect(status).toBe(400);
      expect(body.error).toBe('ambiguous_path');
      expect(body.message).toContain('重新扫描');
    } finally {
      userDb.setSetting('scan_roots', '[]');
      removeDir(extra);
    }
  });
});
