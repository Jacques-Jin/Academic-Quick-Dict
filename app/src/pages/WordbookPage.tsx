import { useCallback, useMemo, useRef, useState } from 'react';
import { GlowLine } from '../components/shell/GlowLine';
import { toast } from '../components/shell/Toast';
import { TagFilterBar } from '../components/wordbook/TagFilterBar';
import { TagManager } from '../components/wordbook/TagManager';
import { WordbookEmptyState } from '../components/wordbook/WordbookEmptyState';
import { WordbookRow } from '../components/wordbook/WordbookRow';
import { useGlowFlag } from '../hooks/useGlowFlag';
import { useGlowWait } from '../hooks/useGlowWait';
import { downloadJson, exportFileName } from '../lib/download';
import { filterWords } from '../modules/userdata/filterWords';
import { useWordbook } from '../modules/userdata/useUserData';
import type { ImportSummary, UserDataExport, WordSort } from '../types';

export interface WordbookPageProps {
  /** 平板端没有本地服务时走浏览器下载；测试里可注入 */
  download?: (filename: string, data: UserDataExport) => void;
}

/** 移除后给 3 s 撤销 */
const UNDO_MS = 3000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '生词本操作失败';
}

export function WordbookPage({ download = downloadJson }: WordbookPageProps) {
  const {
    items,
    tags,
    loading,
    error,
    refresh,
    unstar,
    restore,
    renameTag,
    deleteTag,
    exportAll,
    importAll,
  } = useWordbook();
  const [selected, setSelected] = useState<number[]>([]);
  const [sort, setSort] = useState<WordSort>('added');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [managing, setManaging] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const { active: busy, run: runGlow } = useGlowWait();
  const loadingLine = useGlowFlag(loading);

  const visible = useMemo(
    () => filterWords(items, { tagIds: selected, sort }),
    [items, selected, sort],
  );

  const toggleTag = useCallback((tagId: number) => {
    setSelected((prev) => (prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]));
  }, []);

  const onRemove = useCallback(
    (entryId: string) => {
      const item = items.find((entry) => entry.entryId === entryId);
      if (!item) return;
      void runGlow(unstar(entryId))
        .then(() => {
          toast.show(`已移除「${item.snapshot.term}」`, {
            durationMs: UNDO_MS,
            action: {
              label: '撤销',
              run: () => {
                void runGlow(restore(item)).then(() => toast.show(`已恢复「${item.snapshot.term}」`));
              },
            },
          });
        })
        .catch((err: unknown) => toast.show(messageOf(err), { tone: 'error' }));
    },
    [items, unstar, restore, runGlow],
  );

  const onRenameTag = useCallback(
    async (tagId: number, name: string) => {
      try {
        await runGlow(renameTag(tagId, name));
        toast.show(`已重命名为「${name}」`);
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      }
    },
    [renameTag, runGlow],
  );

  const onDeleteTag = useCallback(
    async (tagId: number) => {
      const tag = tags.find((item) => item.id === tagId);
      try {
        await runGlow(deleteTag(tagId));
        setSelected((prev) => prev.filter((id) => id !== tagId));
        toast.show(`已删除 tag「${tag?.name ?? tagId}」`);
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      }
    },
    [deleteTag, tags, runGlow],
  );

  const onExport = useCallback(async () => {
    try {
      const result = await runGlow(exportAll());
      if (result.file) {
        toast.show(`已导出到 ${result.file}`);
      } else {
        download(exportFileName(), result.data);
        toast.show('已导出到浏览器下载目录');
      }
    } catch (err) {
      toast.show(messageOf(err), { tone: 'error', retry: () => void onExport() });
    }
  }, [exportAll, runGlow, download]);

  const onImportFile = useCallback(
    async (file: File) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        toast.show('不是合法的 JSON 文件', { tone: 'error' });
        return;
      }
      try {
        const result = await runGlow(importAll(parsed));
        setSummary(result);
        toast.show(`导入完成：生词 +${result.words.added}，覆盖 ${result.words.updated}`);
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      }
    },
    [importAll, runGlow],
  );

  return (
    <>
      {loadingLine || busy ? (
        <div className="topline">
          <GlowLine variant={loadingLine ? 'breath' : 'sweep'} />
        </div>
      ) : null}

      <div className="app-main__column">
        <header className="wordbook-head">
          <div className="wordbook-head__title">
            <h1>生词本</h1>
            <span className="wordbook-head__count">共 {items.length} 词</span>
          </div>
          <div className="wordbook-head__actions">
            <div className="sort-switch" role="group" aria-label="排序">
              <button
                type="button"
                className={sort === 'added' ? 'sort-switch__item sort-switch__item--on' : 'sort-switch__item'}
                aria-pressed={sort === 'added'}
                onClick={() => setSort('added')}
              >
                加入时间
              </button>
              <button
                type="button"
                className={sort === 'alpha' ? 'sort-switch__item sort-switch__item--on' : 'sort-switch__item'}
                aria-pressed={sort === 'alpha'}
                onClick={() => setSort('alpha')}
              >
                字母
              </button>
            </div>
            <button type="button" className="ghost-button" onClick={() => void onExport()}>
              导出
            </button>
            <button type="button" className="ghost-button" onClick={() => fileRef.current?.click()}>
              导入
            </button>
            <button
              type="button"
              className="ghost-button"
              aria-pressed={managing}
              onClick={() => setManaging((prev) => !prev)}
            >
              管理 tag
            </button>
            <input
              ref={fileRef}
              className="wordbook-head__file"
              type="file"
              accept="application/json,.json"
              aria-label="选择导入文件"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void onImportFile(file);
              }}
            />
          </div>
        </header>

        <TagFilterBar
          tags={tags}
          selected={selected}
          onToggle={toggleTag}
          onClear={() => setSelected([])}
        />

        {managing ? (
          <TagManager tags={tags} onRename={onRenameTag} onDelete={onDeleteTag} />
        ) : null}

        {summary ? (
          <div className="import-summary" role="status">
            <div className="import-summary__line">
              生词 +{summary.words.added} / 覆盖 {summary.words.updated}；tag +{summary.tags.added} /
              覆盖 {summary.tags.updated}；关联 +{summary.entryTags.added}；设置 +
              {summary.settings.added} / 覆盖 {summary.settings.updated}；最近查询 +
              {summary.recent.added}
            </div>
            {summary.conflicts.length > 0 ? (
              <ul className="import-summary__conflicts">
                {summary.conflicts.map((conflict) => (
                  <li key={`${conflict.kind}:${conflict.key}`}>
                    {conflict.kind === 'word' ? '生词' : conflict.kind === 'tag' ? 'tag' : '设置'}「
                    {conflict.key}」：{conflict.detail}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="import-summary__line">没有冲突项</div>
            )}
            <button type="button" className="ghost-button" onClick={() => setSummary(null)}>
              关闭摘要
            </button>
          </div>
        ) : null}

        {error ? (
          <div className="no-result">
            <div className="no-result__title">{error}</div>
            <div className="no-result__actions">
              <button type="button" className="ghost-button" onClick={() => void refresh()}>
                重试
              </button>
            </div>
          </div>
        ) : null}

        {loading && items.length === 0 ? (
          <div className="skeleton-list" aria-hidden="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : null}

        {!loading && !error && items.length === 0 ? <WordbookEmptyState filtered={false} /> : null}

        {!error && items.length > 0 && visible.length === 0 ? (
          <WordbookEmptyState filtered onClearFilter={() => setSelected([])} />
        ) : null}

        {visible.length > 0 ? (
          <div className="word-list">
            {visible.map((item) => (
              <WordbookRow key={item.entryId} item={item} onRemove={onRemove} />
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
