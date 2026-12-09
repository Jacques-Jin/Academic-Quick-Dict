import { useRef } from 'react';
import { usePin } from '../../modules/capture/pinState';

export type ServiceStatus = 'online' | 'offline' | 'error';

const STATUS_LABEL: Record<ServiceStatus, string> = {
  online: '本地服务在线',
  offline: '离线副本',
  error: '服务异常',
};

export interface TopBarProps {
  status: ServiceStatus;
  onRetry?: () => void;
}

/** 顶栏 32 px：应用名 + 服务状态点 + 取词入口（PRD 2.2） */
export function TopBar({ status, onRetry }: TopBarProps) {
  const { start, awaitPaste } = usePin();
  const fileRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="topbar">
      <span className="topbar__name">QUICKDICT</span>
      <span className="topbar__status">
        <span
          className={`topbar__dot${status === 'offline' ? ' topbar__dot--offline' : ''}${status === 'error' ? ' topbar__dot--error' : ''}`}
          data-status={status}
        />
        {STATUS_LABEL[status]}
      </span>
      {status === 'error' && onRetry ? (
        <button type="button" className="topbar__retry" onClick={onRetry}>
          重试连接
        </button>
      ) : null}
      <span className="topbar__spacer" />
      <button type="button" className="topbar__action" onClick={() => fileRef.current?.click()}>
        选图取词
      </button>
      <button type="button" className="topbar__action" onClick={awaitPaste}>
        粘贴截图
      </button>
      <input
        ref={fileRef}
        className="topbar__file"
        type="file"
        accept="image/*"
        aria-label="选择取词图片"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void start(file);
        }}
      />
    </header>
  );
}
