import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { WordbookItem } from '../../types';

export interface WordbookRowProps {
  item: WordbookItem;
  onRemove: (entryId: string) => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/** 生词本行：词、简述、tag、加入日期、打开与移除 */
export function WordbookRow({ item, onRemove }: WordbookRowProps) {
  const { snapshot } = item;

  return (
    <article className="word-row">
      <div className="word-row__main">
        <div className="word-row__head">
          <span className="word-row__term">{snapshot.term}</span>
          {snapshot.term_zh ? <span className="word-row__zh">{snapshot.term_zh}</span> : null}
          {item.packMissing ? <span className="word-row__missing">词库已移除</span> : null}
        </div>
        {snapshot.definitions[0] ? (
          <div className="word-row__def">{snapshot.definitions[0]}</div>
        ) : null}
        <div className="word-row__meta">
          {item.tags.map((tag) => (
            <span
              key={tag.id}
              className="tag-chip tag-chip--static"
              style={{ '--tag-color': tag.color } as CSSProperties}
            >
              {tag.name}
            </span>
          ))}
          <span className="word-row__date">{formatDate(item.addedAt)}</span>
        </div>
      </div>
      <div className="word-row__actions">
        {item.packMissing ? null : (
          <Link className="ghost-button" to={`/entry/${item.entryId}`}>
            打开
          </Link>
        )}
        <button
          type="button"
          className="ghost-button"
          aria-label={`移除 ${snapshot.term}`}
          onClick={() => onRemove(item.entryId)}
        >
          移除
        </button>
      </div>
    </article>
  );
}
