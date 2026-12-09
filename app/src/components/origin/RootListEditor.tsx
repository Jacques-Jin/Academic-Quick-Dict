import { findRootOverlaps, normalizeRootPath } from '../../lib/scanRoots';

export interface RootListEditorProps {
  roots: string[];
  onChange: (next: string[]) => void;
}

/** 语料根目录列表：增删目录，并在有包含关系时说明是谁包含谁 */
export function RootListEditor({ roots, onChange }: RootListEditorProps) {
  const overlaps = findRootOverlaps(roots);

  const update = (index: number, value: string): void => {
    onChange(roots.map((root, at) => (at === index ? value : root)));
  };
  const remove = (index: number): void => {
    onChange(roots.filter((_, at) => at !== index));
  };

  return (
    <div className="root-list">
      {roots.length === 0 ? (
        <p className="root-list__empty">还没有语料根目录；不填就扫描默认语料目录。</p>
      ) : (
        <ul className="root-list__items">
          {roots.map((root, index) => (
            <li className="root-list__row" key={index}>
              <input
                type="text"
                value={root}
                aria-label={`语料根目录 ${index + 1}`}
                placeholder="例如 D:/文献/教材"
                onChange={(event) => update(index, event.target.value)}
              />
              <button
                type="button"
                className="ghost-button"
                aria-label={`删除语料根目录 ${index + 1}`}
                onClick={() => remove(index)}
              >
                删除
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" className="ghost-button root-list__add" onClick={() => onChange([...roots, ''])}>
        添加根目录
      </button>

      {overlaps.map((overlap) => (
        <p
          className="root-list__warn"
          role="alert"
          key={`${normalizeRootPath(overlap.parent)}=>${normalizeRootPath(overlap.child)}`}
        >
          {overlap.duplicate
            ? `「${overlap.parent}」与「${overlap.child}」是同一个目录，只留一个。`
            : `「${overlap.parent}」包含「${overlap.child}」，只留外层目录。`}
        </p>
      ))}
    </div>
  );
}
