export interface StarButtonProps {
  starred: boolean;
  onToggle: () => void;
  busy?: boolean;
}

/** 收藏星标：已收藏为实心暖橙，未收藏为空心描边 */
export function StarButton({ starred, onToggle, busy = false }: StarButtonProps) {
  return (
    <button
      type="button"
      className={starred ? 'star-button star-button--on' : 'star-button'}
      aria-pressed={starred}
      aria-label={starred ? '从生词本移除' : '加入生词本'}
      disabled={busy}
      onClick={onToggle}
    >
      <span className="star-button__glyph" aria-hidden="true">
        {starred ? '★' : '☆'}
      </span>
      <span>{starred ? '已收藏' : '收藏'}</span>
    </button>
  );
}
