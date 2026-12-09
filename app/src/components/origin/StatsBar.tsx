import type { ScanMeta, ScanStats } from '../../types';

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = Math.round(ms / 100) / 10;
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} 分 ${Math.round(seconds - minutes * 60)} 秒`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 缓存时间按本地时区显示到分钟 */
export function formatCachedAt(iso: string | null): string {
  if (!iso) return '尚未扫描';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

interface StatItemProps {
  label: string;
  value: string;
}

function StatItem({ label, value }: StatItemProps) {
  return (
    <div className="stats-bar__item">
      <span className="stats-bar__value">{value}</span>
      <span className="stats-bar__label">{label}</span>
    </div>
  );
}

export interface StatsBarProps {
  meta: ScanMeta;
  /** 刚查完的词带回来的缓存时间，比 meta 新时优先 */
  cachedAt?: string | null;
}

/** 五项统计 + 语料摘要 + 缓存时间（PRD 5.3 / A12） */
export function StatsBar({ meta, cachedAt }: StatsBarProps) {
  const stats: ScanStats | null = meta.stats;
  const at = cachedAt ?? meta.cachedAt;

  return (
    <section className="stats-bar" aria-label="扫描统计">
      <div className="stats-bar__items">
        <StatItem label="扫描数" value={stats ? String(stats.scanned) : '—'} />
        <StatItem label="命中文献数" value={stats ? String(stats.docs_hit) : '—'} />
        <StatItem label="跳过无文本层" value={stats ? String(stats.skipped_no_text) : '—'} />
        <StatItem label="解析失败" value={stats ? String(stats.failed) : '—'} />
        <StatItem label="耗时" value={formatDuration(stats?.duration_ms)} />
      </div>
      <div className="stats-bar__meta">
        语料 {meta.corpus.pdfs} 篇 PDF + {meta.corpus.mds} 个 .md（{formatBytes(meta.corpus.bytes)}） · 缓存于{' '}
        {formatCachedAt(at)}
      </div>
    </section>
  );
}
