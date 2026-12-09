export interface RecentListProps {
  items: string[];
  onPick: (term: string) => void;
}

/** 空态里的最近查询 chips（≤ 8 个，PRD 3.2） */
export function RecentList({ items, onPick }: RecentListProps) {
  if (items.length === 0) return null;

  return (
    <div className="empty-state__row" aria-label="最近查询">
      <span>最近查询</span>
      {items.map((item) => (
        <button key={item} type="button" className="recent-chip" onClick={() => onPick(item)}>
          {item}
        </button>
      ))}
    </div>
  );
}
