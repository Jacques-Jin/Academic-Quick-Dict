export interface SourceBadgeProps {
  packName: string;
  academic: boolean;
}

/** 来源徽标：学术词库 / ECDICT 兜底（PRD 3.2、4） */
export function SourceBadge({ packName, academic }: SourceBadgeProps) {
  return (
    <span className={`source-badge${academic ? '' : ' source-badge--fallback'}`} data-academic={academic}>
      {academic ? '学术词库' : '通用释义 · 兜底'} · {packName}
    </span>
  );
}
