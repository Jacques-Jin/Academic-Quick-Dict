import { useState, type CSSProperties } from 'react';
import type { TagWithCount } from '../../types';

export interface TagManagerProps {
  tags: TagWithCount[];
  onRename: (tagId: number, name: string) => Promise<void>;
  onDelete: (tagId: number) => Promise<void>;
}

/** tag 重命名与删除；删除需二次确认，删掉后该 tag 的词条关联一并消失 */
export function TagManager({ tags, onRename, onDelete }: TagManagerProps) {
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  if (tags.length === 0) return null;

  const draftOf = (tag: TagWithCount) => drafts[tag.id] ?? tag.name;

  const run = async (tagId: number, task: () => Promise<void>) => {
    setBusyId(tagId);
    try {
      await task();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="tag-manager" aria-label="tag 管理">
      <div className="tag-manager__title">tag 管理</div>
      <ul className="tag-manager__list">
        {tags.map((tag) => {
          const draft = draftOf(tag);
          const clean = draft.trim();
          const unchanged = clean === tag.name;
          return (
            <li key={tag.id} className="tag-manager__row">
              <span
                className="tag-manager__dot"
                style={{ '--tag-color': tag.color } as CSSProperties}
              />
              <input
                className="tag-editor__input"
                value={draft}
                aria-label={`${tag.name} 的名称`}
                onChange={(event) =>
                  setDrafts((prev) => ({ ...prev, [tag.id]: event.target.value }))
                }
              />
              <span className="tag-manager__count">{tag.count} 词</span>
              <button
                type="button"
                className="ghost-button"
                disabled={busyId === tag.id || clean === '' || unchanged}
                onClick={() =>
                  void run(tag.id, async () => {
                    await onRename(tag.id, clean);
                    setDrafts((prev) => {
                      const next = { ...prev };
                      delete next[tag.id];
                      return next;
                    });
                  })
                }
              >
                重命名
              </button>
              {confirmId === tag.id ? (
                <button
                  type="button"
                  className="ghost-button ghost-button--danger"
                  disabled={busyId === tag.id}
                  onClick={() => {
                    setConfirmId(null);
                    void run(tag.id, () => onDelete(tag.id));
                  }}
                >
                  确认删除
                </button>
              ) : (
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => setConfirmId(tag.id)}
                >
                  删除
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
