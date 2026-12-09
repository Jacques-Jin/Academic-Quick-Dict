// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getApiBaseUrl } from '../src/lib/api';
import { OFFLINE_REASON, capabilitiesOf, detectOnline, isStandalone } from '../src/modules/runtime/mode';

function response(ok: boolean): Response {
  return { ok, status: ok ? 200 : 500 } as Response;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('在线探测', () => {
  it('健康检查通过算在线，并且打的是 /api/health', async () => {
    const fetchImpl = vi.fn(async (_url: string) => response(true));
    expect(await detectOnline(800, fetchImpl as unknown as typeof fetch)).toBe('online');
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${getApiBaseUrl()}/api/health`);
  });

  it('服务有响应但不健康算异常', async () => {
    const fetchImpl = vi.fn(async () => response(false));
    expect(await detectOnline(800, fetchImpl as unknown as typeof fetch)).toBe('error');
  });

  it('连不上算离线', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await detectOnline(800, fetchImpl as unknown as typeof fetch)).toBe('offline');
  });

  it('超过超时时间没有响应算离线', async () => {
    const hanging = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as unknown as typeof fetch;
    expect(await detectOnline(20, hanging)).toBe('offline');
  });
});

describe('能力表', () => {
  it('在线时出处扫描与词库导入都可用', () => {
    expect(capabilitiesOf(true)).toEqual({ origin: true, packImport: true, feedback: true });
  });

  it('离线时出处扫描与词库导入不可用，反馈照常', () => {
    expect(capabilitiesOf(false)).toEqual({ origin: false, packImport: false, feedback: true });
  });

  it('不可用的能力都要给原因', () => {
    expect(OFFLINE_REASON.origin).toContain('本地服务');
    expect(OFFLINE_REASON.packImport).toContain('本地服务');
    expect(OFFLINE_REASON.feedbackExport).toContain('本地服务');
  });
});

describe('已安装的 PWA 判定', () => {
  const original = window.matchMedia;

  afterEach(() => {
    window.matchMedia = original;
  });

  it('display-mode 为 standalone 时算已安装', () => {
    window.matchMedia = ((query: string) =>
      ({ matches: query.includes('standalone') }) as MediaQueryList) as typeof window.matchMedia;
    expect(isStandalone()).toBe(true);
  });

  it('普通浏览器标签页不算已安装', () => {
    window.matchMedia = (() => ({ matches: false }) as MediaQueryList) as typeof window.matchMedia;
    expect(isStandalone()).toBe(false);
  });

  it('浏览器没有 matchMedia 时不算已安装', () => {
    // @ts-expect-error 模拟老浏览器
    window.matchMedia = undefined;
    expect(isStandalone()).toBe(false);
  });
});
