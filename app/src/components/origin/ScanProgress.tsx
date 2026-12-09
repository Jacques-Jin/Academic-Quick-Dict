import { GlowLine } from '../shell/GlowLine';
import type { ScanProgressEvent } from '../../types';
import { formatDuration } from './StatsBar';

export interface ScanProgressProps {
  progress: ScanProgressEvent | null;
  onCancel: () => void;
}

/** 扫描进度：亮线进度条 + 数字 + 当前文件 + 预计剩余（PRD 2.1 的等待规则由 GlowLine 承担） */
export function ScanProgress({ progress, onCancel }: ScanProgressProps) {
  const percent = progress?.percent ?? 0;

  return (
    <section className="scan-progress" aria-label="扫描进度">
      <GlowLine variant="progress" progress={percent / 100} />
      <div className="scan-progress__row">
        <span className="scan-progress__count">
          {progress ? `${progress.done} / ${progress.total}` : '准备中'} · {percent}%
        </span>
        <span className="scan-progress__eta">
          {progress?.etaMs === null || progress === null ? '预计剩余 —' : `预计剩余 ${formatDuration(progress.etaMs)}`}
        </span>
        <button type="button" className="ghost-button" onClick={onCancel}>
          取消
        </button>
      </div>
      <div className="scan-progress__file" title={progress?.file ?? ''}>
        {progress?.file ?? '正在统计语料…'}
      </div>
    </section>
  );
}
