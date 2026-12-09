import { useState } from 'react';
import type { ImportPreview } from '../../types';
import { DiffList } from './DiffList';

export interface ImportDiffModalProps {
  preview: ImportPreview;
  busy: boolean;
  onApply: (acknowledgeRisk: boolean) => void;
  onClose: () => void;
}

/** 导入前的差异预览与风险确认（PRD F8、A16、A17） */
export function ImportDiffModal({ preview, busy, onApply, onClose }: ImportDiffModalProps) {
  const [acknowledge, setAcknowledge] = useState(false);
  const manifest = preview.manifest;
  const diff = preview.diff;
  const needsAck = preview.ok && !preview.hashOk;
  const canApply = preview.ok && (!needsAck || acknowledge) && !busy;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal modal--wide"
        role="dialog"
        aria-modal="true"
        aria-label="导入差异预览"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="modal__title">
          {manifest ? `导入 ${manifest.name} v${manifest.version}` : '导入词库'}
        </h2>

        {manifest ? (
          <div className="import-meta">
            <div className="import-meta__row">
              <span className="import-meta__label">版本</span>
              <span>
                {preview.installed ? `已装 v${preview.installed.version} → ` : '新词库 → '}
                v{manifest.version}
              </span>
            </div>
            <div className="import-meta__row">
              <span className="import-meta__label">条数</span>
              <span>
                {preview.totals.before} → {preview.totals.after}
              </span>
            </div>
            <div className="import-meta__row">
              <span className="import-meta__label">注释</span>
              <span>{manifest.note || '（无）'}</span>
            </div>
          </div>
        ) : null}

        {!preview.ok ? (
          <div className="notice-band notice-band--error" role="alert">
            <div>词库格式有误，无法导入：</div>
            <ul className="import-errors">
              {preview.errors.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {needsAck ? (
          <div className="notice-band notice-band--error" role="alert">
            <div>指纹与词条内容不一致：清单写的是 {manifest?.sha256}，按词条重算是 {preview.computedHash}。</div>
            <label className="modal__check">
              <input
                type="checkbox"
                checked={acknowledge}
                onChange={(event) => setAcknowledge(event.target.checked)}
              />
              <span>我已知悉风险，仍要导入</span>
            </label>
          </div>
        ) : null}

        {preview.ok && preview.hashOk ? (
          <div className="notice-band" role="note">
            指纹一致（{preview.computedHash.slice(0, 16)}…）
          </div>
        ) : null}

        {diff ? (
          <>
            <div className="import-counts" aria-label="差异摘要">
              <span className="import-counts__item import-counts__item--added">+{diff.counts.added}</span>
              <span className="import-counts__item import-counts__item--removed">-{diff.counts.removed}</span>
              <span className="import-counts__item import-counts__item--changed">~{diff.counts.changed}</span>
            </div>

            <DiffList title="新增" tone="added" entries={diff.added} />
            <DiffList title="删除" tone="removed" entries={diff.removed} />
            <DiffList title="修改" tone="changed" changes={diff.changed} />
          </>
        ) : null}

        <div className="modal__actions">
          <button type="button" className="ghost-button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="ghost-button"
            disabled={!canApply}
            onClick={() => onApply(acknowledge)}
          >
            应用
          </button>
        </div>
      </div>
    </div>
  );
}
