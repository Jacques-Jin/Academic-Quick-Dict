import { api } from '../../lib/api';
import type {
  ImportApplied,
  ImportPreview,
  InstalledPack,
  PackImportInput,
  PackRemoval,
  PackState,
} from '../../types';

/** 词库管理的接口面；页面只认这个，测试里换成假实现 */
export interface PacksApi {
  installed(): Promise<InstalledPack[]>;
  preview(input: PackImportInput): Promise<ImportPreview>;
  apply(input: PackImportInput): Promise<ImportApplied>;
  setState(id: string, patch: Partial<PackState>): Promise<InstalledPack>;
  remove(id: string): Promise<PackRemoval>;
}

export const httpPacksApi: PacksApi = {
  installed: async () => (await api.packsInstalled()).packs,
  preview: (input) => api.packImportPreview(input),
  apply: (input) => api.packImportApply(input),
  setState: async (id, patch) => (await api.packSetState(id, patch)).pack,
  remove: (id) => api.packRemove(id),
};
