import type { ScanHitsResult } from '../../types';

/**
 * 保留单次结果（PRD 5.3）：离开出处页再回来时直接显示上一次的结果，不重新查询。
 * 只留最近一次，不做历史。
 */
let last: ScanHitsResult | null = null;

export function getLastResult(): ScanHitsResult | null {
  return last;
}

export function setLastResult(result: ScanHitsResult | null): void {
  last = result;
}
