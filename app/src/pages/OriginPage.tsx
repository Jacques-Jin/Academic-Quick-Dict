import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HitGroup } from '../components/origin/HitGroup';
import { ScanProgress } from '../components/origin/ScanProgress';
import { ScanSettingsModal, type ScanSettings } from '../components/origin/ScanSettingsModal';
import { StatsBar, formatCachedAt } from '../components/origin/StatsBar';
import { GlowLine } from '../components/shell/GlowLine';
import { toast } from '../components/shell/Toast';
import { useGlowFlag } from '../hooks/useGlowFlag';
import { useGlowWait } from '../hooks/useGlowWait';
import { parseRootsSetting, serializeRootsSetting } from '../lib/scanRoots';
import { getLastResult, setLastResult } from '../modules/origin/lastResult';
import { httpScanApi, type ScanApi } from '../modules/origin/scanApi';
import { sortHits, type HitSort } from '../modules/origin/sortHits';
import { useDictionarySource } from '../modules/packs/SourceContext';
import { useOptionalRuntime } from '../modules/runtime/RuntimeContext';
import { OFFLINE_REASON } from '../modules/runtime/mode';
import { useUserDataRepo } from '../modules/userdata/UserDataContext';
import type { ScanDoneEvent, ScanHitsResult, ScanMeta, ScanProgressEvent } from '../types';

const SETTING_ROOTS = 'scan_roots';
const SETTING_ROOT = 'scan_root';
const SETTING_MD = 'scan_md';

const SORTS: { key: HitSort; label: string }[] = [
  { key: 'doc', label: '按文献' },
  { key: 'count', label: '按命中数' },
  { key: 'page', label: '按页码' },
];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '出处查询失败';
}

export interface OriginPageProps {
  /** 注入扫描接口；默认走本地服务 */
  scanApi?: ScanApi;
}

/** `/origin?entry=<词条 id>&term=<词>`：这个词在我的文献里出现在哪（PRD F5） */
export function OriginPage({ scanApi = httpScanApi }: OriginPageProps) {
  const [params, setParams] = useSearchParams();
  const repo = useUserDataRepo();
  const source = useDictionarySource();
  const runtime = useOptionalRuntime();
  const offline = runtime !== null && !runtime.online;

  const entryParam = params.get('entry') ?? '';
  const termParam = params.get('term') ?? '';

  const [settings, setSettings] = useState<ScanSettings>({ roots: [], includeMd: true });
  const [meta, setMeta] = useState<ScanMeta | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [term, setTerm] = useState(termParam);
  const [input, setInput] = useState(termParam);
  // 没有带词进来时沿用上一次的结果（保留单次结果）
  const [result, setResult] = useState<ScanHitsResult | null>(() => (termParam ? null : getLastResult()));
  const [querying, setQuerying] = useState(false);
  const [sortBy, setSortBy] = useState<HitSort>('doc');

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgressEvent | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const { active: busy, run: runGlow } = useGlowWait();
  const metaLine = useGlowFlag(metaLoading);
  const queryToken = useRef(0);
  const scanAbort = useRef<AbortController | null>(null);

  const scanQuery = useMemo(
    () => ({ roots: settings.roots, md: settings.includeMd }),
    [settings.roots, settings.includeMd],
  );

  const loadMeta = useCallback(async () => {
    if (offline) {
      setMeta(null);
      setMetaError(null);
      setMetaLoading(false);
      return;
    }
    setMetaLoading(true);
    try {
      const next = await scanApi.meta(scanQuery);
      setMeta(next);
      setMetaError(null);
    } catch (error) {
      setMetaError(messageOf(error));
    } finally {
      setMetaLoading(false);
    }
  }, [offline, scanApi, scanQuery]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  // 离开页面时断开扫描流，服务端随之取消
  useEffect(() => () => scanAbort.current?.abort(), []);

  useEffect(() => {
    let cancelled = false;
    void repo
      .listSettings()
      .then((all) => {
        if (cancelled) return;
        setSettings({
          roots: parseRootsSetting(all[SETTING_ROOTS], all[SETTING_ROOT]),
          includeMd: (all[SETTING_MD] ?? 'true') !== 'false',
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [repo]);

  // 从词条详情进来时先按 id 取词形
  useEffect(() => {
    if (!entryParam || termParam) return;
    let cancelled = false;
    void source
      .getEntry(entryParam)
      .then((entry) => {
        if (cancelled) return;
        if (!entry) {
          toast.show('词条不存在或词库已变更', { tone: 'error' });
          return;
        }
        setTerm(entry.term);
        setInput(entry.term);
      })
      .catch(() => {
        if (!cancelled) toast.show('词条读取失败', { tone: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [entryParam, termParam, source]);

  const runQuery = useCallback(
    async (target: string) => {
      const key = target.trim();
      if (!key) {
        setResult(null);
        setLastResult(null);
        return;
      }
      if (offline) return;
      const token = (queryToken.current += 1);
      setQuerying(true);
      try {
        const found = await runGlow(scanApi.hits(key));
        if (token !== queryToken.current) return;
        setResult(found);
        setLastResult(found);
      } catch (error) {
        if (token !== queryToken.current) return;
        toast.show(messageOf(error), { tone: 'error', retry: () => void runQuery(key) });
      } finally {
        if (token === queryToken.current) setQuerying(false);
      }
    },
    [offline, scanApi, runGlow],
  );

  useEffect(() => {
    if (!term.trim() || offline) return;
    void runQuery(term);
  }, [term, offline, runQuery]);

  const startScan = useCallback(
    async (incremental: boolean) => {
      if (scanAbort.current) return;
      const controller = new AbortController();
      scanAbort.current = controller;
      setScanning(true);
      setProgress(null);

      try {
        await scanApi.stream(
          { ...scanQuery, incremental },
          (event) => {
            if (event.event === 'progress') {
              setProgress(event.data as ScanProgressEvent);
              return;
            }
            if (event.event === 'done') {
              const done = event.data as ScanDoneEvent;
              toast.show(`扫描完成：${done.stats.scanned} 篇，命中文献 ${done.stats.docs_hit} 篇`);
              return;
            }
            if (event.event === 'cancelled') {
              toast.show('已取消，已完成文档的缓存保留');
              return;
            }
            if (event.event === 'error') {
              const message = (event.data as { message?: string } | null)?.message ?? '扫描失败';
              toast.show(message, { tone: 'error' });
            }
          },
          controller.signal,
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          toast.show(messageOf(error), { tone: 'error', retry: () => void startScan(incremental) });
        }
      } finally {
        scanAbort.current = null;
        setScanning(false);
        setProgress(null);
        await loadMeta();
        if (term.trim()) await runQuery(term);
      }
    },
    [scanApi, scanQuery, loadMeta, runQuery, term],
  );

  const cancelScan = useCallback(async () => {
    try {
      await scanApi.cancel();
    } catch (error) {
      toast.show(messageOf(error), { tone: 'error' });
    }
  }, [scanApi]);

  const saveSettings = useCallback(
    async (next: ScanSettings) => {
      setSettings(next);
      setSettingsOpen(false);
      try {
        await runGlow(
          (async () => {
            await repo.setSetting(SETTING_ROOTS, serializeRootsSetting(next.roots));
            await repo.setSetting(SETTING_MD, String(next.includeMd));
          })(),
        );
        toast.show('扫描设置已保存');
      } catch (error) {
        toast.show(messageOf(error), { tone: 'error' });
      }
    },
    [repo, runGlow],
  );

  const submitTerm = useCallback(
    (value: string) => {
      const key = value.trim();
      setTerm(key);
      setParams(key ? { term: key } : {}, { replace: true });
      if (!key) {
        setResult(null);
        setLastResult(null);
      }
    },
    [setParams],
  );

  const groups = useMemo(() => sortHits(result?.hits ?? [], sortBy), [result, sortBy]);
  const pending = meta ? meta.pending.added + meta.pending.changed + meta.pending.removed : 0;
  const cached = meta?.cachedAt ?? null;

  return (
    <>
      {metaLine || busy ? (
        <div className="topline">
          <GlowLine variant={metaLine ? 'breath' : 'sweep'} />
        </div>
      ) : null}

      <div className="app-main__column origin-page">
        <header className="origin-head">
          <div className="origin-head__title">
            <h1>出处查询</h1>
            {term ? <span className="origin-head__term">{term}</span> : null}
          </div>
          <div className="origin-head__actions">
            <button
              type="button"
              className="ghost-button"
              disabled={scanning || offline}
              title={offline ? OFFLINE_REASON.origin : undefined}
              onClick={() => void startScan(true)}
            >
              {cached ? '增量扫描' : '开始扫描'}
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={scanning || offline}
              title={offline ? OFFLINE_REASON.origin : undefined}
              onClick={() => void startScan(false)}
            >
              重扫
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={offline}
              title={offline ? OFFLINE_REASON.origin : undefined}
              onClick={() => setSettingsOpen(true)}
            >
              扫描设置
            </button>
          </div>
        </header>

        {offline ? (
          <div className="notice-band notice-band--inline" role="note">
            {OFFLINE_REASON.origin}
          </div>
        ) : null}

        <form
          className="origin-query"
          onSubmit={(event) => {
            event.preventDefault();
            submitTerm(input);
          }}
        >
          <input
            className="origin-query__input"
            type="text"
            value={input}
            placeholder="输入要查出处的词"
            aria-label="要查出处的词"
            disabled={offline}
            onChange={(event) => setInput(event.target.value)}
          />
          <button type="submit" className="ghost-button" disabled={offline}>
            查询
          </button>
        </form>

        {scanning ? <ScanProgress progress={progress} onCancel={() => void cancelScan()} /> : null}

        {metaError ? (
          <div className="no-result">
            <div className="no-result__title">{metaError}</div>
            <div className="no-result__actions">
              <button type="button" className="ghost-button" onClick={() => void loadMeta()}>
                重试
              </button>
            </div>
          </div>
        ) : null}

        {meta ? <StatsBar meta={meta} cachedAt={result?.cachedAt ?? null} /> : null}

        {!scanning && pending > 0 ? (
          <div className="notice-band notice-band--inline" role="note">
            文献有变化：新增 {meta?.pending.added} / 修改 {meta?.pending.changed} / 删除 {meta?.pending.removed}
            <button type="button" className="ghost-button" onClick={() => void startScan(true)}>
              增量扫描
            </button>
          </div>
        ) : null}

        {!offline && !cached && !scanning ? (
          <div className="no-result">
            <div className="no-result__title">还没有扫描过文献</div>
            <div className="no-result__actions">
              <button type="button" className="ghost-button" onClick={() => void startScan(true)}>
                开始扫描
              </button>
            </div>
          </div>
        ) : null}

        {!offline && querying ? (
          <div className="skeleton-list" aria-hidden="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : null}

        {!offline && !querying && result && result.total === 0 ? (
          <div className="no-result">
            <div className="no-result__title">本地文献里没有出现「{result.term}」</div>
          </div>
        ) : null}

        {!offline && !querying && result && result.total > 0 ? (
          <>
            <div className="origin-result-bar">
              <span>
                共 {result.total} 处，查询 {result.elapsedMs} ms，缓存于 {formatCachedAt(result.cachedAt)}
              </span>
              <div className="sort-switch" role="group" aria-label="排序">
                {SORTS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={sortBy === item.key ? 'sort-switch__item sort-switch__item--on' : 'sort-switch__item'}
                    aria-pressed={sortBy === item.key}
                    onClick={() => setSortBy(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="hit-groups">
              {groups.map((group) => (
                <HitGroup key={group.key} group={group} />
              ))}
            </div>
          </>
        ) : null}
      </div>

      <ScanSettingsModal
        open={settingsOpen}
        value={settings}
        onSave={(next) => void saveSettings(next)}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}
