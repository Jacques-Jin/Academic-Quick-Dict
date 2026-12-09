import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createScanDb, type ScanDb } from '../server/db/scanDb';
import { cachedAt, queryTerm } from '../server/services/scan/cache';
import { listCorpusFiles, pendingChanges, scanCorpus, type ScanProgress } from '../server/services/scan/scanner';
import { makePdf } from './helpers/pdf';
import { makeTempDir, removeDir } from './helpers/temp';

const TERMS = ['electrode', 'electroencephalography'];

function buildCorpus(root: string): void {
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(root, 'a.pdf'), makePdf('The electrode impedance was measured. It is low.'));
  fs.writeFileSync(
    path.join(root, 'sub', 'b.pdf'),
    makePdf('Electroencephalography signals were recorded. Electrodes were dry.'),
  );
  fs.writeFileSync(path.join(root, 'blank.pdf'), makePdf(''));
  fs.writeFileSync(path.join(root, 'broken.pdf'), Buffer.from('this is not a pdf'));
  fs.writeFileSync(path.join(root, 'notes.md'), '# 笔记\n\nThe electrode is dry.\n');
}

describe('语料扫描', () => {
  let root: string;
  let cacheDir: string;
  let db: ScanDb;

  /** 缓存里的文档键：绝对路径、posix 分隔符 */
  const docOf = (rel: string): string => `${root.split(path.sep).join('/')}/${rel}`;

  beforeEach(() => {
    root = makeTempDir('scan-corpus');
    cacheDir = makeTempDir('scan-cache');
    buildCorpus(root);
    db = createScanDb(cacheDir);
  });

  afterEach(() => {
    db.close();
    removeDir(root);
    removeDir(cacheDir);
  });

  const scan = (includeMd = true, incremental = true) => {
    const events: ScanProgress[] = [];
    const controller = new AbortController();
    return {
      events,
      controller,
      run: () =>
        scanCorpus(
          db,
          { roots: [root], includeMd, incremental },
          (progress) => events.push(progress),
          controller.signal,
          { terms: TERMS },
        ),
    };
  };

  it('全量扫描给出五项统计与单调进度', async () => {
    const { events, run } = scan(true, false);
    const result = await run();

    expect(result.cancelled).toBe(false);
    expect(result.stats.scanned).toBe(5);
    expect(result.stats.docs_hit).toBe(3);
    expect(result.stats.skipped_no_text).toBe(1);
    expect(result.stats.failed).toBe(1);
    expect(result.stats.duration_ms).toBeGreaterThanOrEqual(0);
    expect(result.extracted).toBe(5);
    expect(result.reused).toBe(0);

    expect(events).toHaveLength(5);
    expect(events.map((event) => event.done)).toEqual([1, 2, 3, 4, 5]);
    expect(events[events.length - 1].percent).toBe(100);
    for (let i = 1; i < events.length; i += 1) {
      expect(events[i].done).toBeGreaterThan(events[i - 1].done);
      expect(events[i].percent).toBeGreaterThanOrEqual(events[i - 1].percent);
    }

    const statuses = Object.fromEntries(db.listDocs().map((doc) => [doc.path, doc.status]));
    expect(statuses).toEqual({
      [docOf('a.pdf')]: 'ok',
      [docOf('blank.pdf')]: 'skipped',
      [docOf('broken.pdf')]: 'failed',
      [docOf('notes.md')]: 'ok',
      [docOf('sub/b.pdf')]: 'ok',
    });
    expect(result.failures.map((failure) => failure.path)).toEqual([docOf('broken.pdf')]);
    expect(cachedAt(db)).not.toBeNull();
  });

  it('缓存命中直接复用，解析失败的文档下次重试', async () => {
    await scan(true, false).run();
    const second = await scan(true, true).run();

    expect(second.extracted).toBe(1);
    expect(second.reused).toBe(4);
    expect(second.stats.scanned).toBe(5);
  });

  it('文件改动后只重新解析这一篇', async () => {
    await scan(true, false).run();
    const file = path.join(root, 'a.pdf');
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(file, later, later);

    expect(pendingChanges(db, listCorpusFiles([root], true))).toEqual({ added: 0, changed: 1, removed: 0 });

    const result = await scan(true, true).run();
    expect(result.extracted).toBe(2);
    expect(result.reused).toBe(3);
  });

  it('新增与删除的文件体现在增量提示里，扫描后同步缓存', async () => {
    await scan(true, false).run();

    fs.writeFileSync(path.join(root, 'c.pdf'), makePdf('A new electrode paper.'));
    fs.rmSync(path.join(root, 'blank.pdf'));

    expect(pendingChanges(db, listCorpusFiles([root], true))).toEqual({ added: 1, changed: 0, removed: 1 });

    const result = await scan(true, true).run();
    expect(result.stats.scanned).toBe(5);
    expect(db.listDocs().map((doc) => doc.path).sort()).toEqual(
      ['a.pdf', 'broken.pdf', 'c.pdf', 'notes.md', 'sub/b.pdf'].map(docOf).sort(),
    );
    expect(pendingChanges(db, listCorpusFiles([root], true))).toEqual({ added: 0, changed: 0, removed: 0 });
  });

  it('取消后已完成文档的缓存保留，再次扫描走增量续扫', async () => {
    const controller = new AbortController();
    const events: ScanProgress[] = [];
    const result = await scanCorpus(
      db,
      { roots: [root], includeMd: true, incremental: false },
      (progress) => {
        events.push(progress);
        if (events.length === 2) controller.abort();
      },
      controller.signal,
      { terms: TERMS },
    );

    expect(result.cancelled).toBe(true);
    expect(events).toHaveLength(2);
    const cached = db.listDocs();
    expect(cached.map((doc) => doc.path)).toEqual([docOf('a.pdf'), docOf('blank.pdf')]);

    const resumed = await scan(true, true).run();
    expect(resumed.cancelled).toBe(false);
    expect(resumed.reused).toBe(2);
    expect(resumed.stats.scanned).toBe(5);
  });

  it('关掉 .md 开关后扫描数不含 Markdown', async () => {
    const result = await scan(false, false).run();
    expect(result.stats.scanned).toBe(4);
    expect(db.listDocs().some((doc) => doc.path.endsWith('.md'))).toBe(false);
  });

  it('重扫会清空缓存并全量重新解析', async () => {
    await scan(true, false).run();
    const result = await scan(true, false).run();
    expect(result.extracted).toBe(5);
    expect(result.reused).toBe(0);
  });

  it('出处查询按词边界命中并给出原文偏移', async () => {
    await scan(true, false).run();

    const { hits, total } = queryTerm(db, 'electrode');
    expect(total).toBeGreaterThanOrEqual(2);
    const docs = new Set(hits.map((hit) => hit.doc));
    expect(docs.has(docOf('a.pdf'))).toBe(true);
    expect(docs.has(docOf('notes.md'))).toBe(true);

    const first = hits.find((hit) => hit.doc === docOf('a.pdf'))!;
    expect(first.page).toBe(1);
    expect(first.sentence.slice(first.offset, first.offset + 'electrode'.length)).toBe('electrode');

    expect(queryTerm(db, 'quantum').total).toBe(0);
    expect(queryTerm(db, '   ').total).toBe(0);
  });

  it('复数与大小写差异不影响出处命中', async () => {
    await scan(true, false).run();
    expect(queryTerm(db, 'Electrode').total).toBe(queryTerm(db, 'electrode').total);
    expect(queryTerm(db, 'electrode').hits.some((hit) => hit.doc === docOf('sub/b.pdf'))).toBe(true);
  });
});

describe('多个语料根目录', () => {
  let first: string;
  let second: string;
  let cacheDir: string;
  let db: ScanDb;

  const docOf = (root: string, rel: string): string => `${root.split(path.sep).join('/')}/${rel}`;

  beforeEach(() => {
    first = makeTempDir('scan-multi-a');
    second = makeTempDir('scan-multi-b');
    cacheDir = makeTempDir('scan-multi-cache');
    fs.mkdirSync(path.join(first, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(first, 'a.pdf'), makePdf('The electrode impedance was measured.'));
    fs.writeFileSync(path.join(first, 'sub', 'b.pdf'), makePdf('Electrodes were dry during the whole recording session.'));
    fs.writeFileSync(path.join(second, 'c.pdf'), makePdf('Another electrode paper.'));
    db = createScanDb(cacheDir);
  });

  afterEach(() => {
    db.close();
    removeDir(first);
    removeDir(second);
    removeDir(cacheDir);
  });

  it('两个根目录的文献一起扫描，文档键是绝对路径', async () => {
    const result = await scanCorpus(
      db,
      { roots: [first, second], includeMd: true, incremental: false },
      () => undefined,
      new AbortController().signal,
      { terms: TERMS },
    );

    expect(result.stats.scanned).toBe(3);
    expect(db.listDocs().map((doc) => doc.path).sort()).toEqual(
      [docOf(first, 'a.pdf'), docOf(first, 'sub/b.pdf'), docOf(second, 'c.pdf')].sort(),
    );
    expect(queryTerm(db, 'electrode').hits.map((hit) => hit.doc).sort()).toEqual(
      [docOf(first, 'a.pdf'), docOf(first, 'sub/b.pdf'), docOf(second, 'c.pdf')].sort(),
    );
  });

  it('根目录互相包含时同一篇文献只算一次', () => {
    const files = listCorpusFiles([first, path.join(first, 'sub')], true);
    expect(files.map((file) => file.path)).toEqual([docOf(first, 'a.pdf'), docOf(first, 'sub/b.pdf')]);
  });

  it('不存在的根目录被跳过，其余照常列出', () => {
    const files = listCorpusFiles([path.join(first, 'missing'), second], true);
    expect(files.map((file) => file.path)).toEqual([docOf(second, 'c.pdf')]);
  });
});
