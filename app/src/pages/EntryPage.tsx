import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EntryBody } from '../components/entry/EntryBody';
import { EntryActions } from '../components/entry/EntryActions';
import { toast } from '../components/shell/Toast';
import { useGlowFlag } from '../hooks/useGlowFlag';
import { useGlowWait } from '../hooks/useGlowWait';
import { GlowLine } from '../components/shell/GlowLine';
import { useDictionarySource } from '../modules/packs/SourceContext';
import { useOptionalRuntime } from '../modules/runtime/RuntimeContext';
import { useSearch } from '../modules/search/useSearch';
import type { Entry } from '../types';

/** `/entry/:id` 整页词条详情（平板形态；桌面用抽屉） */
export function EntryPage() {
  const { id = '' } = useParams();
  const source = useDictionarySource();
  const runtime = useOptionalRuntime();
  const [currentId, setCurrentId] = useState(id);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const token = useRef(0);

  const { packs, resolve } = useSearch(source, { query: '', mode: 'auto', scope: 'all' });
  const slow = useGlowFlag(loading);
  const { active: resolving, run: runGlow } = useGlowWait();

  useEffect(() => setCurrentId(id), [id]);

  useEffect(() => {
    if (!currentId) return;
    const current = (token.current += 1);
    setLoading(true);
    setFailed(false);
    source
      .getEntry(currentId)
      .then((found) => {
        if (current !== token.current) return;
        setEntry(found);
        setFailed(found === null);
        setLoading(false);
      })
      .catch(() => {
        if (current !== token.current) return;
        setEntry(null);
        setFailed(true);
        setLoading(false);
      });
  }, [source, currentId]);

  const onRelated = useCallback(
    async (term: string) => {
      try {
        const hit = await runGlow((async () => (await resolve(term, 'academic')) ?? (await resolve(term, 'all')))());
        if (!hit) {
          toast.show(`本地词库未收录「${term}」`);
          return;
        }
        setCurrentId(hit.id);
      } catch {
        toast.show('索引分片加载失败', { tone: 'error' });
      }
    },
    [resolve, runGlow],
  );

  const pack = entry ? packs.find((item) => item.id === entry.source.packId) : undefined;

  return (
    <div className="app-main__column entry-page">
      {slow || resolving ? <GlowLine variant="sweep" /> : null}
      <div className="entry-page__bar">
        <Link className="ghost-button" to="/">
          返回搜索
        </Link>
      </div>

      {loading ? (
        <div className="skeleton-list" aria-hidden="true">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      ) : null}

      {!loading && failed ? (
        <div className="no-result">
          <div className="no-result__title">词条不存在或词库已变更</div>
          <div className="no-result__actions">
            <Link className="ghost-button" to="/">
              回到搜索
            </Link>
          </div>
        </div>
      ) : null}

      {!loading && entry ? (
        <>
          <EntryBody
            entry={entry}
            packName={pack?.name ?? entry.source.packId}
            academic={pack?.academic ?? false}
            onRelated={onRelated}
          />
          <EntryActions
            entry={entry}
            offline={runtime !== null && !runtime.online}
            queue={runtime?.queue}
          />
        </>
      ) : null}
    </div>
  );
}
