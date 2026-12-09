import { useCallback, useEffect, useRef, useState } from 'react';
import { ImportDiffModal } from '../components/packs/ImportDiffModal';
import { PackCard } from '../components/packs/PackCard';
import { GlowLine } from '../components/shell/GlowLine';
import { toast } from '../components/shell/Toast';
import { useGlowFlag } from '../hooks/useGlowFlag';
import { useGlowWait } from '../hooks/useGlowWait';
import { bumpIndexEpoch } from '../modules/packs/indexEpoch';
import { httpPacksApi, type PacksApi } from '../modules/packs/packsApi';
import { useOptionalRuntime } from '../modules/runtime/RuntimeContext';
import { OFFLINE_REASON } from '../modules/runtime/mode';
import type { Entry, ImportPreview, InstalledPack, PackImportInput, PackManifest } from '../types';

export interface PacksPageProps {
  /** 注入词库接口；默认走本地服务 */
  api?: PacksApi;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '词库操作失败';
}

function isManifestLike(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Record<string, unknown>;
  return typeof raw.id === 'string' && typeof raw.sha256 === 'string' && typeof raw.version === 'string';
}

/** entries.json 是词条数组；合并文件里是 { entries: [...] } */
function readEntries(value: unknown): Entry[] | null {
  if (Array.isArray(value)) return value as Entry[];
  if (value && typeof value === 'object') {
    const inner = (value as Record<string, unknown>).entries;
    if (Array.isArray(inner)) return inner as Entry[];
  }
  return null;
}

function readManifest(value: unknown): PackManifest | null {
  if (isManifestLike(value)) return value as PackManifest;
  if (value && typeof value === 'object') {
    const inner = (value as Record<string, unknown>).manifest;
    if (isManifestLike(inner)) return inner as PackManifest;
  }
  return null;
}

/** manifest.json + entries.json 两个文件，或一个同时含 manifest 与 entries 的 JSON */
export async function readPackInput(files: File[]): Promise<PackImportInput> {
  if (files.length === 0) throw new Error('没有选中文件');
  if (files.length > 2) throw new Error('最多两个文件：manifest.json 与 entries.json');

  const parsed: { name: string; json: unknown }[] = [];
  for (const file of files) {
    try {
      parsed.push({ name: file.name, json: JSON.parse(await file.text()) });
    } catch {
      throw new Error(`不是合法的 JSON 文件：${file.name}`);
    }
  }

  if (parsed.length === 1) {
    const manifest = readManifest(parsed[0].json);
    const entries = readEntries(parsed[0].json);
    if (manifest && entries) return { manifest, entries };
    if (manifest) throw new Error('还缺 entries.json');
    if (entries) throw new Error('还缺 manifest.json');
    throw new Error('单个文件必须同时含 manifest 与 entries');
  }

  const manifestFile = parsed.find((item) => readManifest(item.json) !== null);
  const entriesFile = parsed.find((item) => item !== manifestFile && readEntries(item.json) !== null);
  if (!manifestFile || !entriesFile) {
    throw new Error('需要 manifest.json 与 entries.json，或一个同时含 manifest 与 entries 的 JSON 文件');
  }
  return { manifest: readManifest(manifestFile.json), entries: readEntries(entriesFile.json) };
}

/** 词库管理：清单、导入差异、启用与高亮开关、移除（PRD F8） */
export function PacksPage({ api = httpPacksApi }: PacksPageProps) {
  const runtime = useOptionalRuntime();
  const offline = runtime !== null && !runtime.online;

  const [packs, setPacks] = useState<InstalledPack[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ input: PackImportInput; preview: ImportPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const { active: glowing, run: runGlow } = useGlowWait();
  const loadingLine = useGlowFlag(loading);

  const load = useCallback(async () => {
    if (offline) {
      setPacks([]);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setPacks(await api.installed());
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

  const onFiles = useCallback(
    async (files: File[]) => {
      if (offline) {
        toast.show(OFFLINE_REASON.packImport, { tone: 'error' });
        return;
      }
      let input: PackImportInput;
      try {
        input = await readPackInput(files);
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
        return;
      }

      setBusy(true);
      try {
        const preview = await runGlow(api.preview(input));
        setPending({ input, preview });
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [api, offline, runGlow],
  );

  const onApply = useCallback(
    async (acknowledgeRisk: boolean) => {
      if (!pending) return;
      setBusy(true);
      try {
        const applied = await runGlow(api.apply({ ...pending.input, acknowledgeRisk }));
        bumpIndexEpoch();
        setPending(null);
        toast.show(
          applied.backup
            ? `已应用「${applied.pack.manifest.name}」v${applied.pack.manifest.version}，旧版本备份在 packs/${applied.backup}`
            : `已安装「${applied.pack.manifest.name}」v${applied.pack.manifest.version}`,
        );
        await load();
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [api, load, pending, runGlow],
  );

  const onToggle = useCallback(
    async (id: string, patch: { enabled?: boolean; highlight?: boolean }) => {
      setBusy(true);
      try {
        const next = await runGlow(api.setState(id, patch));
        bumpIndexEpoch();
        setPacks((prev) => prev.map((item) => (item.manifest.id === id ? next : item)));
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [api, runGlow],
  );

  const onRemove = useCallback(
    async (id: string) => {
      setBusy(true);
      try {
        const removed = await runGlow(api.remove(id));
        bumpIndexEpoch();
        const name = packs.find((item) => item.manifest.id === id)?.manifest.name ?? id;
        toast.show(
          removed.backup ? `已移除「${name}」，备份在 packs/${removed.backup}` : `已移除「${name}」`,
        );
        await load();
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [api, load, packs, runGlow],
  );

  return (
    <>
      {loadingLine || glowing || busy ? (
        <div className="topline">
          <GlowLine variant={loadingLine ? 'breath' : 'sweep'} />
        </div>
      ) : null}

      <div className="app-main__column">
        <header className="page-head">
          <div className="page-head__title">
            <h1>词库管理</h1>
            <span className="page-head__count">共 {packs.length} 个词库</span>
          </div>
          <div className="page-head__actions">
            <button
              type="button"
              className="ghost-button"
              disabled={offline}
              title={offline ? OFFLINE_REASON.packImport : undefined}
              onClick={() => fileRef.current?.click()}
            >
              导入词库
            </button>
            <input
              ref={fileRef}
              className="page-head__file"
              type="file"
              accept="application/json,.json"
              multiple
              aria-label="选择词库文件"
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = '';
                if (files.length > 0) void onFiles(files);
              }}
            />
          </div>
        </header>

        {offline ? (
          <div className="notice-band notice-band--inline" role="note">
            {OFFLINE_REASON.packImport}
          </div>
        ) : null}

        <div
          className="pack-drop"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            const files = [...event.dataTransfer.files];
            if (files.length > 0) void onFiles(files);
          }}
        >
          把 manifest.json 与 entries.json 拖到这里，或点「导入词库」选择文件
        </div>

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

        {loading && packs.length === 0 ? (
          <div className="skeleton-list" aria-hidden="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : null}

        {!loading && !error && packs.length === 0 ? (
          <div className="feedback-empty">
            {offline ? '离线时看不到电脑上的词库清单' : '还没有安装任何词库'}
          </div>
        ) : null}

        <div className="pack-list">
          {packs.map((pack) => (
            <PackCard
              key={pack.manifest.id}
              pack={pack}
              busy={busy}
              onToggleEnabled={(id, enabled) => void onToggle(id, { enabled })}
              onToggleHighlight={(id, highlight) => void onToggle(id, { highlight })}
              onRemove={(id) => void onRemove(id)}
            />
          ))}
        </div>
      </div>

      {pending ? (
        <ImportDiffModal
          preview={pending.preview}
          busy={busy}
          onApply={(acknowledgeRisk) => void onApply(acknowledgeRisk)}
          onClose={() => setPending(null)}
        />
      ) : null}
    </>
  );
}
