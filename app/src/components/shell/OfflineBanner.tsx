export interface OfflineBannerProps {
  online: boolean;
  /** 本机暂存、还没补写的反馈条数 */
  pending?: number;
}

export const OFFLINE_BANNER_TEXT = '离线模式：词库与生词本可用，出处扫描需连接电脑';

/** 顶部 24 px 提示带：离线时出现，不遮挡搜索（PRD 3.1） */
export function OfflineBanner({ online, pending = 0 }: OfflineBannerProps) {
  if (online) return null;

  return (
    <div className="offline-banner" role="status">
      {OFFLINE_BANNER_TEXT}
      {pending > 0 ? `；有 ${pending} 条反馈暂存在本机，联网后自动补写` : ''}
    </div>
  );
}
