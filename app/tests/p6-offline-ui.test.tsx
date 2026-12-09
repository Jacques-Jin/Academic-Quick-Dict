// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { EntryActions } from '../src/components/entry/EntryActions';
import { OfflineBanner, OFFLINE_BANNER_TEXT } from '../src/components/shell/OfflineBanner';
import { ToastHost, toast } from '../src/components/shell/Toast';
import { createFeedbackQueue, type FeedbackQueue } from '../src/modules/feedback/queue';
import type { ScanApi } from '../src/modules/origin/scanApi';
import { createOfflineCache, type OfflineCache } from '../src/modules/packs/offlineCache';
import { DictionarySourceProvider } from '../src/modules/packs/SourceContext';
import type { PacksApi } from '../src/modules/packs/packsApi';
import { RuntimeProvider, useRuntime, type RuntimeValue } from '../src/modules/runtime/RuntimeContext';
import type { ProbeResult } from '../src/modules/runtime/mode';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { FeedbackPage } from '../src/pages/FeedbackPage';
import { OriginPage } from '../src/pages/OriginPage';
import { PacksPage } from '../src/pages/PacksPage';
import type { Entry, FeedbackInput, SearchIndexMeta } from '../src/types';

let seq = 0;
let queue: FeedbackQueue;
let cache: OfflineCache;

beforeEach(() => {
  seq += 1;
  toast.clear();
  queue = createFeedbackQueue(`quickdict-ui-queue-${seq}`);
  cache = createOfflineCache(`quickdict-ui-cache-${seq}`);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 把页面接到运行时的词库来源与用户数据上，和 App.tsx 的接线一致 */
function Harness({ children }: { children: ReactNode }) {
  const runtime = useRuntime();
  return (
    <DictionarySourceProvider source={runtime.source}>
      <UserDataProvider repo={runtime.repo}>{children}</UserDataProvider>
    </DictionarySourceProvider>
  );
}

function renderRuntime(
  probe: () => Promise<ProbeResult>,
  children: ReactNode,
  options: { standalone?: boolean } = {},
) {
  return render(
    <MemoryRouter>
      <ToastHost />
      <RuntimeProvider probe={probe} standalone={options.standalone ?? false} queue={queue} cache={cache}>
        <Harness>{children}</Harness>
      </RuntimeProvider>
    </MemoryRouter>,
  );
}

function entryOf(): Entry {
  return {
    id: 'neuro-en:eeg',
    term: 'EEG',
    term_zh: '脑电图',
    phonetic: '/iːiːdʒiː/',
    definitions: ['脑电图的释义'],
    examples: [],
    fields: ['神经工程'],
    related: [],
    synonyms: [],
    aliases: { pinyin: '', initials: '', acronym: 'EEG', fr: '' },
    highlight: true,
    source: { packId: 'neuro-en', packHash: 'pack-hash-1', updatedAt: '2026-12-08T01:00:00.000Z' },
  };
}

describe('离线提示带', () => {
  it('在线时不出现', () => {
    render(<OfflineBanner online />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('离线时写明哪些能用、哪些要连电脑', () => {
    render(<OfflineBanner online={false} />);
    expect(screen.getByRole('status')).toHaveTextContent(OFFLINE_BANNER_TEXT);
  });

  it('有暂存反馈时一并写出条数', () => {
    render(<OfflineBanner online={false} pending={2} />);
    expect(screen.getByRole('status')).toHaveTextContent('有 2 条反馈暂存在本机');
  });
});

describe('运行时', () => {
  function Probe({ onValue }: { onValue: (value: RuntimeValue) => void }) {
    const runtime = useRuntime();
    onValue(runtime);
    return (
      <button type="button" onClick={() => runtime.retry()}>
        重试连接
      </button>
    );
  }

  it('服务不可达时进入离线副本，出处扫描与词库导入不可用', async () => {
    let value: RuntimeValue | null = null;
    renderRuntime(async () => 'offline', <Probe onValue={(next) => (value = next)} />);

    await screen.findByRole('button', { name: '重试连接' });
    expect(value!.online).toBe(false);
    expect(value!.status).toBe('offline');
    expect(value!.profile).toBe('offline-copy');
    expect(value!.capabilities).toEqual({ origin: false, packImport: false, feedback: true });
  });

  it('已安装的 PWA 即使连着服务，用户数据也留在本机浏览器', async () => {
    let value: RuntimeValue | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => metaOf() }) as Response),
    );
    renderRuntime(async () => 'online', <Probe onValue={(next) => (value = next)} />, { standalone: true });

    await screen.findByRole('button', { name: '重试连接' });
    expect(value!.online).toBe(true);
    expect(value!.profile).toBe('offline-copy');
  });

  it('离线入队的反馈在恢复连接后自动补写并提示', async () => {
    let value: RuntimeValue | null = null;
    let reachable = false;
    const submitted: FeedbackInput[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url, 'http://127.0.0.1:8765').pathname;
        if (path === '/api/feedback') {
          submitted.push(JSON.parse(String(init?.body)) as FeedbackInput);
          return {
            ok: true,
            status: 200,
            json: async () => ({ record: { ...submitted[0], time: 'now', version: '0.1.0' }, state: stateOf() }),
          } as Response;
        }
        if (path === '/api/index') return { ok: true, status: 200, json: async () => metaOf() } as Response;
        return { ok: false, status: 404, json: async () => ({}) } as Response;
      }),
    );

    renderRuntime(
      async () => (reachable ? 'online' : 'offline'),
      <Probe onValue={(next) => (value = next)} />,
    );
    await screen.findByRole('button', { name: '重试连接' });

    await value!.queue.enqueue({
      entry_id: 'neuro-en:eeg',
      pack_id: 'neuro-en',
      pack_hash: 'pack-hash-1',
      type: '错误',
      note: '离线时写的',
    });
    await waitFor(() => expect(value!.pending).toBe(1));

    reachable = true;
    await userEvent.click(screen.getByRole('button', { name: '重试连接' }));

    await waitFor(() => expect(submitted.map((item) => item.note)).toEqual(['离线时写的']));
    await waitFor(() => expect(value!.pending).toBe(0));
    expect(await queue.list()).toEqual([]);
    expect(await screen.findByText('已补写 1 条离线反馈')).toBeInTheDocument();
  });
});

describe('离线时的出处查询', () => {
  it('扫描与查询都停用并写明原因，且不请求服务', async () => {
    const scanApi: ScanApi = {
      meta: vi.fn(async () => {
        throw new Error('离线时不该请求');
      }),
      hits: vi.fn(async () => {
        throw new Error('离线时不该请求');
      }),
      stream: vi.fn(async () => {
        throw new Error('离线时不该请求');
      }),
      cancel: vi.fn(async () => ({ ok: true, cancelled: false })),
    };

    renderRuntime(async () => 'offline', <OriginPage scanApi={scanApi} />);

    expect(await screen.findByText('出处扫描需要连接电脑上的本地服务')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始扫描' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重扫' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '扫描设置' })).toBeDisabled();
    expect(screen.getByLabelText('要查出处的词')).toBeDisabled();
    expect(screen.getByRole('button', { name: '查询' })).toBeDisabled();
    expect(screen.queryByText('还没有扫描过文献')).toBeNull();
    expect(scanApi.meta).not.toHaveBeenCalled();
  });
});

describe('离线时的词库管理', () => {
  it('导入停用并写明原因，拖文件进来也不会请求服务', async () => {
    const api: PacksApi = {
      installed: vi.fn(async () => {
        throw new Error('离线时不该请求');
      }),
      preview: vi.fn(),
      apply: vi.fn(),
      setState: vi.fn(),
      remove: vi.fn(),
    } as unknown as PacksApi;

    renderRuntime(async () => 'offline', <PacksPage api={api} />);

    expect(await screen.findByText('词库导入需要连接电脑上的本地服务')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导入词库' })).toBeDisabled();
    expect(await screen.findByText('离线时看不到电脑上的词库清单')).toBeInTheDocument();
    expect(api.installed).not.toHaveBeenCalled();
  });
});

describe('离线时的反馈', () => {
  it('提交进本机队列而不是发请求，导出停用并写明原因', async () => {
    const api = {
      state: vi.fn(async () => {
        throw new Error('离线时不该请求');
      }),
      submit: vi.fn(),
      export: vi.fn(),
    };

    renderRuntime(async () => 'offline', <FeedbackPage api={api} />);

    expect(await screen.findByText(/导出反馈需要连接电脑上的本地服务/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出' })).toBeDisabled();

    const form = screen.getByRole('region', { name: '新建反馈' });
    await userEvent.type(within(form).getByLabelText('备注'), '离线时写的');
    await userEvent.click(within(form).getByRole('button', { name: '提交反馈' }));

    expect(await screen.findByText('已暂存到本机，联网后自动补写')).toBeInTheDocument();
    expect(api.submit).not.toHaveBeenCalled();
    const queued = await queue.list();
    expect(queued.map((item) => item.input.note)).toEqual(['离线时写的']);
    expect(await screen.findByText(/本机暂存 1 条/)).toBeInTheDocument();
  });
});

describe('离线时的生词本', () => {
  it('收藏写进本机浏览器的用户数据', async () => {
    let value: RuntimeValue | null = null;
    function Probe() {
      value = useRuntime();
      return <EntryActions entry={entryOf()} />;
    }

    renderRuntime(async () => 'offline', <Probe />);

    await userEvent.click(await screen.findByRole('button', { name: '加入生词本' }));
    expect(await screen.findByText('已加入生词本「EEG」')).toBeInTheDocument();

    const words = await value!.repo.listWords();
    expect(words.map((word) => word.entryId)).toEqual(['neuro-en:eeg']);
  });
});

function metaOf(): SearchIndexMeta {
  return {
    version: 1,
    built_at: '2026-12-08T02:00:00.000Z',
    packs: [],
    entry_count: 0,
    shards: [],
  };
}

function stateOf() {
  return {
    file: 'feedback/feedback.jsonl',
    path: 'D:/词典/feedback/feedback.jsonl',
    sha256: null,
    bytes: 0,
    records: [],
    malformed: 0,
  };
}
