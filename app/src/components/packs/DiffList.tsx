import type { ChangedEntry, Entry } from '../../types';

/** 差异清单最多渲染的条数，防止整包替换时一次画几万个节点 */
export const DIFF_LIST_LIMIT = 200;

export interface DiffListProps {
  title: string;
  tone: 'added' | 'removed' | 'changed';
  entries?: Entry[];
  changes?: ChangedEntry[];
}

export function DiffList({ title, tone, entries = [], changes = [] }: DiffListProps) {
  const count = tone === 'changed' ? changes.length : entries.length;
  const shown = Math.min(count, DIFF_LIST_LIMIT);

  return (
    <section className={`diff-list diff-list--${tone}`}>
      <h3 className="diff-list__title">
        {title}（{count}）
      </h3>
      {count === 0 ? <div className="diff-list__empty">无</div> : null}

      {tone === 'changed' ? (
        <ul className="diff-list__rows">
          {changes.slice(0, DIFF_LIST_LIMIT).map((item) => (
            <li key={item.id} className="diff-row">
              <span className="diff-row__term">{item.term}</span>
              <span className="diff-row__zh">{item.after.term_zh}</span>
              <span className="diff-row__fields">改动字段：{item.fields.join('、')}</span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="diff-list__rows">
          {entries.slice(0, DIFF_LIST_LIMIT).map((entry) => (
            <li key={entry.id} className="diff-row">
              <span className="diff-row__term">{entry.term}</span>
              <span className="diff-row__zh">{entry.term_zh}</span>
            </li>
          ))}
        </ul>
      )}

      {count > shown ? (
        <div className="diff-list__more">仅显示前 {shown} 条，共 {count} 条</div>
      ) : null}
    </section>
  );
}
