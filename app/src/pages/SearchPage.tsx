import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { EntryActions } from '../components/entry/EntryActions';
import { EntryDrawer } from '../components/entry/EntryDrawer';
import { FeedbackForm } from '../components/feedback/FeedbackForm';
import { GlowLine } from '../components/shell/GlowLine';
import { toast } from '../components/shell/Toast';
import { ModeChips } from '../components/search/ModeChips';
import { RecentList } from '../components/search/RecentList';
import { SearchBar } from '../components/search/SearchBar';
import { SUGGESTION_LIST_ID, SuggestionList, suggestionId } from '../components/search/SuggestionList';
import { FOCUS_SEARCH_EVENT, useEscapeChain } from '../hooks/useGlobalShortcuts';
import { useGlowFlag } from '../hooks/useGlowFlag';
import { useGlowWait } from '../hooks/useGlowWait';
import { httpFeedbackApi, type FeedbackApi } from '../modules/feedback/feedbackApi';
import { useDictionarySource } from '../modules/packs/SourceContext';
import { useOptionalRuntime } from '../modules/runtime/RuntimeContext';
import type { SearchScope } from '../modules/search/engine';
import { useSearch } from '../modules/search/useSearch';
import { useRecentQueries } from '../modules/userdata/useUserData';
import type { Entry, SearchHit, SearchMode } from '../types';

const EXAMPLES = ['EEG', 'jsj', 'BCI'];

export interface SearchPageProps {
  /** 注入反馈接口；默认走本地服务 */
  feedbackApi?: FeedbackApi;
}

export function SearchPage({ feedbackApi = httpFeedbackApi }: SearchPageProps) {
  const source = useDictionarySource();
  const runtime = useOptionalRuntime();
  const offline = runtime !== null && !runtime.online;
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<SearchMode>('auto');
  const [scope, setScope] = useState<SearchScope>('academic');
  const [hold, setHold] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const { items: recent, push: pushRecent } = useRecentQueries();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [entryLoading, setEntryLoading] = useState(false);
  const [missingOpen, setMissingOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const entryToken = useRef(0);
  const prevHits = useRef<SearchHit[] | null>(null);

  const { status, packs, hits, searching, error, hint, debouncedQuery, reload, resolve } = useSearch(source, {
    query,
    mode,
    scope,
    hold,
  });
  const { active: glowActive, run: runGlow } = useGlowWait();
  const loadingLine = useGlowFlag(status === 'loading');
  const searchLine = useGlowFlag(searching);

  const hasFallback = useMemo(() => packs.some((pack) => !pack.academic && pack.enabled), [packs]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onFocusSearch = () => {
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener(FOCUS_SEARCH_EVENT, onFocusSearch);
    return () => window.removeEventListener(FOCUS_SEARCH_EVENT, onFocusSearch);
  }, []);

  useEffect(() => {
    if (prevHits.current === hits) return;
    prevHits.current = hits;
    setActiveIndex(-1);
    setListOpen(hits.length > 0);
  }, [hits]);

  const openEntry = useCallback(
    async (id: string, recentTerm: string) => {
      const token = (entryToken.current += 1);
      setEntryLoading(true);
      try {
        const found = await runGlow(source.getEntry(id));
        if (token !== entryToken.current) return;
        if (!found) {
          setEntry(null);
          toast.show('词条不存在或词库已变更', { tone: 'error' });
          return;
        }
        setEntry(found);
        const term = recentTerm.trim();
        if (term) void pushRecent(term);
      } catch {
        if (token !== entryToken.current) return;
        toast.show('词条读取失败', { tone: 'error', retry: () => void openEntry(id, recentTerm) });
      } finally {
        if (token === entryToken.current) setEntryLoading(false);
      }
    },
    [source, runGlow, pushRecent],
  );

  const openHit = useCallback(
    (hit: SearchHit) => {
      void openEntry(hit.id, query);
    },
    [openEntry, query],
  );

  const openRelated = useCallback(
    async (term: string) => {
      setQuery(term);
      setHold(false);
      try {
        const hit = await runGlow(
          (async () => (await resolve(term, 'academic')) ?? (await resolve(term, 'all')))(),
        );
        if (!hit) {
          toast.show(`本地词库未收录「${term}」`);
          return;
        }
        setScope(hit.academic ? 'academic' : 'all');
        await openEntry(hit.id, term);
      } catch {
        toast.show('索引分片加载失败', { tone: 'error', retry: () => void openRelated(term) });
      }
    },
    [resolve, openEntry, runGlow],
  );

  const closeDrawer = useCallback(() => {
    entryToken.current += 1;
    setEntry(null);
    setEntryLoading(false);
  }, []);

  const onEscape = useCallback(() => {
    if (listOpen) {
      setListOpen(false);
      return true;
    }
    if (entry || entryLoading) {
      closeDrawer();
      return true;
    }
    return false;
  }, [listOpen, entry, entryLoading, closeDrawer]);

  useEscapeChain(onEscape);

  const onChange = useCallback((value: string) => {
    setQuery(value);
    setHold(false);
    if (!value.trim()) setScope('academic');
  }, []);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'ArrowDown') {
        if (hits.length === 0) return;
        event.preventDefault();
        setListOpen(true);
        setActiveIndex((index) => (index + 1) % hits.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        if (hits.length === 0) return;
        event.preventDefault();
        setListOpen(true);
        setActiveIndex((index) => (index <= 0 ? hits.length - 1 : index - 1));
        return;
      }
      if (event.key === 'Tab') {
        if (hits.length === 0) return;
        event.preventDefault();
        const delta = event.shiftKey ? -1 : 1;
        const next = (activeIndex + delta + hits.length) % hits.length;
        setActiveIndex(next);
        setQuery(hits[next].term);
        setHold(true);
        setListOpen(true);
        return;
      }
      if (event.key === 'Enter') {
        const hit = hits[activeIndex] ?? hits[0];
        if (!hit) return;
        event.preventDefault();
        openHit(hit);
      }
    },
    [hits, activeIndex, openHit],
  );

  const trimmed = query.trim();
  const settled = debouncedQuery === query;

  // 换了查询词就收起缺词表单，避免把上一个词的反馈提交出去
  useEffect(() => {
    setMissingOpen(false);
  }, [trimmed]);

  const showSkeleton = status === 'loading' || searching;
  const showList = !showSkeleton && listOpen && hits.length > 0;
  const showNoResult = status === 'ready' && !searching && settled && trimmed !== '' && hits.length === 0;
  const showEmpty = status !== 'error' && trimmed === '';
  // 框内灰字补全：跟着当前选中行走，没选中时按第一条（与 Tab 回填的口径一致）
  const completion = showList ? (hits[activeIndex] ?? hits[0]).term : '';

  return (
    <>
      {loadingLine || searchLine || glowActive ? (
        <div className="topline">
          <GlowLine variant={loadingLine ? 'breath' : 'sweep'} />
        </div>
      ) : null}

      <div className="app-main__column">
        <SearchBar
          value={query}
          onChange={onChange}
          onKeyDown={onKeyDown}
          inputRef={inputRef}
          expanded={showList}
          controls={showList ? SUGGESTION_LIST_ID : undefined}
          activeId={showList && activeIndex >= 0 ? suggestionId(activeIndex) : undefined}
          completion={completion}
        />
        <ModeChips mode={mode} hint={hint} onChange={setMode} />

        {status === 'error' ? (
          <div className="no-result">
            <div className="no-result__title">{error ?? '索引加载失败'}</div>
            <div className="no-result__actions">
              <button type="button" className="ghost-button" onClick={reload}>
                重试连接
              </button>
            </div>
          </div>
        ) : null}

        {showSkeleton ? (
          <div className="skeleton-list" aria-hidden="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : null}

        {showList ? (
          <>
            {scope === 'all' ? (
              <div className="notice-band notice-band--inline" role="note">
                通用释义 · 已包含 ECDICT 兜底词库
              </div>
            ) : null}
            <SuggestionList hits={hits} activeIndex={activeIndex} query={query} onPick={openHit} />
          </>
        ) : null}

        {showNoResult ? (
          <div className="no-result">
            <div className="no-result__title">
              {scope === 'academic' ? `本地词库未收录「${trimmed}」` : `ECDICT 也未收录「${trimmed}」`}
            </div>
            <div className="no-result__actions">
              {scope === 'academic' && hasFallback ? (
                <button type="button" className="ghost-button" onClick={() => setScope('all')}>
                  用 ECDICT 兜底查询
                </button>
              ) : null}
              <button type="button" className="ghost-button" onClick={() => setMissingOpen(true)}>
                提交缺词反馈
              </button>
            </div>
            {missingOpen ? (
              <FeedbackForm
                missingTerm={trimmed}
                api={feedbackApi}
                offline={offline}
                queue={runtime?.queue}
                onCancel={() => setMissingOpen(false)}
                onSubmitted={() => setMissingOpen(false)}
              />
            ) : null}
          </div>
        ) : null}

        {showEmpty ? (
          <div className="empty-state">
            <RecentList
              items={recent}
              onPick={(term) => {
                setQuery(term);
                setHold(false);
              }}
            />
            <div className="empty-state__row">
              <span>试试</span>
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  className="recent-chip"
                  onClick={() => {
                    setQuery(example);
                    setHold(false);
                  }}
                >
                  {example}
                </button>
              ))}
            </div>
            {recent.length > 0 ? (
              <div className="empty-state__row">
                <Link className="ghost-button" to="/wordbook">
                  打开生词本
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <EntryDrawer
        entry={entry}
        loading={entryLoading}
        packs={packs}
        onClose={closeDrawer}
        onRelated={openRelated}
        actions={
          entry ? (
            <EntryActions entry={entry} feedbackApi={feedbackApi} offline={offline} queue={runtime?.queue} />
          ) : null
        }
      />
    </>
  );
}
