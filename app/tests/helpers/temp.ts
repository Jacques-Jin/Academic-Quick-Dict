import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '../../server/config';

/** 测试临时目录放在项目内（D 盘），用完即删 */
export function makeTempDir(prefix: string): string {
  const base = path.join(APP_ROOT, '.tmp-tests');
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, `${prefix}-`));
}

export function removeDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}
