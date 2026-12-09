import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_ROOT = path.resolve(APP_ROOT, '..');

export const PACKS_DIR = path.join(DATA_ROOT, 'packs');
export const USERDATA_DIR = path.join(DATA_ROOT, 'userdata');
export const CACHE_DIR = path.join(DATA_ROOT, 'cache');
export const FEEDBACK_DIR = path.join(DATA_ROOT, 'feedback');
export const DOCS_DIR = path.join(DATA_ROOT, 'docs');
export const TLS_DIR = path.join(USERDATA_DIR, 'tls');

export const DEFAULT_CORPUS_ROOT = path.resolve(DATA_ROOT, '../../02-文献');

export const PORT = Number(process.env.PORT ?? 8765);
export const APP_VERSION = '0.1.0';
