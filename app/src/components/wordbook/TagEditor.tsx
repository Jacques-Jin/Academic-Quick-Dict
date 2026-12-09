import { useState, type CSSProperties, type FormEvent } from 'react';
import type { Tag, TagWithCount } from '../../types';

export interface TagEditorProps {
  tags: TagWithCount[];
  assigned: Tag[];
  onToggle: (tag: Tag) => void;
  onCreate: (name: string) => Promise<void>;
}

/** 词条内的 tag 编辑：点 chip 切换归属，底部输入新建 */
export function TagEditor({ tags, assigned, onToggle, onCreate }: TagEditorProps) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const assignedIds = new Set(assigned.map((tag) => tag.id));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = draft.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await onCreate(name);
      setDraft('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="drawer__section">
      <div className="drawer__section-title">tag</div>
      <div className="drawer__chips">
        {tags.length === 0 ? <span className="tag-editor__hint">还没有 tag</span> : null}
        {tags.map((tag) => (
          <button
            key={tag.id}
            type="button"
            className={assignedIds.has(tag.id) ? 'tag-chip tag-chip--on' : 'tag-chip'}
            aria-pressed={assignedIds.has(tag.id)}
            style={{ '--tag-color': tag.color } as CSSProperties}
            onClick={() => onToggle(tag)}
          >
            {tag.name}
          </button>
        ))}
      </div>
      <form className="tag-editor__form" onSubmit={submit}>
        <input
          className="tag-editor__input"
          value={draft}
          placeholder="新 tag 名"
          aria-label="新 tag 名"
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="ghost-button" disabled={busy || draft.trim() === ''}>
          新建 tag
        </button>
      </form>
    </section>
  );
}
