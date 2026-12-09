import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { EntryActions } from '../entry/EntryActions';
import { EntryDrawer } from '../entry/EntryDrawer';
import { toast } from '../shell/Toast';
import { useEscapeChain } from '../../hooks/useGlobalShortcuts';
import { useSweep } from '../../hooks/useSweep';
import { rectFromPoints, scaleRect, type Point, type Rect } from '../../modules/capture/cropRect';
import { usePin } from '../../modules/capture/pinState';
import type { Match, OcrToken } from '../../modules/ocr/match';
import { useDictionarySource } from '../../modules/packs/SourceContext';
import { useSearch } from '../../modules/search/useSearch';
import type { Entry } from '../../types';
import { HighlightLayer } from './HighlightLayer';
import { SweepLine } from './SweepLine';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '词条读取失败';
}

/** 图钉面板：头部（关闭、重新框选、命中计数）+ 图片区（高亮、扫描线、小框重识别） */
export function PinPanel() {
  const pin = usePin();
  const { entry: activeEntry, openEntry, openFallback, closeEntry, close, reselect, reocr, retry, move } = pin;
  const source = useDictionarySource();
  const { packs, resolveExact } = useSearch(source, { query: '', mode: 'auto', scope: 'all' });

  const areaRef = useRef<HTMLDivElement | null>(null);
  const [displayWidth, setDisplayWidth] = useState(0);
  const [subStart, setSubStart] = useState<Point | null>(null);
  const [subBox, setSubBox] = useState<Rect | null>(null);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const entryToken = useRef(0);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [entryLoading, setEntryLoading] = useState(false);

  const visible = pin.crop !== null && (pin.phase === 'recognizing' || pin.phase === 'ready' || pin.phase === 'error');
  const matches = pin.result?.matches ?? [];
  const fallback = pin.result?.fallback ?? [];
  const sweep = useSweep(matches.length, pin.phase === 'ready');

  useEffect(() => {
    const node = areaRef.current;
    if (!node) return undefined;
    const measure = () => setDisplayWidth(node.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  const scale = pin.crop && displayWidth > 0 ? displayWidth / pin.crop.width : 1;

  const loadEntry = useCallback(
    async (id: string) => {
      const token = (entryToken.current += 1);
      setEntryLoading(true);
      try {
        const found = await source.getEntry(id);
        if (token !== entryToken.current) return;
        if (!found) {
          setEntry(null);
          toast.show('词条不存在或词库已变更', { tone: 'error' });
          closeEntry();
          return;
        }
        setEntry(found);
      } catch (err) {
        if (token !== entryToken.current) return;
        toast.show(messageOf(err), { tone: 'error' });
      } finally {
        if (token === entryToken.current) setEntryLoading(false);
      }
    },
    [source, closeEntry],
  );

  useEffect(() => {
    if (!activeEntry) {
      entryToken.current += 1;
      setEntry(null);
      setEntryLoading(false);
      return;
    }
    if (activeEntry.id) {
      void loadEntry(activeEntry.id);
      return;
    }
    const term = activeEntry.term ?? '';
    let cancelled = false;
    void (async () => {
      try {
        const hit = (await resolveExact(term, 'academic')) ?? (await resolveExact(term, 'all'));
        if (cancelled) return;
        if (!hit) {
          toast.show(`本地词库未收录「${term}」`);
          closeEntry();
          return;
        }
        await loadEntry(hit.i);
      } catch {
        if (!cancelled) toast.show('索引分片加载失败', { tone: 'error' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeEntry, loadEntry, resolveExact, closeEntry]);

  useEscapeChain(
    useCallback(() => {
      if (activeEntry) {
        closeEntry();
        return true;
      }
      if (visible) {
        close();
        return true;
      }
      return false;
    }, [activeEntry, closeEntry, close, visible]),
    activeEntry !== null || visible,
    -10,
  );

  const onPick = useCallback((match: Match) => openEntry(match.id), [openEntry]);
  const onFallback = useCallback((token: OcrToken) => openFallback(token.raw), [openFallback]);

  const toLocal = (event: ReactPointerEvent<HTMLDivElement>): Point => {
    const rect = areaRef.current?.getBoundingClientRect();
    if (!rect) return { x: event.clientX, y: event.clientY };
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onAreaPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pin.phase !== 'ready') return;
    if ((event.target as HTMLElement).closest('button')) return;
    const point = toLocal(event);
    setSubStart(point);
    setSubBox(rectFromPoints(point, point));
  };

  const onAreaPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!subStart) return;
    setSubBox(rectFromPoints(subStart, toLocal(event)));
  };

  const onAreaPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!subStart) return;
    const box = rectFromPoints(subStart, toLocal(event));
    setSubStart(null);
    setSubBox(null);
    // 小框是否够大由取词流程统一判断并提示
    void reocr(scaleRect(box, 1 / (scale || 1)));
  };

  const onHeaderPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    const rect = event.currentTarget.parentElement?.getBoundingClientRect();
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      left: pin.position?.x ?? rect?.left ?? 0,
      top: pin.position?.y ?? rect?.top ?? 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onHeaderPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    move(drag.left + (event.clientX - drag.x), drag.top + (event.clientY - drag.y));
  };

  const onHeaderPointerUp = () => {
    dragRef.current = null;
  };

  const elapsed = pin.elapsedMs === null ? '' : `OCR ${(pin.elapsedMs / 1000).toFixed(1)}s`;
  const counts = pin.result ? `命中 ${pin.result.hits} / 识别 ${pin.result.recognized}` : '';
  const style = pin.position ? { left: pin.position.x, top: pin.position.y } : undefined;
  const noHit = pin.phase === 'ready' && pin.result !== null && pin.result.hits === 0;

  return (
    <>
      {visible && pin.crop ? (
        <aside className="pin-panel" aria-label="取词图钉" style={style}>
          <header
            className="pin-panel__head"
            onPointerDown={onHeaderPointerDown}
            onPointerMove={onHeaderPointerMove}
            onPointerUp={onHeaderPointerUp}
          >
            <span className="pin-panel__title">取词</span>
            <span className="pin-panel__counts" data-testid="pin-counts">
              {counts}
            </span>
            <button type="button" className="ghost-button" onClick={reselect}>
              重新框选
            </button>
            <button type="button" className="ghost-button" onClick={close} aria-label="关闭图钉">
              关闭
            </button>
          </header>

          <div
            ref={areaRef}
            className="pin-panel__area"
            data-testid="pin-area"
            onPointerDown={onAreaPointerDown}
            onPointerMove={onAreaPointerMove}
            onPointerUp={onAreaPointerUp}
          >
            <img className="pin-panel__image" src={pin.crop.url} alt="取词截图" draggable={false} />
            {pin.phase === 'recognizing' ? <SweepLine durationMs={700} looping /> : null}
            {pin.phase === 'ready' && !sweep.finished ? (
              <SweepLine durationMs={sweep.durationMs} looping={false} />
            ) : null}
            {pin.phase === 'ready' ? (
              <HighlightLayer
                matches={matches}
                fallback={fallback}
                scale={scale}
                revealed={sweep.revealed}
                onPick={onPick}
                onFallback={onFallback}
              />
            ) : null}
            {subBox ? (
              <div
                className="pin-panel__subbox"
                data-testid="pin-subbox"
                style={{ left: subBox.x, top: subBox.y, width: subBox.width, height: subBox.height }}
              />
            ) : null}
          </div>

          <footer className="pin-panel__foot">
            {pin.phase === 'error' ? (
              <span className="pin-panel__error">
                {pin.error ?? '识别失败'}
                <button type="button" className="ghost-button" onClick={() => void retry()}>
                  重试
                </button>
              </span>
            ) : null}
            {noHit ? <span className="pin-panel__nohit">未命中学术词库，可点任意词走兜底</span> : null}
            {pin.phase === 'ready' && !noHit ? (
              <span className="pin-panel__tip">在漏识别的词上拖一个小框可只重识别该框</span>
            ) : null}
            <span className="pin-panel__elapsed">{elapsed}</span>
          </footer>
        </aside>
      ) : null}

      {activeEntry ? (
        <EntryDrawer
          entry={entry}
          loading={entryLoading}
          packs={packs}
          onClose={closeEntry}
          onRelated={openFallback}
          actions={entry ? <EntryActions entry={entry} /> : null}
        />
      ) : null}
    </>
  );
}
