import type { CSSProperties } from 'react';
import type { TagWithCount } from '../../types';

export interface TagFilterBarProps {
  tags: TagWithCount[];
  selected: number[];
  onToggle: (tagId: number) => void;
  onClear: () => void;
}

/** tag 筛选条：可多选，多选取并集；「全部」清空选择 */
export function TagFilterBar({ tags, selected, onToggle, onClear }: TagFilterBarProps) {
  if (tags.length === 0) return null;

  return (
    <div className="tag-filter" role="group" aria-label="按 tag 筛选">
      <button
        type="button"
        className={selected.length === 0 ? 'tag-chip tag-chip--on' : 'tag-chip'}
        aria-pressed={selected.length === 0}
        onClick={onClear}
      >
        全部
      </button>
      {tags.map((tag) => (
        <button
          key={tag.id}
          type="button"
          className={selected.includes(tag.id) ? 'tag-chip tag-chip--on' : 'tag-chip'}
          aria-pressed={selected.includes(tag.id)}
          style={{ '--tag-color': tag.color } as CSSProperties}
          onClick={() => onToggle(tag.id)}
        >
          {tag.name}
          <span className="tag-chip__count">{tag.count}</span>
        </button>
      ))}
    </div>
  );
}
