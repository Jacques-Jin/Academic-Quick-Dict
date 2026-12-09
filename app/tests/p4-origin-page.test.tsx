// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastHost, toast } from '../src/components/shell/Toast';
import { setLastResult } from '../src/modules/origin/lastResult';
import type { ScanApi, ScanStreamQuery } from '../src/modules/origin/scanApi';
import type { ScanQuery } from '../src/lib/api';
import { DictionarySourceProvider } from '../src/modules/packs/SourceContext';
import { createIdbUserDataRepo } from '../src/modules/userdata/repoIdb';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { OriginPage } from '../src/pages/OriginPage';
import type { SseEvent } from '../src/lib/sse';
import type { ScanDoneEvent, ScanHitsResult, ScanMeta, ScanProgressEvent, ScanStats } from '../src/types';
import { createTestSource } from './helpers/dictionarySource';

const STATS: ScanStats = {
  scanned: 216,
  docs_hit: 209,
  skipped_no_text: 3,
  failed: 1,
  duration_ms: 127_800,
};

function metaOf(overrides: Partial<ScanMeta> = {}): ScanMeta {
  return {
    roots: ['D:/语料'],
    includeMd: true,
    corpus: { pdfs: 190, mds: 26, bytes: 413_400_000 },
    cachedAt: '2026-12-08T01:56:13.843Z',
    stats: STATS,
    pending: { added: 0, changed: 0, removed: 0 },
    running: false,
    ...overrides,
  };
}

function hitsOf(term: string, hits: ScanHitsResult['hits'], total = hits.length): ScanHitsResult {
  return { term, cachedAt: '2026-12-08T01:56:13.843Z', total, hits, elapsedMs: 12 };
}

interface FakeState {
  meta: ScanMeta;
  results: Record<string, ScanHitsResult>;
}

function createFakeScanApi(state: FakeState) {
  const calls = {
    meta: 0,
    metaQueries: [] as ScanQuery[],
    hits: [] as string[],
    streams: [] as ScanStreamQuery[],
    cancelled: 0,
  };
  let release: (() => void) | null = null;

  const scanApi: ScanApi = {
    meta: vi.fn(async (query: ScanQuery) => {
      calls.meta += 1;
      calls.metaQueries.push(query);
      return state.meta;
    }),
    hits: vi.fn(async (term: string) => {
      calls.hits.push(term);
      return state.results[term] ?? hitsOf(term, [], 0);
    }),
    cancel: vi.fn(async () => {
      calls.cancelled += 1;
      release?.();
      release = null;
      return { ok: true, cancelled: true };
    }),
    stream: vi.fn(async (query: ScanStreamQuery, onEvent: (event: SseEvent) => void) => {
      calls.streams.push(query);
      const progress: ScanProgressEvent[] = [
        { done: 1, total: 216, file: 'a.pdf', percent: 0, etaMs: 120_000 },
        { done: 108, total: 216, file: 'b.pdf', percent: 50, etaMs: 60_000 },
      ];
      for (const item of progress) onEvent({ event: 'progress', data: item });

      if (query.incremental === false) {
        const done: ScanDoneEvent = {
          cancelled: false,
          stats: STATS,
          failures: [],
          extracted: 216,
          reused: 0,
        };
        onEvent({ event: 'done', data: done });
        return;
      }

      // 增量扫描要等取消信号
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      const cancelled: ScanDoneEvent = {
        cancelled: true,
        stats: { ...STATS, scanned: 108 },
        failures: [],
        extracted: 108,
        reused: 0,
      };
      onEvent({ event: 'cancelled', data: cancelled });
    }),
  };

  return { scanApi, calls };
}

let dbSeq = 0;

function renderPage(scanApi: ScanApi, entry = '/origin?term=electrode') {
  dbSeq += 1;
  const repo = createIdbUserDataRepo({ name: `quickdict-p4-origin-${dbSeq}` });
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <DictionarySourceProvider source={createTestSource()}>
        <UserDataProvider repo={repo}>
          <OriginPage scanApi={scanApi} />
          <ToastHost />
        </UserDataProvider>
      </DictionarySourceProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  setLastResult(null);
  toast.clear();
});

describe('出处页：统计与未扫描态', () => {
  it('没扫过时提示先扫描，五项统计显示占位', async () => {
    const { scanApi } = createFakeScanApi({
      meta: metaOf({ cachedAt: null, stats: null }),
      results: {},
    });
    renderPage(scanApi, '/origin');

    expect(await screen.findByText('还没有扫描过文献')).toBeInTheDocument();
    const bar = screen.getByRole('region', { name: '扫描统计' });
    expect(within(bar).getByText('扫描数')).toBeInTheDocument();
    expect(within(bar).getAllByText('—')).toHaveLength(5);
    expect(within(bar).getByText(/190 篇 PDF \+ 26 个 \.md/)).toBeInTheDocument();
  });

  it('扫过后显示五项统计与缓存时间', async () => {
    const { scanApi } = createFakeScanApi({ meta: metaOf(), results: {} });
    renderPage(scanApi, '/origin');

    const bar = await screen.findByRole('region', { name: '扫描统计' });
    expect(within(bar).getByText('216')).toBeInTheDocument();
    expect(within(bar).getByText('209')).toBeInTheDocument();
    expect(within(bar).getByText('3')).toBeInTheDocument();
    expect(within(bar).getByText('1')).toBeInTheDocument();
    expect(within(bar).getByText('2 分 8 秒')).toBeInTheDocument();
    expect(within(bar).getByText(/缓存于 2026-12-08/)).toBeInTheDocument();
  });
});

describe('A13：出处查询结果', () => {
  const hits = [
    { doc: 'a/one.pdf', page: 3, sentence: 'The electrode impedance matters.', term: 'electrode', offset: 4 },
    { doc: 'a/one.pdf', page: 1, sentence: 'An electrode is placed.', term: 'electrode', offset: 3 },
    { doc: 'b/two.pdf', page: 2, sentence: 'electrodes are dry.', term: 'electrode', offset: 0 },
  ];

  it('按文献分组展示命中数，句中命中词高亮，行链接带页码与词', async () => {
    const { scanApi } = createFakeScanApi({
      meta: metaOf(),
      results: { electrode: hitsOf('electrode', hits, 3) },
    });
    renderPage(scanApi);

    expect(await screen.findByText(/共 3 处/)).toBeInTheDocument();
    expect(screen.getAllByText(/缓存于 2026-12-08/).length).toBeGreaterThan(0);

    const first = screen.getByText('one.pdf').closest('.hit-group') as HTMLElement;
    expect(within(first).getByText('2 处')).toBeInTheDocument();
    // 组内按页码排序
    const rows = within(first).getAllByRole('link');
    expect(rows[0]).toHaveTextContent('第 1 页');
    expect(rows[1]).toHaveTextContent('第 3 页');
    expect(rows[0]).toHaveAttribute(
      'href',
      `/reader?doc=${encodeURIComponent('a/one.pdf')}&page=1&term=electrode`,
    );
    expect(rows[0].querySelector('mark')).toHaveTextContent('electrode');
  });

  it('可按命中数与按页码重新排序', async () => {
    const user = userEvent.setup();
    const { scanApi } = createFakeScanApi({
      meta: metaOf(),
      results: { electrode: hitsOf('electrode', hits, 3) },
    });
    renderPage(scanApi);
    await screen.findByText(/共 3 处/);

    await user.click(screen.getByRole('button', { name: '按命中数' }));
    const byCount = screen.getAllByRole('link');
    expect(byCount[0]).toHaveTextContent('第 1 页');

    await user.click(screen.getByRole('button', { name: '按页码' }));
    const titles = [...document.querySelectorAll('.hit-group__title')].map((node) => node.textContent);
    expect(titles).toEqual(['第 1 页', '第 2 页', '第 3 页']);
    // 按页码分组时行内显示文献名
    expect(screen.getAllByText('one.pdf').length).toBeGreaterThan(1);
  });

  it('文献有变化时提示增量扫描', async () => {
    const { scanApi, calls } = createFakeScanApi({
      meta: metaOf({ pending: { added: 1, changed: 0, removed: 0 } }),
      results: { electrode: hitsOf('electrode', hits, 3) },
    });
    renderPage(scanApi);

    const band = await screen.findByRole('note');
    expect(band).toHaveTextContent('新增 1');
    await userEvent.setup().click(within(band).getByRole('button', { name: '增量扫描' }));
    await waitFor(() => expect(calls.streams).toHaveLength(1));
    expect(calls.streams[0].incremental).toBe(true);
  });

  it('同一词再查一次走缓存并带上缓存时间', async () => {
    const { scanApi, calls } = createFakeScanApi({
      meta: metaOf(),
      results: { electrode: hitsOf('electrode', hits, 3) },
    });
    const first = renderPage(scanApi);
    await screen.findByText(/共 3 处/);
    first.unmount();

    renderPage(scanApi);
    expect(await screen.findByText(/共 3 处/)).toBeInTheDocument();
    expect(calls.hits).toEqual(['electrode', 'electrode']);
    expect(screen.getAllByText(/缓存于 2026-12-08/).length).toBeGreaterThan(0);
  });

  it('保留单次结果：不带词重新进入时直接显示上次结果', async () => {
    const { scanApi, calls } = createFakeScanApi({
      meta: metaOf(),
      results: { electrode: hitsOf('electrode', hits, 3) },
    });
    const first = renderPage(scanApi);
    await screen.findByText(/共 3 处/);
    first.unmount();

    renderPage(scanApi, '/origin');
    expect(await screen.findByText(/共 3 处/)).toBeInTheDocument();
    expect(calls.hits).toEqual(['electrode']);
  });

  it('从词条 id 进来时先解析出词形再查', async () => {
    const { scanApi, calls } = createFakeScanApi({
      meta: metaOf(),
      results: { electrode: hitsOf('electrode', hits, 3) },
    });
    renderPage(scanApi, '/origin?entry=neuro-en%3Aelectrode');

    expect(await screen.findByText(/共 3 处/)).toBeInTheDocument();
    expect(calls.hits).toEqual(['electrode']);
  });

  it('没有命中时给出空态', async () => {
    const { scanApi } = createFakeScanApi({ meta: metaOf(), results: {} });
    renderPage(scanApi, '/origin?term=zzz');

    expect(await screen.findByText('本地文献里没有出现「zzz」')).toBeInTheDocument();
  });
});

describe('A11：扫描进度与取消', () => {
  it('显示进度数字，取消后提示缓存保留并重新查询', async () => {
    const user = userEvent.setup();
    const { scanApi, calls } = createFakeScanApi({
      meta: metaOf(),
      results: { electrode: hitsOf('electrode', [], 0) },
    });
    renderPage(scanApi);

    await user.click(await screen.findByRole('button', { name: '增量扫描' }));
    expect(await screen.findByText(/108 \/ 216 · 50%/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(calls.cancelled).toBe(1));
    expect(await screen.findByText('已取消，已完成文档的缓存保留')).toBeInTheDocument();
    await waitFor(() => expect(calls.hits.length).toBeGreaterThanOrEqual(2));
  });

  it('重扫走全量并提示完成', async () => {
    const user = userEvent.setup();
    const { scanApi, calls } = createFakeScanApi({ meta: metaOf(), results: {} });
    renderPage(scanApi, '/origin');

    await user.click(await screen.findByRole('button', { name: '重扫' }));
    expect(await screen.findByText('扫描完成：216 篇，命中文献 209 篇')).toBeInTheDocument();
    expect(calls.streams[0].incremental).toBe(false);
  });
});

describe('扫描设置：语料根目录列表', () => {
  async function renderWithSettings(settings: Record<string, string>) {
    dbSeq += 1;
    const repo = createIdbUserDataRepo({ name: `quickdict-p4-roots-${dbSeq}` });
    for (const [key, value] of Object.entries(settings)) await repo.setSetting(key, value);

    const { scanApi, calls } = createFakeScanApi({ meta: metaOf(), results: {} });
    render(
      <MemoryRouter initialEntries={['/origin']}>
        <DictionarySourceProvider source={createTestSource()}>
          <UserDataProvider repo={repo}>
            <OriginPage scanApi={scanApi} />
            <ToastHost />
          </UserDataProvider>
        </DictionarySourceProvider>
      </MemoryRouter>,
    );
    return { repo, calls };
  }

  it('增删根目录后写进 scan_roots，并按新列表重新取统计', async () => {
    const user = userEvent.setup();
    const { repo, calls } = await renderWithSettings({ scan_roots: JSON.stringify(['D:/语料']) });

    await user.click(await screen.findByRole('button', { name: '扫描设置' }));
    expect(await screen.findByLabelText('语料根目录 1')).toHaveValue('D:/语料');

    await user.click(screen.getByRole('button', { name: '添加根目录' }));
    await user.type(screen.getByLabelText('语料根目录 2'), 'D:/讲义');
    await user.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(async () =>
      expect((await repo.listSettings()).scan_roots).toBe(JSON.stringify(['D:/语料', 'D:/讲义'])),
    );
    await waitFor(() =>
      expect(calls.metaQueries.at(-1)?.roots).toEqual(['D:/语料', 'D:/讲义']),
    );
  });

  it('有包含关系时说明谁包含谁，并阻止保存', async () => {
    const user = userEvent.setup();
    const { repo } = await renderWithSettings({ scan_roots: JSON.stringify(['D:/语料']) });

    await user.click(await screen.findByRole('button', { name: '扫描设置' }));
    await user.click(screen.getByRole('button', { name: '添加根目录' }));
    await user.type(screen.getByLabelText('语料根目录 2'), 'd:/语料/教材');

    expect(await screen.findByRole('alert')).toHaveTextContent('「D:/语料」包含「d:/语料/教材」');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect((await repo.listSettings()).scan_roots).toBe(JSON.stringify(['D:/语料']));

    await user.click(screen.getByRole('button', { name: '删除语料根目录 2' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
  });

  it('只存了旧的单值 scan_root 时按一个根目录读出来', async () => {
    const user = userEvent.setup();
    const { repo } = await renderWithSettings({ scan_root: 'D:/旧语料' });

    await user.click(await screen.findByRole('button', { name: '扫描设置' }));
    expect(await screen.findByLabelText('语料根目录 1')).toHaveValue('D:/旧语料');

    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(async () =>
      expect((await repo.listSettings()).scan_roots).toBe(JSON.stringify(['D:/旧语料'])),
    );
  });
});
