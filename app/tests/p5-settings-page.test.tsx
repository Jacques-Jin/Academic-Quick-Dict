// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastHost, toast } from '../src/components/shell/Toast';
import type { SettingsApi } from '../src/modules/settings/settingsApi';
import { SettingsProvider } from '../src/modules/settings/store';
import type { UserDataRepo } from '../src/modules/userdata/repo';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { SettingsPage } from '../src/pages/SettingsPage';
import type { ExportResult, ImportSummary, OcrAssets, UserDataExport } from '../src/types';

interface FakeRepo {
  repo: UserDataRepo;
  settings: Record<string, string>;
  calls: { export: number; import: unknown[] };
}

function createFakeRepo(initial: Record<string, string> = {}): FakeRepo {
  const fake: FakeRepo = { settings: { ...initial }, calls: { export: 0, import: [] }, repo: null as never };

  const summary: ImportSummary = {
    words: { added: 2, updated: 1 },
    tags: { added: 1, updated: 0 },
    entryTags: { added: 3 },
    settings: { added: 1, updated: 0 },
    recent: { added: 2 },
    conflicts: [],
  };

  fake.repo = {
    listWords: vi.fn(async () => []),
    addWord: vi.fn(),
    removeWord: vi.fn(),
    listTags: vi.fn(async () => []),
    createTag: vi.fn(),
    renameTag: vi.fn(),
    deleteTag: vi.fn(),
    tagEntry: vi.fn(),
    untagEntry: vi.fn(),
    listSettings: vi.fn(async () => ({ ...fake.settings })),
    setSetting: vi.fn(async (key: string, value: string) => {
      fake.settings[key] = value;
    }),
    listRecent: vi.fn(async () => []),
    pushRecent: vi.fn(async () => []),
    clearRecent: vi.fn(),
    exportAll: vi.fn(async (): Promise<ExportResult> => {
      fake.calls.export += 1;
      return {
        data: { schema: 'quickdict-userdata', version: 1 } as unknown as UserDataExport,
        file: 'userdata/export-20261208.json',
      };
    }),
    importAll: vi.fn(async (data: unknown) => {
      fake.calls.import.push(data);
      return summary;
    }),
  };

  return fake;
}

interface FakeSettingsApi {
  api: SettingsApi;
  calls: { health: number; cache: number; clearCache: number; ocrAssets: number };
  assets: OcrAssets;
  bytes: number;
  healthError: Error | null;
}

function createFakeSettingsApi(overrides: Partial<FakeSettingsApi> = {}): FakeSettingsApi {
  const fake: FakeSettingsApi = {
    calls: { health: 0, cache: 0, clearCache: 0, ocrAssets: 0 },
    assets: {
      quantized: { present: true, bytes: 4_700_000 },
      standard: { present: false, bytes: 0 },
    },
    bytes: 55_300_000,
    healthError: null,
    ...overrides,
    api: null as never,
  };

  fake.api = {
    health: vi.fn(async () => {
      fake.calls.health += 1;
      if (fake.healthError) throw fake.healthError;
      return { ok: true, version: '0.1.0', time: '2026-12-08T02:00:00.000Z' };
    }),
    cache: vi.fn(async () => {
      fake.calls.cache += 1;
      return { bytes: fake.bytes, files: ['scan.db'] };
    }),
    clearCache: vi.fn(async () => {
      fake.calls.clearCache += 1;
      fake.bytes = 4096;
      return { bytes: fake.bytes, files: ['scan.db'] };
    }),
    ocrAssets: vi.fn(async () => {
      fake.calls.ocrAssets += 1;
      return fake.assets;
    }),
  };

  return fake;
}

function renderSettings(fake: FakeSettingsApi, repo: FakeRepo, download = vi.fn()) {
  return render(
    <UserDataProvider repo={repo.repo}>
      <SettingsProvider>
        <SettingsPage api={fake.api} download={download} />
        <ToastHost />
      </SettingsProvider>
    </UserDataProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  toast.clear();
  document.documentElement.dataset.motion = '';
});

describe('设置页：服务与 OCR（F10）', () => {
  it('保存服务地址并测试连接', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi();
    const repo = createFakeRepo();
    renderSettings(fake, repo);

    const input = await screen.findByLabelText('服务地址');
    await user.clear(input);
    await user.type(input, 'http://127.0.0.1:8765');
    await user.click(screen.getByRole('button', { name: '保存地址' }));

    await waitFor(() => expect(repo.settings.service_url).toBe('http://127.0.0.1:8765'));

    await user.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() => expect(fake.calls.health).toBe(1));
    expect(await screen.findByText('服务在线（v0.1.0）')).toBeInTheDocument();
  });

  it('连接失败时给出错误并可重试', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi({ healthError: new Error('服务未响应') });
    const repo = createFakeRepo();
    renderSettings(fake, repo);

    await user.click(await screen.findByRole('button', { name: '测试连接' }));

    expect(await screen.findByText('服务未响应')).toBeInTheDocument();
    expect(fake.calls.health).toBe(1);
  });

  it('标准档缺模型时置灰并说明原因，量化档可选', async () => {
    const repo = createFakeRepo();
    renderSettings(createFakeSettingsApi(), repo);

    const standard = await screen.findByRole('radio', { name: /标准（约 31 MB）/ });
    expect(standard).toBeDisabled();
    expect(screen.getByText('标准档模型未放在 public/ocr/standard/，该档暂不可选。')).toBeInTheDocument();

    const quantized = screen.getByRole('radio', { name: /量化（best_int/ });
    expect(quantized).toBeChecked();
    expect(quantized).toBeEnabled();
  });

  it('标准档模型就位后可选，写入设置', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi({
      assets: { quantized: { present: true, bytes: 4_700_000 }, standard: { present: true, bytes: 31_000_000 } },
    });
    const repo = createFakeRepo();
    renderSettings(fake, repo);

    const standard = await screen.findByRole('radio', { name: /标准（约 31 MB）/ });
    expect(standard).toBeEnabled();
    expect(screen.queryByText('标准档模型未放在 public/ocr/standard/，该档暂不可选。')).toBeNull();

    await user.click(standard);

    await waitFor(() => expect(repo.settings.ocr_quality).toBe('standard'));
    expect(screen.getByRole('radio', { name: /标准（约 31 MB）/ })).toBeChecked();
  });
});

describe('设置页：扫描、动效与缓存', () => {
  it('语料根目录列表与 .md 开关写进设置，扫描版 PDF 开关置灰', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi();
    const repo = createFakeRepo({ scan_roots: JSON.stringify(['D:/语料']), scan_md: 'true' });
    renderSettings(fake, repo);

    const root = await screen.findByLabelText('语料根目录 1');
    await waitFor(() => expect(root).toHaveValue('D:/语料'));

    const scanned = screen.getByRole('checkbox', { name: '扫描版 PDF 的 OCR（后续版本）' });
    expect(scanned).toBeDisabled();

    const md = screen.getByRole('checkbox', { name: '同时扫描 .md（默认开，计入扫描数）' });
    expect(md).toBeChecked();
    await user.click(md);

    await waitFor(() => expect(repo.settings.scan_md).toBe('false'));

    await user.click(screen.getByRole('button', { name: '添加根目录' }));
    await user.type(screen.getByLabelText('语料根目录 2'), 'D:/其他');
    await user.click(screen.getByRole('button', { name: '保存目录' }));

    await waitFor(() => expect(repo.settings.scan_roots).toBe(JSON.stringify(['D:/语料', 'D:/其他'])));
  });

  it('列表里有包含关系时说明谁包含谁，并禁止保存', async () => {
    const user = userEvent.setup();
    const repo = createFakeRepo({ scan_roots: JSON.stringify(['D:/语料']) });
    renderSettings(createFakeSettingsApi(), repo);

    await screen.findByLabelText('语料根目录 1');
    await user.click(screen.getByRole('button', { name: '添加根目录' }));
    await user.type(screen.getByLabelText('语料根目录 2'), 'D:/语料/教材');

    expect(await screen.findByRole('alert')).toHaveTextContent('「D:/语料」包含「D:/语料/教材」');
    expect(screen.getByRole('button', { name: '保存目录' })).toBeDisabled();
    expect(repo.settings.scan_roots).toBe(JSON.stringify(['D:/语料']));

    await user.click(screen.getByRole('button', { name: '删除语料根目录 2' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: '保存目录' })).toBeEnabled();
  });

  it('只存了旧的单值 scan_root 时按一个根目录读出来', async () => {
    const repo = createFakeRepo({ scan_root: 'D:/旧语料' });
    renderSettings(createFakeSettingsApi(), repo);

    expect(await screen.findByLabelText('语料根目录 1')).toHaveValue('D:/旧语料');
  });

  it('切到减弱档后根元素带上 data-motion 并落库', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi();
    const repo = createFakeRepo();
    renderSettings(fake, repo);

    await screen.findByRole('radio', { name: /标准（扫线/ });
    expect(document.documentElement.dataset.motion).toBe('standard');

    await user.click(screen.getByRole('radio', { name: /减弱（只保留淡入/ }));

    await waitFor(() => expect(document.documentElement.dataset.motion).toBe('reduced'));
    expect(repo.settings.motion).toBe('reduced');

    await user.click(screen.getByRole('radio', { name: /关闭（不做任何过渡/ }));
    await waitFor(() => expect(document.documentElement.dataset.motion).toBe('off'));
  });

  it('展示缓存占用，清除后刷新为新占用', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi();
    const repo = createFakeRepo();
    renderSettings(fake, repo);

    expect(await screen.findByText(/占用：52\.7 MB/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '清除扫描缓存' }));

    await waitFor(() => expect(fake.calls.clearCache).toBe(1));
    expect(await screen.findByText(/占用：4\.0 KB/)).toBeInTheDocument();
  });

  it('扫描进行中清缓存被拒时提示原因', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi();
    fake.api.clearCache = vi.fn(async () => {
      throw new Error('扫描进行中，先取消再清缓存');
    });
    const repo = createFakeRepo();
    renderSettings(fake, repo);

    await user.click(await screen.findByRole('button', { name: '清除扫描缓存' }));

    expect(await screen.findByText('扫描进行中，先取消再清缓存')).toBeInTheDocument();
  });
});

describe('设置页：数据导出导入', () => {
  it('导出走服务写文件，导入给出摘要', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi();
    const repo = createFakeRepo();
    const download = vi.fn();
    renderSettings(fake, repo, download);

    await user.click(await screen.findByRole('button', { name: '导出用户数据' }));
    await waitFor(() => expect(repo.calls.export).toBe(1));
    expect(await screen.findByText('已导出到 userdata/export-20261208.json')).toBeInTheDocument();
    expect(download).not.toHaveBeenCalled();

    const file = new File([JSON.stringify({ schema: 'quickdict-userdata' })], 'export.json', {
      type: 'application/json',
    });
    await user.upload(screen.getByLabelText('选择导入文件'), file);

    await waitFor(() => expect(repo.calls.import).toHaveLength(1));
    expect(repo.calls.import[0]).toEqual({ schema: 'quickdict-userdata' });
    expect(await screen.findByText(/生词 \+2 \/ 覆盖 1/)).toBeInTheDocument();
  });

  it('导入的不是 JSON 时提示错误', async () => {
    const user = userEvent.setup();
    const fake = createFakeSettingsApi();
    const repo = createFakeRepo();
    renderSettings(fake, repo);

    const file = new File(['这不是 JSON'], 'bad.json', { type: 'application/json' });
    await user.upload(await screen.findByLabelText('选择导入文件'), file);

    expect(await screen.findByText('不是合法的 JSON 文件')).toBeInTheDocument();
    expect(repo.calls.import).toEqual([]);
  });
});

describe('设置读取失败', () => {
  it('设置库读不出来时页面给出原因，其余分区仍可操作', async () => {
    const fake = createFakeSettingsApi();
    const repo = createFakeRepo();
    repo.repo.listSettings = vi.fn(async () => {
      throw new Error('设置读取失败');
    });
    renderSettings(fake, repo);

    expect(await screen.findByRole('alert')).toHaveTextContent('设置读取失败');
    const motions = within(screen.getByRole('radiogroup', { name: '动效' })).getAllByRole('radio');
    expect(motions).toHaveLength(3);
    expect(motions.every((radio) => !radio.hasAttribute('disabled'))).toBe(true);
  });
});
