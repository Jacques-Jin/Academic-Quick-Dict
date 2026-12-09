import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { setApiBaseUrl } from '../../lib/api';
import { parseRootsSetting, serializeRootsSetting } from '../../lib/scanRoots';
import { useUserDataRepo } from '../userdata/UserDataContext';
import type { Settings } from '../../types';

export const DEFAULT_SETTINGS: Settings = {
  service_url: '',
  ocr_quality: 'quantized',
  motion: 'standard',
  scan_roots: [],
  scan_md: true,
  scan_scanned_pdf: false,
};

export function parseSettings(raw: Record<string, string>): Settings {
  const motion = raw.motion;
  return {
    service_url: raw.service_url ?? '',
    ocr_quality: raw.ocr_quality === 'standard' ? 'standard' : 'quantized',
    motion: motion === 'reduced' || motion === 'off' ? motion : 'standard',
    scan_roots: parseRootsSetting(raw.scan_roots, raw.scan_root),
    scan_md: (raw.scan_md ?? 'true') !== 'false',
    scan_scanned_pdf: raw.scan_scanned_pdf === 'true',
  };
}

export function serializeSetting<K extends keyof Settings>(key: K, value: Settings[K]): string {
  if (Array.isArray(value)) return serializeRootsSetting(value);
  return typeof value === 'boolean' ? String(value) : String(value);
}

/** 动效档位挂到根元素上，样式按 html[data-motion] 分档 */
export function applyMotion(motion: Settings['motion']): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.motion = motion;
}

/** 标准档模型在 /ocr/standard，量化档直接在 /ocr */
export function ocrLangPath(quality: Settings['ocr_quality']): string {
  return quality === 'standard' ? '/ocr/standard' : '/ocr';
}

export interface SettingsContextValue {
  settings: Settings;
  loading: boolean;
  error: string | null;
  set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>;
  refresh(): Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const repo = useUserDataRepo();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSettings(parseSettings(await repo.listSettings()));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '设置读取失败');
    } finally {
      setLoading(false);
    }
  }, [repo]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    applyMotion(settings.motion);
    setApiBaseUrl(settings.service_url);
  }, [settings.motion, settings.service_url]);

  const set = useCallback(
    async <K extends keyof Settings>(key: K, value: Settings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
      try {
        await repo.setSetting(key, serializeSetting(key, value));
      } catch (err) {
        setError(err instanceof Error ? err.message : '设置保存失败');
        // 写失败时以库里的值为准，别让界面停在没落盘的状态
        await refresh();
        throw err;
      }
    },
    [repo, refresh],
  );

  const value = useMemo<SettingsContextValue>(
    () => ({ settings, loading, error, set, refresh }),
    [settings, loading, error, set, refresh],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings 必须在 <SettingsProvider> 内使用');
  return value;
}

const DETACHED: SettingsContextValue = {
  settings: DEFAULT_SETTINGS,
  loading: false,
  error: null,
  async set() {},
  async refresh() {},
};

/** 图钉等组件在测试里可能没有设置 Provider，这时按默认档位工作 */
export function useOptionalSettings(): SettingsContextValue {
  return useContext(SettingsContext) ?? DETACHED;
}
