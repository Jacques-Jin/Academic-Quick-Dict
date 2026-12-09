import { getApiBaseUrl } from '../../lib/api';

/** checking：还没探出结果；error：服务有响应但不健康 */
export type RuntimeStatus = 'checking' | 'online' | 'offline' | 'error';

/** 探测结果：连不上算离线，有响应但不健康算异常 */
export type ProbeResult = 'online' | 'offline' | 'error';

/** 离线时哪些能力还在；不可用的要给原因，不能静默失败 */
export interface Capabilities {
  /** 出处扫描与阅读器 */
  origin: boolean;
  /** 词库导入、启停与移除 */
  packImport: boolean;
  /** 反馈提交：离线时先写本机队列 */
  feedback: boolean;
}

export const OFFLINE_REASON = {
  origin: '出处扫描需要连接电脑上的本地服务',
  packImport: '词库导入需要连接电脑上的本地服务',
  feedbackExport: '导出反馈需要连接电脑上的本地服务',
} as const;

export function capabilitiesOf(online: boolean): Capabilities {
  return { origin: online, packImport: online, feedback: true };
}

/** 探测本地服务是否可达；超过 timeoutMs 没有响应就按离线算 */
export async function detectOnline(
  timeoutMs = 800,
  fetchImpl: typeof fetch = fetch,
): Promise<ProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${getApiBaseUrl()}/api/health`, { signal: controller.signal });
    return res.ok ? 'online' : 'error';
  } catch {
    return 'offline';
  } finally {
    clearTimeout(timer);
  }
}

/** 已安装的 PWA（从主屏图标启动）算离线副本，用户数据留在本机浏览器 */
export function isStandalone(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(display-mode: standalone)').matches;
}
