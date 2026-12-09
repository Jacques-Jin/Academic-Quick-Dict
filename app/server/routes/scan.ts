import { Router } from 'express';
import { DEFAULT_CORPUS_ROOT } from '../config';
import type { ScanDb } from '../db/scanDb';
import { dropContainedRoots } from '../../src/lib/scanRoots';
import { cachedAt, queryTerm } from '../services/scan/cache';
import { listCorpusFiles, pendingChanges, scanCorpus } from '../services/scan/scanner';
import type { ScanHitsResult, ScanMeta, ScanStats } from '../../src/types';

export interface ScanRouterOptions {
  root?: string;
  /** 统计命中文献数用的词表来源；测试可换成固定词表 */
  terms?: string[];
}

export interface ScanRouter {
  router: Router;
  /** 是否有扫描在进行（设置页清缓存前要问一句） */
  isRunning(): boolean;
}

const DEFAULT_LIMIT = 500;

function readStats(db: ScanDb): ScanStats | null {
  const raw = db.getMeta('last_stats');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ScanStats;
  } catch {
    return null;
  }
}

export function createScanRouter(getDb: () => ScanDb, options: ScanRouterOptions = {}): ScanRouter {
  const router = Router();
  const defaultRoot = options.root ?? DEFAULT_CORPUS_ROOT;
  let current: AbortController | null = null;

  const resolveRoots = (raw: unknown): string[] => {
    const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    const roots = dropContainedRoots(list.filter((item): item is string => typeof item === 'string'));
    return roots.length > 0 ? roots : dropContainedRoots([defaultRoot]);
  };
  const resolveIncludeMd = (raw: unknown, fallback: boolean): boolean =>
    raw === undefined ? fallback : raw !== 'false';

  router.get('/scan/meta', (req, res) => {
    const db = getDb();
    const roots = resolveRoots(req.query.root);
    const includeMd = resolveIncludeMd(req.query.md, db.getMeta('include_md') !== 'false');
    const all = listCorpusFiles(roots, true);
    const files = includeMd ? all : all.filter((file) => file.kind === 'pdf');

    const meta: ScanMeta = {
      roots,
      includeMd,
      corpus: {
        pdfs: all.filter((file) => file.kind === 'pdf').length,
        mds: all.filter((file) => file.kind === 'md').length,
        bytes: all.reduce((sum, file) => sum + file.size, 0),
      },
      cachedAt: cachedAt(db),
      stats: readStats(db),
      pending: pendingChanges(db, files),
      running: current !== null,
    };
    res.json(meta);
  });

  router.get('/scan/hits', (req, res) => {
    const term = String(req.query.term ?? '').trim();
    if (!term) {
      res.status(400).json({ error: 'bad_term', message: '查询词不能为空' });
      return;
    }
    const rawLimit = Number(req.query.limit ?? DEFAULT_LIMIT);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 5000) : DEFAULT_LIMIT;

    const db = getDb();
    const startedAt = performance.now();
    const { hits, total } = queryTerm(db, term, limit);
    const result: ScanHitsResult = {
      term,
      cachedAt: cachedAt(db),
      total,
      hits,
      elapsedMs: Math.round(performance.now() - startedAt),
    };
    res.json(result);
  });

  router.get('/scan/stream', (req, res) => {
    if (current) {
      res.status(409).json({ error: 'scan_running', message: '已有扫描在进行' });
      return;
    }

    const roots = resolveRoots(req.query.root);
    const incremental = req.query.incremental !== 'false';
    const includeMd = resolveIncludeMd(req.query.md, true);

    res.setHeader('content-type', 'text/event-stream');
    res.setHeader('cache-control', 'no-cache');
    res.setHeader('connection', 'keep-alive');
    res.flushHeaders();

    const send = (event: string, data: unknown): void => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const controller = new AbortController();
    current = controller;
    const db = getDb();
    // 客户端断开即取消，已完成文档的缓存保留
    res.on('close', () => {
      if (current === controller) controller.abort();
    });

    scanCorpus(db, { roots, includeMd, incremental }, (progress) => send('progress', progress), controller.signal, {
      terms: options.terms,
    })
      .then((result) => send(result.cancelled ? 'cancelled' : 'done', result))
      .catch((error: unknown) => {
        send('error', { message: error instanceof Error ? error.message : '扫描失败' });
      })
      .finally(() => {
        if (current === controller) current = null;
        res.end();
      });
  });

  router.post('/scan/cancel', (_req, res) => {
    const running = current !== null;
    current?.abort();
    res.json({ ok: true, cancelled: running });
  });

  return { router, isRunning: () => current !== null };
}
