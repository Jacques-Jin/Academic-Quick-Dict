import { useCallback, useEffect, useRef, useState } from 'react';
import { RootListEditor } from '../components/origin/RootListEditor';
import { GlowLine } from '../components/shell/GlowLine';
import { toast } from '../components/shell/Toast';
import { useGlowFlag } from '../hooks/useGlowFlag';
import { useGlowWait } from '../hooks/useGlowWait';
import { downloadJson, exportFileName } from '../lib/download';
import { findRootOverlaps } from '../lib/scanRoots';
import { httpSettingsApi, type SettingsApi } from '../modules/settings/settingsApi';
import { useSettings } from '../modules/settings/store';
import { useOptionalRuntime } from '../modules/runtime/RuntimeContext';
import { useInstallPrompt } from '../pwa/installPrompt';
import { useUserDataRepo } from '../modules/userdata/UserDataContext';
import type { CacheInfo, ImportSummary, OcrAssets, Settings, UserDataExport } from '../types';

export interface SettingsPageProps {
  /** 注入设置接口；默认走本地服务 */
  api?: SettingsApi;
  /** 平板端没有本地服务时走浏览器下载；测试里可注入 */
  download?: (filename: string, data: UserDataExport) => void;
}

const MOTIONS: { key: Settings['motion']; label: string; hint: string }[] = [
  { key: 'standard', label: '标准', hint: '扫线、闪光、滑入齐全' },
  { key: 'reduced', label: '减弱', hint: '只保留淡入，等效系统的「减少动态效果」' },
  { key: 'off', label: '关闭', hint: '不做任何过渡' },
];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '设置操作失败';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 设置：服务、OCR 质量、扫描范围、动效、缓存、数据导出导入（PRD F10） */
export function SettingsPage({ api = httpSettingsApi, download = downloadJson }: SettingsPageProps) {
  const { settings, error: settingsError, set } = useSettings();
  const repo = useUserDataRepo();
  const runtime = useOptionalRuntime();
  const { available: canInstall, install } = useInstallPrompt();

  const [serviceUrl, setServiceUrl] = useState(settings.service_url);
  const [roots, setRoots] = useState<string[]>(settings.scan_roots);
  const [assets, setAssets] = useState<OcrAssets | null>(null);
  const [cache, setCache] = useState<CacheInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const { active: busy, run: runGlow } = useGlowWait();
  const loadingLine = useGlowFlag(loading);
  const rootsBlocked = findRootOverlaps(roots).length > 0;

  useEffect(() => setServiceUrl(settings.service_url), [settings.service_url]);
  useEffect(() => setRoots(settings.scan_roots), [settings.scan_roots]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextAssets, nextCache] = await Promise.all([api.ocrAssets(), api.cache()]);
      setAssets(nextAssets);
      setCache(nextCache);
    } catch {
      // 服务没起来时设置页仍要可用，只是不显示占用与模型状态
      setAssets(null);
      setCache(null);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(
    async (key: keyof Settings, value: Settings[keyof Settings]) => {
      try {
        await set(key, value as never);
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      }
    },
    [set],
  );

  const onTest = useCallback(async () => {
    try {
      const health = await runGlow(api.health());
      toast.show(`服务在线（v${health.version}）`);
    } catch (err) {
      toast.show(messageOf(err), { tone: 'error', retry: () => void onTest() });
    }
  }, [api, runGlow]);

  const onClearCache = useCallback(async () => {
    try {
      const next = await runGlow(api.clearCache());
      setCache(next);
      toast.show('已清除扫描缓存');
    } catch (err) {
      toast.show(messageOf(err), { tone: 'error' });
    }
  }, [api, runGlow]);

  const onExport = useCallback(async () => {
    try {
      const result = await runGlow(repo.exportAll());
      if (result.file) {
        toast.show(`已导出到 ${result.file}`);
      } else {
        download(exportFileName(), result.data);
        toast.show('已导出到浏览器下载目录');
      }
    } catch (err) {
      toast.show(messageOf(err), { tone: 'error', retry: () => void onExport() });
    }
  }, [download, repo, runGlow]);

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
        const result = await runGlow(repo.importAll(parsed));
        setSummary(result);
        toast.show(`导入完成：生词 +${result.words.added}，覆盖 ${result.words.updated}`);
      } catch (err) {
        toast.show(messageOf(err), { tone: 'error' });
      }
    },
    [repo, runGlow],
  );

  const standardMissing = assets !== null && !assets.standard.present;

  const onInstall = useCallback(async () => {
    const outcome = await install();
    if (outcome === 'accepted') toast.show('已添加到主屏');
    if (outcome === 'unavailable') {
      toast.show('当前浏览器没有安装入口，请用浏览器菜单里的「添加到主屏幕」', { tone: 'error' });
    }
  }, [install]);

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
            <h1>设置</h1>
          </div>
        </header>

        {settingsError ? (
          <div className="notice-band notice-band--error" role="alert">
            {settingsError}
          </div>
        ) : null}

        <section className="settings-section" aria-label="服务">
          <h2 className="page-section__title">服务</h2>
          <label className="settings-field">
            <span>服务地址</span>
            <input
              type="text"
              value={serviceUrl}
              placeholder="留空表示同源"
              onChange={(event) => setServiceUrl(event.target.value)}
            />
          </label>
          <div className="settings-actions">
            <button
              type="button"
              className="ghost-button"
              onClick={() => void save('service_url', serviceUrl.trim())}
            >
              保存地址
            </button>
            <button type="button" className="ghost-button" onClick={() => void onTest()}>
              测试连接
            </button>
          </div>
        </section>

        <section className="settings-section" aria-label="OCR 质量">
          <h2 className="page-section__title">OCR 质量</h2>
          <div className="settings-radios" role="radiogroup" aria-label="OCR 质量">
            <label className="settings-radio">
              <input
                type="radio"
                name="ocr_quality"
                value="quantized"
                checked={settings.ocr_quality === 'quantized'}
                onChange={() => void save('ocr_quality', 'quantized')}
              />
              <span>
                量化（best_int，约 4.7 MB）
                {assets?.quantized.present ? ` · 已就绪 ${formatBytes(assets.quantized.bytes)}` : ''}
              </span>
            </label>
            <label className="settings-radio">
              <input
                type="radio"
                name="ocr_quality"
                value="standard"
                checked={settings.ocr_quality === 'standard'}
                disabled={standardMissing}
                onChange={() => void save('ocr_quality', 'standard')}
              />
              <span>
                标准（约 31 MB）
                {assets?.standard.present ? ` · 已就绪 ${formatBytes(assets.standard.bytes)}` : ''}
              </span>
            </label>
          </div>
          {standardMissing ? (
            <p className="settings-hint">标准档模型未放在 public/ocr/standard/，该档暂不可选。</p>
          ) : null}
        </section>

        <section className="settings-section" aria-label="扫描">
          <h2 className="page-section__title">扫描</h2>
          <div className="settings-field">
            <span>语料根目录列表</span>
            <RootListEditor roots={roots} onChange={setRoots} />
          </div>
          <div className="settings-actions">
            <button
              type="button"
              className="ghost-button"
              disabled={rootsBlocked}
              title={rootsBlocked ? '先处理上面的包含关系再保存' : undefined}
              onClick={() =>
                void save(
                  'scan_roots',
                  roots.map((root) => root.trim()).filter((root) => root !== ''),
                )
              }
            >
              保存目录
            </button>
          </div>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={settings.scan_md}
              onChange={(event) => void save('scan_md', event.target.checked)}
            />
            <span>同时扫描 .md（默认开，计入扫描数）</span>
          </label>
          <label className="settings-check settings-check--disabled">
            <input type="checkbox" checked={false} disabled />
            <span>扫描版 PDF 的 OCR（后续版本）</span>
          </label>
        </section>

        <section className="settings-section" aria-label="动效">
          <h2 className="page-section__title">动效</h2>
          <div className="settings-radios" role="radiogroup" aria-label="动效">
            {MOTIONS.map((item) => (
              <label key={item.key} className="settings-radio">
                <input
                  type="radio"
                  name="motion"
                  value={item.key}
                  checked={settings.motion === item.key}
                  onChange={() => void save('motion', item.key)}
                />
                <span>
                  {item.label}（{item.hint}）
                </span>
              </label>
            ))}
          </div>
        </section>

        <section className="settings-section" aria-label="缓存">
          <h2 className="page-section__title">扫描缓存</h2>
          <p className="settings-hint">
            占用：{cache ? formatBytes(cache.bytes) : '读取失败'}
            {cache ? `（${cache.files.length} 个文件）` : ''}
          </p>
          <div className="settings-actions">
            <button type="button" className="ghost-button" onClick={() => void onClearCache()}>
              清除扫描缓存
            </button>
          </div>
        </section>

        <section className="settings-section" aria-label="数据">
          <h2 className="page-section__title">数据</h2>
          <div className="settings-actions">
            <button type="button" className="ghost-button" onClick={() => void onExport()}>
              导出用户数据
            </button>
            <button type="button" className="ghost-button" onClick={() => fileRef.current?.click()}>
              导入用户数据
            </button>
            <input
              ref={fileRef}
              className="page-head__file"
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
          {summary ? (
            <p className="settings-hint">
              生词 +{summary.words.added} / 覆盖 {summary.words.updated}；tag +{summary.tags.added} / 覆盖{' '}
              {summary.tags.updated}；关联 +{summary.entryTags.added}；设置 +{summary.settings.added} / 覆盖{' '}
              {summary.settings.updated}；最近查询 +{summary.recent.added}
            </p>
          ) : null}
        </section>

        <section className="settings-section" aria-label="平板离线副本">
          <h2 className="page-section__title">平板离线副本</h2>
          <p className="settings-hint">
            离线副本的生词本与 tag 存在本机浏览器，不会自动回到电脑；建议定期「导出用户数据」备份。
          </p>
          <p className="settings-hint">
            {runtime?.lastSyncedAt
              ? `词库副本已同步于 ${new Date(runtime.lastSyncedAt).toLocaleString('zh-CN')}`
              : '词库副本尚未建立，连上电脑后会自动同步一次'}
          </p>
          {canInstall ? (
            <div className="settings-actions">
              <button type="button" className="ghost-button" onClick={() => void onInstall()}>
                安装到主屏
              </button>
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}
