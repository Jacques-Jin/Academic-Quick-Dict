import { api, type ScanQuery } from '../../lib/api';
import { readSse, type SseEvent } from '../../lib/sse';
import type { ScanHitsResult, ScanMeta } from '../../types';

export interface ScanStreamQuery extends ScanQuery {
  incremental?: boolean;
}

/** 出处扫描的接口面；页面只认这个，测试里换成假实现 */
export interface ScanApi {
  meta(query: ScanQuery): Promise<ScanMeta>;
  hits(term: string, limit?: number): Promise<ScanHitsResult>;
  cancel(): Promise<{ ok: boolean; cancelled: boolean }>;
  stream(query: ScanStreamQuery, onEvent: (event: SseEvent) => void, signal: AbortSignal): Promise<void>;
}

export const httpScanApi: ScanApi = {
  meta: (query) => api.scanMeta(query),
  hits: (term, limit) => api.scanHits(term, limit),
  cancel: () => api.scanCancel(),
  stream: (query, onEvent, signal) => readSse(api.scanStreamPath(query), { onEvent, signal }),
};
