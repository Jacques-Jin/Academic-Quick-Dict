export interface RelatedChipsProps {
  title: string;
  items: string[];
  onPick: (term: string) => void;
}

/** 关联词 / 近义词 chips，点击直接发起新查询（PRD 4 词条详情） */
export function RelatedChips({ title, items, onPick }: RelatedChipsProps) {
  if (items.length === 0) return null;

  return (
    <section className="drawer__section">
      <div className="drawer__section-title">{title}</div>
      <div className="drawer__chips">
        {items.map((item) => (
          <button key={item} type="button" className="related-chip" onClick={() => onPick(item)}>
            {item}
          </button>
        ))}
      </div>
    </section>
  );
}
