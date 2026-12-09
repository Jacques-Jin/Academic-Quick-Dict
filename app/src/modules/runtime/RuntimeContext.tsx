import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from '../../components/shell/Toast';
import { api } from '../../lib/api';
import { httpFeedbackApi } from '../feedback/feedbackApi';
import { createFeedbackQueue, type FeedbackQueue } from '../feedback/queue';
import { createDictionarySource } from '../packs/httpSource';
import { createOfflineCache, type OfflineCache, type PrefetchResult } from '../packs/offlineCache';
import { createOfflineDictionarySource } from '../packs/offlineSource';
import type { DictionarySource } from '../packs/source';
import type { UserDataRepo } from '../userdata/repo';
import { createHttpUserDataRepo } from '../userdata/repoHttp';
import { createIdbUserDataRepo } from '../userdata/repoIdb';
import { capabilitiesOf, detectOnline, isStandalone, type Capabilities, type ProbeResult, type RuntimeStatus } from './mode';

/** 用户数据从哪来：电脑服务，还是本机浏览器（离线副本） */
export type Profile = 'service' | 'offline-copy';

export interface RuntimeValue {
  status: RuntimeStatus;
  online: boolean;
  capabilities: Capabilities;
  profile: Profile;
  /** 词库来源：在线走服务，离线读本机副本 */
  source: DictionarySource;
  repo: UserDataRepo;
  /** 离线反馈队列；表单在离线时把提交交给它 */
  queue: FeedbackQueue;
  cache: OfflineCache;
  /** 队列里还没补写的条数 */
  pending: number;
  retry: () => void;
  /** 把词库同步到本机副本；已是最新时返回 null */
  sync: () => Promise<PrefetchResult | null>;
  syncing: boolean;
  lastSyncedAt: string | null;
}

export interface RuntimeProviderProps {
  children: ReactNode;
  /** 探测服务是否可达；测试里注入 */
  probe?: () => Promise<ProbeResult>;
  /** 是否以已安装的 PWA 方式运行；测试里注入 */
  standalone?: boolean;
  intervalMs?: number;
  cache?: OfflineCache;
  queue?: FeedbackQueue;
}

const RuntimeContext = createContext<RuntimeValue | null>(null);

export function RuntimeProvider({
  children,
  probe,
  standalone,
  intervalMs = 30000,
  cache: cacheProp,
  queue: queueProp,
}: RuntimeProviderProps) {
  const cache = useMemo(() => cacheProp ?? createOfflineCache(), [cacheProp]);
  const [status, setStatus] = useState<RuntimeStatus>('checking');
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [token, setToken] = useState(0);
  const wasOnline = useRef<boolean | null>(null);

  const queue = useMemo<FeedbackQueue>(() => {
    const base = queueProp ?? createFeedbackQueue();
    return {
      ...base,
      async enqueue(input) {
        const id = await base.enqueue(input);
        setPending((n) => n + 1);
        return id;
      },
    };
  }, [queueProp]);

  const online = status === 'online';
  const installed = standalone ?? isStandalone();
  const profile: Profile = installed || !online ? 'offline-copy' : 'service';

  const source = useMemo(
    () => (online ? createDictionarySource() : createOfflineDictionarySource(cache)),
    [online, cache],
  );
  const httpRepo = useMemo(() => createHttpUserDataRepo(), []);
  const idbRepo = useMemo(() => createIdbUserDataRepo(), []);
  const repo = profile === 'offline-copy' ? idbRepo : httpRepo;

  const sync = useCallback(async (): Promise<PrefetchResult | null> => {
    setSyncing(true);
    try {
      const live = await api.searchIndex();
      const cached = await cache.loadMeta();
      if (cached && cached.built_at === live.built_at && (await cache.size()).entries > 0) return null;

      const result = await cache.prefetch();
      setLastSyncedAt(result.at);
      toast.show(`离线副本已同步：${result.entries} 条词条`);
      return result;
    } catch {
      return null;
    } finally {
      setSyncing(false);
    }
  }, [cache]);

  const refresh = useCallback(async () => {
    const result = await (probe ?? (() => detectOnline()))();
    setStatus(result);

    if (result !== 'online') {
      wasOnline.current = false;
      return;
    }

    const { sent } = await queue.flush((input) => httpFeedbackApi.submit(input));
    setPending((await queue.list()).length);
    if (sent > 0) toast.show(`已补写 ${sent} 条离线反馈`);
    // 已安装的 PWA 始终备一份；普通桌面页只在刚从离线恢复时补一次
    if (installed || wasOnline.current === false) void sync();
    wasOnline.current = true;
  }, [installed, probe, queue, sync]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), intervalMs);
    const onOnline = () => void refresh();
    window.addEventListener('online', onOnline);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [refresh, intervalMs, token]);

  // iOS 会清理 IndexedDB，启动时申请持久化
  useEffect(() => {
    void navigator.storage?.persist?.();
  }, []);

  const value = useMemo<RuntimeValue>(
    () => ({
      status,
      online,
      capabilities: capabilitiesOf(online),
      profile,
      source,
      repo,
      queue,
      cache,
      pending,
      retry: () => setToken((n) => n + 1),
      sync,
      syncing,
      lastSyncedAt,
    }),
    [status, online, profile, source, repo, queue, cache, pending, sync, syncing, lastSyncedAt],
  );

  // 探测结果出来之前不渲染：先按在线渲染会让离线副本闪一下错误的界面
  if (status === 'checking') return null;

  return <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>;
}

export function useRuntime(): RuntimeValue {
  const value = useContext(RuntimeContext);
  if (!value) throw new Error('useRuntime 必须在 <RuntimeProvider> 内使用');
  return value;
}

/** 页面与组件在测试里可能没有 Provider，这时返回 null */
export function useOptionalRuntime(): RuntimeValue | null {
  return useContext(RuntimeContext);
}
