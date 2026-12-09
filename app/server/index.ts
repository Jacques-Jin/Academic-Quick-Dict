import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { Server } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  APP_ROOT,
  CACHE_DIR,
  DEFAULT_CORPUS_ROOT,
  FEEDBACK_DIR,
  PACKS_DIR,
  PORT,
  TLS_DIR,
  USERDATA_DIR,
} from './config';
import { createScanDb, type ScanDb } from './db/scanDb';
import { createUserDb, type UserDb } from './db/userDb';
import { createFileRouter } from './routes/file';
import { createFeedbackRouter } from './routes/feedback';
import { healthRouter } from './routes/health';
import { createPacksRouter } from './routes/packs';
import { createPacksAdminRouter } from './routes/packsAdmin';
import { createScanRouter, type ScanRouterOptions } from './routes/scan';
import { createSettingsRouter } from './routes/settings';
import { createUserdataRouter } from './routes/userdata';
import { parseRootsSetting } from '../src/lib/scanRoots';

export interface AppOptions {
  /** 直接给一个已打开的库；不给就按 userdataDir（或默认目录）新建 */
  userDb?: UserDb;
  userdataDir?: string;
  scanDb?: ScanDb;
  cacheDir?: string;
  corpusRoot?: string;
  packsDir?: string;
  feedbackDir?: string;
  /** OCR 资产目录；默认 app/public/ocr */
  ocrDir?: string;
  /** 统计命中文献数用的词表；不给就按已启用的学术词库取 */
  scanTerms?: string[];
  /** 监听地址；默认只听本机，平板访问要 0.0.0.0 */
  host?: string;
  /** 给了就走 HTTPS；键与证书内容由调用方读好 */
  tls?: { key: string; cert: string };
}

/** 阅读器能读哪些目录：设置里的语料根目录列表，没设就用默认语料目录 */
function configuredRoots(userDb: UserDb, fallback: string): string[] {
  const roots = parseRootsSetting(userDb.getSetting('scan_roots') ?? undefined, userDb.getSetting('scan_root') ?? undefined);
  return roots.length > 0 ? roots : [fallback];
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.use(express.json({ limit: '64mb' }));

  const userDb = options.userDb ?? createUserDb(options.userdataDir ?? USERDATA_DIR);
  app.locals.userDb = userDb;

  const packsDir = options.packsDir ?? PACKS_DIR;
  const feedbackDir = options.feedbackDir ?? FEEDBACK_DIR;
  const cacheDir = options.cacheDir ?? CACHE_DIR;
  const corpusRoot = options.corpusRoot ?? DEFAULT_CORPUS_ROOT;

  // 扫描库按需打开：只有真的访问出处接口时才建文件
  let scanDbInstance: ScanDb | null = options.scanDb ?? null;
  const getScanDb = (): ScanDb => (scanDbInstance ??= createScanDb(cacheDir));

  const scanOptions: ScanRouterOptions = { root: corpusRoot, terms: options.scanTerms };
  const scan = createScanRouter(getScanDb, scanOptions);

  app.use('/api', healthRouter);
  app.use('/api', createPacksRouter(packsDir));
  app.use('/api', createPacksAdminRouter(packsDir));
  app.use('/api', createUserdataRouter(userDb, options.userdataDir ?? USERDATA_DIR, packsDir));
  app.use('/api', createFeedbackRouter(feedbackDir));
  app.use('/api', scan.router);
  app.use(
    '/api',
    createSettingsRouter({
      cacheDir,
      ocrDir: options.ocrDir,
      clearScanCache: () => getScanDb().clear(),
      isScanRunning: scan.isRunning,
    }),
  );
  app.use('/api', createFileRouter(() => configuredRoots(userDb, corpusRoot)));

  const dist = path.join(APP_ROOT, 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  return app;
}

export function startServer(port = PORT, options: AppOptions = {}): Promise<Server> {
  const app = createApp(options);
  const host = options.host ?? '127.0.0.1';
  return new Promise((resolve) => {
    const server = options.tls ? https.createServer(options.tls, app) : http.createServer(app);
    server.listen(port, host, () => resolve(server));
  });
}

export interface CliOptions {
  https: boolean;
  host: string;
}

/** `--https` 与 `--host <地址>`；其余参数忽略 */
export function parseCliArgs(argv: string[]): CliOptions {
  const at = argv.indexOf('--host');
  const host = at >= 0 && argv[at + 1] ? argv[at + 1] : '127.0.0.1';
  return { https: argv.includes('--https'), host };
}

/** 读 `userdata/tls/` 下的服务器证书；缺文件时提示先生成 */
export function readTls(dir = TLS_DIR): { key: string; cert: string } {
  const key = path.join(dir, 'server.key');
  const cert = path.join(dir, 'server.crt');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    throw new Error(`缺少证书 ${cert}，先运行 node scripts/gen-cert.mjs`);
  }
  return { key: fs.readFileSync(key, 'utf8'), cert: fs.readFileSync(cert, 'utf8') };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  startServer(PORT, { host: cli.host, tls: cli.https ? readTls() : undefined }).then(() => {
    const scheme = cli.https ? 'https' : 'http';
    console.log(`[quickdict] 服务已启动 ${scheme}://${cli.host}:${PORT}`);
  });
}
