import type { ReactNode } from 'react';
import type { Entry, IndexPackInfo } from '../../types';
import { EntryBody } from './EntryBody';

export interface EntryDrawerProps {
  entry: Entry | null;
  loading: boolean;
  packs: IndexPackInfo[];
  onClose: () => void;
  onRelated: (term: string) => void;
  /** 收藏与 tag 编辑等操作区 */
  actions?: ReactNode;
}

/** 右侧 460 px 玻璃抽屉，不压暗背景；切词时原地更新（PRD 3.2） */
export function EntryDrawer({ entry, loading, packs, onClose, onRelated, actions }: EntryDrawerProps) {
  if (!entry && !loading) return null;

  const pack = entry ? packs.find((item) => item.id === entry.source.packId) : undefined;
  const packName = pack?.name ?? entry?.source.packId ?? '';
  const academic = pack?.academic ?? false;

  return (
    <aside className="drawer" aria-label="词条详情">
      <button type="button" className="drawer__close" onClick={onClose} aria-label="关闭词条">
        关闭
      </button>

      {loading && !entry ? (
        <div className="skeleton-list" aria-hidden="true">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      ) : null}

      {entry ? (
        <div className={loading ? 'drawer__content drawer__content--stale' : 'drawer__content'}>
          <EntryBody entry={entry} packName={packName} academic={academic} onRelated={onRelated} />
          {actions}
        </div>
      ) : null}
    </aside>
  );
}
