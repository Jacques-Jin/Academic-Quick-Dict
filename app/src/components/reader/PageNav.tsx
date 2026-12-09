import { useEffect } from 'react';

export const MIN_SCALE = 0.6;
export const MAX_SCALE = 2.4;
export const SCALE_STEP = 0.2;

export interface PageNavProps {
  page: number;
  numPages: number;
  scale: number;
  onPage: (page: number) => void;
  onScale: (scale: number) => void;
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
}

/** 翻页与缩放；`←` / `→` 翻页绑在这里（PRD 2.5） */
export function PageNav({ page, numPages, scale, onPage, onScale }: PageNavProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey || isEditable(event.target)) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (page > 1) onPage(page - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (page < numPages) onPage(page + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [page, numPages, onPage]);

  return (
    <nav className="page-nav" aria-label="阅读器导航">
      <button type="button" className="ghost-button" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        上一页
      </button>
      <span className="page-nav__pos">
        {page} / {numPages || '—'}
      </span>
      <button
        type="button"
        className="ghost-button"
        disabled={page >= numPages}
        onClick={() => onPage(page + 1)}
      >
        下一页
      </button>

      <span className="page-nav__spacer" />

      <button
        type="button"
        className="ghost-button"
        disabled={scale <= MIN_SCALE}
        onClick={() => onScale(Math.max(MIN_SCALE, scale - SCALE_STEP))}
      >
        缩小
      </button>
      <span className="page-nav__zoom">{Math.round(scale * 100)}%</span>
      <button
        type="button"
        className="ghost-button"
        disabled={scale >= MAX_SCALE}
        onClick={() => onScale(Math.min(MAX_SCALE, scale + SCALE_STEP))}
      >
        放大
      </button>
    </nav>
  );
}
