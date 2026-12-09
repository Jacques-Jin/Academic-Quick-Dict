import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { DEFAULT_CORPUS_ROOT } from '../config';

const RANGE_RE = /^bytes=(\d*)-(\d*)$/;

/**
 * PDF 不报 application/pdf：下载工具（IDM 等）按响应 MIME 把这个请求判成 PDF 下载，
 * 弹下载框并把请求劫走，阅读器就拿不到文件。pdf.js 只看字节，不看 content-type，
 * 而 text/plain 对应的扩展名不在 IDM 的监控列表里。
 */
function contentTypeOf(file: string): string {
  return file.toLowerCase().endsWith('.pdf') ? 'text/plain; charset=utf-8' : 'text/markdown; charset=utf-8';
}

function realPathOf(target: string): string {
  return fs.existsSync(target) ? fs.realpathSync(target) : path.resolve(target);
}

/** Windows 上路径不区分大小写，用户手填的根目录大小写常与真实路径不一致 */
function comparable(target: string): string {
  return process.platform === 'win32' ? target.toLowerCase() : target;
}

/** 盘符根目录（C:/）本身以分隔符结尾，不能再补一个 */
function belongsTo(target: string, root: string): boolean {
  const realTarget = comparable(realPathOf(target));
  const realRoot = comparable(realPathOf(root));
  if (realTarget === realRoot) return true;
  return realTarget.startsWith(realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep);
}

/**
 * 旧扫描缓存里存的是相对路径（现在存绝对路径）。按当前根目录列表逐个解析：
 * 只有一个根目录对应上才放行，多个根目录同时对应上时不猜，让用户重新扫描。
 */
function resolveLegacyPath(
  requested: string,
  roots: string[],
): { real: string } | { ambiguous: true } | { missing: true; escaped: boolean } {
  const hits = new Set<string>();
  let escaped = false;
  for (const root of roots) {
    const candidate = realPathOf(path.join(root, requested.split('/').join(path.sep)));
    if (!belongsTo(candidate, root)) {
      escaped = true;
      continue;
    }
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) hits.add(candidate);
  }
  if (hits.size > 1) return { ambiguous: true };
  if (hits.size === 0) return { missing: true, escaped };
  return { real: [...hits][0] };
}

/** 只读语料根目录列表里的文件；阅读器需要 Range 支持 */
export function createFileRouter(resolveRoots: () => string[] = () => [DEFAULT_CORPUS_ROOT]): Router {
  const router = Router();

  router.get('/file', (req, res) => {
    const requested = String(req.query.path ?? '');
    if (!requested) {
      res.status(400).json({ error: 'bad_path', message: '缺少 path 参数' });
      return;
    }
    const roots = resolveRoots();

    let real: string;
    if (path.isAbsolute(requested)) {
      real = realPathOf(requested);
      if (!roots.some((root) => belongsTo(real, root))) {
        res.status(403).json({ error: 'outside_root', message: '只能读取语料目录里的文件' });
        return;
      }
    } else {
      const legacy = resolveLegacyPath(requested, roots);
      if ('ambiguous' in legacy) {
        res.status(400).json({
          error: 'ambiguous_path',
          message: '多个语料根目录下都有这个相对路径，请重新扫描出处',
        });
        return;
      }
      if ('missing' in legacy) {
        if (legacy.escaped) {
          res.status(403).json({ error: 'outside_root', message: '只能读取语料目录里的文件' });
          return;
        }
        res.status(404).json({ error: 'not_found', message: '文件不存在，旧缓存请重新扫描出处' });
        return;
      }
      real = legacy.real;
    }

    if (!fs.existsSync(real) || !fs.statSync(real).isFile()) {
      res.status(404).json({ error: 'not_found', message: '文件不存在' });
      return;
    }

    const size = fs.statSync(real).size;
    const type = contentTypeOf(real);
    const range = req.headers.range;

    if (!range) {
      res.setHeader('accept-ranges', 'bytes');
      res.setHeader('content-type', type);
      res.setHeader('content-length', String(size));
      fs.createReadStream(real).pipe(res);
      return;
    }

    const match = RANGE_RE.exec(range);
    if (!match || (match[1] === '' && match[2] === '')) {
      res.status(416).setHeader('content-range', `bytes */${size}`).end();
      return;
    }

    let start = match[1] === '' ? size - Number(match[2]) : Number(match[1]);
    let end = match[1] !== '' && match[2] !== '' ? Number(match[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      res.status(416).setHeader('content-range', `bytes */${size}`).end();
      return;
    }

    res.status(206);
    res.setHeader('accept-ranges', 'bytes');
    res.setHeader('content-type', type);
    res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
    res.setHeader('content-length', String(end - start + 1));
    fs.createReadStream(real, { start, end }).pipe(res);
  });

  return router;
}
