import { api, type HealthInfo } from '../../lib/api';
import type { CacheInfo, OcrAssets } from '../../types';

/** 设置页用到的服务接口；页面只认这个，测试里换成假实现 */
export interface SettingsApi {
  health(): Promise<HealthInfo>;
  cache(): Promise<CacheInfo>;
  clearCache(): Promise<CacheInfo>;
  ocrAssets(): Promise<OcrAssets>;
}

export const httpSettingsApi: SettingsApi = {
  health: () => api.health(),
  cache: () => api.settingsCache(),
  clearCache: async () => {
    const result = await api.settingsClearCache();
    return { bytes: result.bytes, files: result.files };
  },
  ocrAssets: () => api.settingsOcrAssets(),
};
