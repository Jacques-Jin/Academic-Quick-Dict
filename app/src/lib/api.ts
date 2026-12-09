import type {
  CacheInfo,
  Entry,
  FeedbackAppended,
  FeedbackInput,
  FeedbackState,
  ImportApplied,
  ImportPreview,
  IndexShardDoc,
  InstalledPack,
  OcrAssets,
  PackImportInput,
  PackRemoval,
  PackState,
  ScanHitsResult,
  ScanMeta,
  SearchIndexMeta,
} from '../types';

export interface HealthInfo {
  ok: boolean;
  version: string;
  time: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** 服务端错误体里的 error 字段，如 hash_mismatch */
    readonly code?: string,
    /** 服务端错误体的其余内容，如 invalid_pack 的 errors 列表 */
    readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let baseUrl = '';

export function setApiBaseUrl(url: string): void {
  baseUrl = url.replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  return baseUrl;
}

/** 服务端错误体；不是 JSON 时为 null */
export async function readErrorBody(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const body = (await res.json()) as unknown;
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 服务端错误体里的中文说明；没有就退回状态码 */
export async function readErrorMessage(res: Response): Promise<string> {
  const body = await readErrorBody(res);
  if (typeof body?.message === 'string' && body.message !== '') return body.message;
  return `请求失败：${res.status}`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, init);
  if (!res.ok) {
    const body = await readErrorBody(res);
    const message =
      typeof body?.message === 'string' && body.message !== '' ? body.message : `请求失败：${res.status}`;
    throw new ApiError(message, res.status, typeof body?.error === 'string' ? body.error : undefined, body);
  }
  return (await res.json()) as T;
}

function json(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

export interface ScanQuery {
  /** 语料根目录列表；为空则用服务端默认目录 */
  roots?: string[];
  md?: boolean;
}

function scanParams(query: ScanQuery): URLSearchParams {
  const params = new URLSearchParams();
  for (const root of query.roots ?? []) if (root) params.append('root', root);
  if (query.md !== undefined) params.set('md', String(query.md));
  return params;
}

export const api = {
  health(): Promise<HealthInfo> {
    return request<HealthInfo>('/api/health');
  },
  searchIndex(): Promise<SearchIndexMeta> {
    return request<SearchIndexMeta>('/api/index');
  },
  searchShard(key: string): Promise<IndexShardDoc> {
    return request<IndexShardDoc>(`/api/index/${encodeURIComponent(key)}`);
  },
  async getEntry(id: string): Promise<Entry | null> {
    try {
      return await request<Entry>(`/api/entries/${encodeURIComponent(id)}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  },
  /** 批量取词条（离线预取用）；不给 pack 就取全部启用中的词库 */
  entriesAll(pack?: string): Promise<{ entries: Entry[] }> {
    const query = pack ? `?pack=${encodeURIComponent(pack)}` : '';
    return request<{ entries: Entry[] }>(`/api/entries${query}`);
  },
  scanMeta(query: ScanQuery = {}): Promise<ScanMeta> {
    const params = scanParams(query);
    const search = params.toString();
    return request<ScanMeta>(`/api/scan/meta${search ? `?${search}` : ''}`);
  },
  scanHits(term: string, limit?: number): Promise<ScanHitsResult> {
    const params = new URLSearchParams({ term });
    if (limit !== undefined) params.set('limit', String(limit));
    return request<ScanHitsResult>(`/api/scan/hits?${params.toString()}`);
  },
  scanCancel(): Promise<{ ok: boolean; cancelled: boolean }> {
    return request('/api/scan/cancel', { method: 'POST' });
  },
  /** 扫描 SSE 流的路径；用 lib/sse.ts 的 readSse 读 */
  scanStreamPath(query: ScanQuery & { incremental?: boolean } = {}): string {
    const params = scanParams(query);
    if (query.incremental !== undefined) params.set('incremental', String(query.incremental));
    const search = params.toString();
    return `/api/scan/stream${search ? `?${search}` : ''}`;
  },
  /** 阅读器取文件用的地址；传文献的绝对路径（posix 分隔符） */
  fileUrl(docPath: string): string {
    return `${baseUrl}/api/file?path=${encodeURIComponent(docPath)}`;
  },
  packsInstalled(): Promise<{ packs: InstalledPack[] }> {
    return request('/api/packs/installed');
  },
  packImportPreview(input: PackImportInput): Promise<ImportPreview> {
    return request('/api/packs/import/preview', json(input));
  },
  packImportApply(input: PackImportInput): Promise<ImportApplied> {
    return request('/api/packs/import/apply', json(input));
  },
  packSetState(id: string, patch: Partial<PackState>): Promise<{ pack: InstalledPack }> {
    return request(`/api/packs/${encodeURIComponent(id)}/state`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    });
  },
  packRemove(id: string): Promise<PackRemoval> {
    return request(`/api/packs/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  feedbackState(): Promise<FeedbackState> {
    return request('/api/feedback');
  },
  feedbackSubmit(input: FeedbackInput): Promise<FeedbackAppended> {
    return request('/api/feedback', json(input));
  },
  feedbackExport(): Promise<FeedbackState> {
    return request('/api/feedback/export', { method: 'POST' });
  },
  settingsCache(): Promise<CacheInfo> {
    return request('/api/settings/cache');
  },
  settingsClearCache(): Promise<CacheInfo & { ok: boolean }> {
    return request('/api/settings/cache', { method: 'DELETE' });
  },
  settingsOcrAssets(): Promise<OcrAssets> {
    return request('/api/settings/ocr-assets');
  },
};
