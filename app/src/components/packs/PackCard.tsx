import { useState } from 'react';
import type { InstalledPack } from '../../types';

export interface PackCardProps {
  pack: InstalledPack;
  busy: boolean;
  onToggleEnabled: (id: string, enabled: boolean) => void;
  onToggleHighlight: (id: string, highlight: boolean) => void;
  onRemove: (id: string) => void;
}

/** 一个词库：清单信息、启用与高亮开关、移除（PRD F8） */
export function PackCard({ pack, busy, onToggleEnabled, onToggleHighlight, onRemove }: PackCardProps) {
  const [confirming, setConfirming] = useState(false);
  const { manifest, state } = pack;

  return (
    <article className="pack-card" aria-label={manifest.name}>
      <header className="pack-card__head">
        <div className="pack-card__name">
          <h2>{manifest.name}</h2>
          <span className="pack-card__version">v{manifest.version}</span>
          <span className="pack-card__count">{manifest.entry_count} 条</span>
        </div>
        <span className="pack-card__id">{manifest.id}</span>
      </header>

      {manifest.note ? <p className="pack-card__note">{manifest.note}</p> : null}

      <div className="pack-card__hash">
        <span className="pack-card__label">指纹</span>
        <code title={manifest.sha256}>{manifest.sha256}</code>
      </div>

      <div className="pack-card__switches">
        <label className="switch">
          <input
            type="checkbox"
            checked={state.enabled}
            disabled={busy}
            onChange={(event) => onToggleEnabled(manifest.id, event.target.checked)}
          />
          <span>启用</span>
        </label>
        <label className="switch">
          <input
            type="checkbox"
            checked={state.highlight}
            disabled={busy || !state.enabled}
            onChange={(event) => onToggleHighlight(manifest.id, event.target.checked)}
          />
          <span>取词高亮</span>
        </label>
      </div>

      <div className="pack-card__actions">
        {confirming ? (
          <>
            <span className="pack-card__warn">移除后词条不再可查，生词本只留快照</span>
            <button type="button" className="ghost-button" onClick={() => setConfirming(false)}>
              取消
            </button>
            <button
              type="button"
              className="ghost-button ghost-button--danger"
              disabled={busy}
              onClick={() => onRemove(manifest.id)}
            >
              确认移除
            </button>
          </>
        ) : (
          <button
            type="button"
            className="ghost-button ghost-button--danger"
            onClick={() => setConfirming(true)}
          >
            移除
          </button>
        )}
      </div>
    </article>
  );
}
