import { useEffect, useState } from 'react';
import { findRootOverlaps } from '../../lib/scanRoots';
import { RootListEditor } from './RootListEditor';

export interface ScanSettings {
  roots: string[];
  includeMd: boolean;
}

export interface ScanSettingsModalProps {
  open: boolean;
  value: ScanSettings;
  onSave: (next: ScanSettings) => void;
  onClose: () => void;
}

/** 扫描范围：语料根目录列表与 .md 开关（写入设置项，P5 的设置页读同一组键） */
export function ScanSettingsModal({ open, value, onSave, onClose }: ScanSettingsModalProps) {
  const [roots, setRoots] = useState(value.roots);
  const [includeMd, setIncludeMd] = useState(value.includeMd);

  useEffect(() => {
    if (!open) return;
    setRoots(value.roots);
    setIncludeMd(value.includeMd);
  }, [open, value.roots, value.includeMd]);

  if (!open) return null;

  const blocked = findRootOverlaps(roots).length > 0;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="扫描设置"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="modal__title">扫描设置</h2>

        <div className="modal__field">
          <span>语料根目录列表</span>
          <RootListEditor roots={roots} onChange={setRoots} />
        </div>

        <label className="modal__check">
          <input type="checkbox" checked={includeMd} onChange={(event) => setIncludeMd(event.target.checked)} />
          <span>同时扫描 .md（默认开，计入扫描数）</span>
        </label>

        <div className="modal__actions">
          <button type="button" className="ghost-button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="ghost-button"
            disabled={blocked}
            title={blocked ? '先处理上面的包含关系再保存' : undefined}
            onClick={() =>
              onSave({
                roots: roots.map((root) => root.trim()).filter((root) => root !== ''),
                includeMd,
              })
            }
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
