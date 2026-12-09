import { useCallback, useEffect, useState } from 'react';
import { FeedbackForm } from '../components/feedback/FeedbackForm';
import { FeedbackList } from '../components/feedback/FeedbackList';
import { GlowLine } from '../components/shell/GlowLine';
import { toast } from '../components/shell/Toast';
import { useGlowFlag } from '../hooks/useGlowFlag';
import { useGlowWait } from '../hooks/useGlowWait';
import { httpFeedbackApi, type FeedbackApi } from '../modules/feedback/feedbackApi';
import { useOptionalRuntime } from '../modules/runtime/RuntimeContext';
import { OFFLINE_REASON } from '../modules/runtime/mode';
import type { FeedbackState } from '../types';

export interface FeedbackPageProps {
  /** 注入反馈接口；默认走本地服务 */
  api?: FeedbackApi;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '反馈读取失败';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 反馈中心：文件路径与实时哈希、记录列表、导出（PRD F9） */
export function FeedbackPage({ api = httpFeedbackApi }: FeedbackPageProps) {
  const runtime = useOptionalRuntime();
  const offline = runtime !== null && !runtime.online;

  const [state, setState] = useState<FeedbackState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState<string | null>(null);

  const { active: busy, run: runGlow } = useGlowWait();
  const loadingLine = useGlowFlag(loading);

  const load = useCallback(async () => {
    if (offline) {
      setState(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    try {
      setState(await api.state());
      setError(null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }, [api, offline]);

  useEffect(() => {
    void load();
  }, [load]);

  const onExport = useCallback(async () => {
    try {
      const result = await runGlow(api.export());
      setExported(result.file);
      toast.show(`已导出到 ${result.file}`);
    } catch (err) {
      toast.show(messageOf(err), { tone: 'error', retry: () => void onExport() });
    }
  }, [api, runGlow]);

  const onCopy = useCallback(async () => {
    if (!state) return;
    try {
      await navigator.clipboard.writeText(state.path);
      toast.show('已复制文件路径');
    } catch {
      toast.show('复制失败，请手动选中路径复制', { tone: 'error' });
    }
  }, [state]);

  return (
    <>
      {loadingLine || busy ? (
        <div className="topline">
          <GlowLine variant={loadingLine ? 'breath' : 'sweep'} />
        </div>
      ) : null}

      <div className="app-main__column">
        <header className="page-head">
          <div className="page-head__title">
            <h1>反馈中心</h1>
            <span className="page-head__count">共 {state?.records.length ?? 0} 条</span>
          </div>
          <div className="page-head__actions">
            <button
              type="button"
              className="ghost-button"
              disabled={offline}
              title={offline ? OFFLINE_REASON.feedbackExport : undefined}
              onClick={() => void onExport()}
            >
              导出
            </button>
          </div>
        </header>

        {offline ? (
          <div className="notice-band notice-band--inline" role="note">
            {OFFLINE_REASON.feedbackExport}
            {runtime?.pending ? `；本机暂存 ${runtime.pending} 条，联网后自动补写` : ''}
          </div>
        ) : null}

        {error ? (
          <div className="no-result">
            <div className="no-result__title">{error}</div>
            <div className="no-result__actions">
              <button type="button" className="ghost-button" onClick={() => void load()}>
                重试
              </button>
            </div>
          </div>
        ) : null}

        {state ? (
          <section className="feedback-file" aria-label="反馈文件">
            <div className="feedback-file__row">
              <span className="feedback-file__label">文件</span>
              <code className="feedback-file__path" title={state.path}>
                {state.file}
              </code>
              <button type="button" className="ghost-button" onClick={() => void onCopy()}>
                复制路径
              </button>
            </div>
            <div className="feedback-file__row">
              <span className="feedback-file__label">SHA-256</span>
              <code className="feedback-file__hash">{state.sha256 ?? '文件尚未创建'}</code>
            </div>
            <div className="feedback-file__row">
              <span className="feedback-file__label">占用</span>
              <span>{formatBytes(state.bytes)}</span>
              {exported ? <span className="feedback-file__export">已导出 {exported}</span> : null}
            </div>
          </section>
        ) : null}

        <section className="feedback-new" aria-label="新建反馈">
          <h2 className="page-section__title">写一条反馈</h2>
          <FeedbackForm
            api={api}
            offline={offline}
            queue={runtime?.queue}
            onSubmitted={(next) => setState(next)}
          />
        </section>

        {state ? <FeedbackList records={state.records} malformed={state.malformed} /> : null}
      </div>
    </>
  );
}
