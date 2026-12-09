// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { DictionarySourceProvider } from '../src/modules/packs/SourceContext';
import type { DictionarySource } from '../src/modules/packs/source';
import type { FeedbackApi } from '../src/modules/feedback/feedbackApi';
import { createIdbUserDataRepo } from '../src/modules/userdata/repoIdb';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { ToastHost, toast } from '../src/components/shell/Toast';
import { SearchPage, type SearchPageProps } from '../src/pages/SearchPage';
import { createTestSource } from './helpers/dictionarySource';
import type { FeedbackAppended, FeedbackInput, FeedbackState } from '../src/types';

let dbSeq = 0;

/** 每个用例一个独立的 IndexedDB 库，避免最近查询互相串味 */
function renderPage(source: DictionarySource = createTestSource(), props: SearchPageProps = {}) {
  dbSeq += 1;
  const repo = createIdbUserDataRepo({ name: `quickdict-p1-${dbSeq}` });
  const utils = render(
    <MemoryRouter>
      <DictionarySourceProvider source={source}>
        <UserDataProvider repo={repo}>
          <SearchPage {...props} />
          <ToastHost />
        </UserDataProvider>
      </DictionarySourceProvider>
    </MemoryRouter>,
  );
  return { source, repo, ...utils };
}

/** 缺词反馈在 P5 接到真实表单，这里用假接口记录提交内容 */
function createFeedbackSpy(): { api: FeedbackApi; inputs: FeedbackInput[] } {
  const inputs: FeedbackInput[] = [];
  const state: FeedbackState = {
    file: 'feedback/feedback.jsonl',
    path: 'D:/词典/feedback/feedback.jsonl',
    sha256: null,
    bytes: 0,
    records: [],
    malformed: 0,
  };
  return {
    inputs,
    api: {
      state: async () => state,
      submit: async (input) => {
        inputs.push(input);
        const record = { ...input, time: '2026-12-08T02:00:00.000Z', version: '0.1.0' };
        const appended: FeedbackAppended = {
          record,
          state: { ...state, records: [record], bytes: 128 },
        };
        return appended;
      },
      export: async () => state,
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  toast.clear();
});

describe('搜索页空态（PRD 3.2）', () => {
  it('首次打开无历史时只显示示例，且光标已在搜索框', async () => {
    renderPage();

    expect(await screen.findByText('试试')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'EEG' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'jsj' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'BCI' })).toBeInTheDocument();
    expect(screen.queryByText('最近查询')).toBeNull();
    expect(screen.queryByRole('link', { name: '打开生词本' })).toBeNull();
    expect(screen.getByRole('combobox')).toHaveFocus();
  });
});

describe('A3：四种检索方式命中预期词条', () => {
  it.each([
    ['jsj', 'computer'],
    ['jisuanji', 'computer'],
    ['BCI', 'brain computer interface'],
    ['ordinateur', 'computer'],
    ['électroencéphalographie', 'electroencephalography'],
  ])('输入 %s 首条建议是 %s', async (query, term) => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), query);

    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option')[0]).toHaveTextContent(term);
  });

  it('建议行展示词条、音标、中文与学科', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'jsj');

    const first = within(await screen.findByRole('listbox')).getAllByRole('option')[0];
    expect(first).toHaveTextContent('computer');
    expect(first).toHaveTextContent('/kəmˈpjuːtər/');
    expect(first).toHaveTextContent('计算机');
    expect(first).toHaveTextContent('计算机科学');
  });
});

describe('模式行', () => {
  it('自动识别失败时亮橙提示手动选择，不弹错', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), '脑机接口');

    expect(screen.getByText('无法自动识别，请手动选择模式')).toBeInTheDocument();
    expect(document.querySelectorAll('.mode-chip--warn')).toHaveLength(4);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('识别成功时给出检测结果', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'jsj');

    expect(screen.getByText('检测：首字母缩写')).toBeInTheDocument();
    expect(document.querySelectorAll('.mode-chip--warn')).toHaveLength(0);
  });
});

describe('键盘流（PRD 2.5、A4）', () => {
  it('Tab / Shift+Tab 回填下一条与上一条，列表保持打开', async () => {
    const user = userEvent.setup();
    renderPage();
    const input = screen.getByRole('combobox');

    await user.type(input, 'nao');
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option')).toHaveLength(2);

    await user.keyboard('{Tab}');
    expect(input).toHaveValue('brain computer interface');
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2);

    await user.keyboard('{Tab}');
    expect(input).toHaveValue('electroencephalography');

    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(input).toHaveValue('brain computer interface');
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2);
  });

  it('↑ ↓ 在建议列表中移动选中行', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'nao');
    await screen.findByRole('listbox');

    await user.keyboard('{ArrowDown}');
    let options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowDown}');
    options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowUp}');
    options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('Esc 依次关闭建议列表与抽屉', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'bci');
    await screen.findByRole('listbox');
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('complementary', { name: '词条详情' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('complementary', { name: '词条详情' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('complementary', { name: '词条详情' })).toBeNull();
  });
});

describe('搜索框灰字补全与常驻提示（PRD 3.2）', () => {
  it('框下常驻一行键盘提示，空态也有', async () => {
    renderPage();

    expect(screen.getByText('↑↓ 切换 · Tab 回填 · Enter 打开 · Esc 关闭')).toBeInTheDocument();
  });

  it('按第一条建议在框内补全剩余部分，不改动已键入内容', async () => {
    const user = userEvent.setup();
    renderPage();
    const input = screen.getByRole('combobox');

    await user.type(input, 'brain');
    await screen.findByRole('listbox');

    const ghost = screen.getByTestId('search-ghost');
    expect(ghost.querySelector('.search-bar__ghost-typed')?.textContent).toBe('brain');
    expect(ghost.querySelector('.search-bar__ghost-rest')?.textContent).toBe(' computer interface');
    expect(input).toHaveValue('brain');
  });

  it('已键入内容不是建议词形的前缀时灰字预览整词，并隐去已键入文字', async () => {
    const user = userEvent.setup();
    renderPage();
    const input = screen.getByRole('combobox');

    await user.type(input, 'bci');
    await screen.findByRole('listbox');

    const ghost = screen.getByTestId('search-ghost');
    expect(ghost.querySelector('.search-bar__ghost-typed')).toBeNull();
    expect(ghost.querySelector('.search-bar__ghost-rest')?.textContent).toBe('brain computer interface');
    expect(input).toHaveValue('bci');
    expect(input).toHaveClass('search-bar__input--veiled');
  });

  it('用 ↑↓ 切到靠别名命中的行时，框内灰字预览整词', async () => {
    const user = userEvent.setup();
    renderPage();
    const input = screen.getByRole('combobox');

    await user.type(input, 'elec');
    const list = await screen.findByRole('listbox');
    const target = within(list)
      .getAllByRole('option')
      .findIndex((option) => option.textContent?.includes('wet electrode'));
    expect(target).toBeGreaterThan(0);

    for (let step = 0; step <= target; step += 1) await user.keyboard('{ArrowDown}');

    const ghost = screen.getByTestId('search-ghost');
    expect(ghost.querySelector('.search-bar__ghost-rest')?.textContent).toBe('wet electrode');
    expect(input).toHaveValue('elec');
    expect(input).toHaveClass('search-bar__input--veiled');
  });

  it('Tab 回填整词后补全消失', async () => {
    const user = userEvent.setup();
    renderPage();
    const input = screen.getByRole('combobox');

    await user.type(input, 'brain');
    await screen.findByRole('listbox');
    await user.keyboard('{Tab}');

    expect(input).toHaveValue('brain computer interface');
    expect(screen.queryByTestId('search-ghost')).toBeNull();
  });
});

describe('建议行高亮与缩写（PRD 3.2）', () => {
  it('与已键入内容相同的部分高亮', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'brain');
    const first = within(await screen.findByRole('listbox')).getAllByRole('option')[0];

    expect(first.querySelector('.suggestion__term mark')?.textContent).toBe('brain');
  });

  it('有缩写的词条显示缩写，缩写里相同的部分同样高亮', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'bci');
    const first = within(await screen.findByRole('listbox')).getAllByRole('option')[0];

    expect(first.querySelector('.suggestion__abbr')?.textContent).toBe('BCI');
    expect(first.querySelector('.suggestion__abbr mark')?.textContent).toBe('BCI');
    // 词形里没有与键入内容相同的部分，词形不高亮
    expect(first.querySelector('.suggestion__term mark')).toBeNull();
  });

  it('靠别名命中的行，词形里相同的部分同样高亮', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'elec');
    const options = within(await screen.findByRole('listbox')).getAllByRole('option');
    const row = options.find((option) => option.textContent?.includes('wet electrode'));

    expect(row?.querySelector('.suggestion__term mark')?.textContent).toBe('elec');
  });

  it('没有缩写的词条不显示缩写位', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'electrode');
    const first = within(await screen.findByRole('listbox')).getAllByRole('option')[0];

    expect(first).toHaveTextContent('electrode');
    expect(first.querySelector('.suggestion__abbr')).toBeNull();
  });
});

describe('A5：词条抽屉', () => {
  it('Enter 打开抽屉，展示释义、音标、学科、来源与关联词', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'bci');
    await screen.findByRole('listbox');
    await user.keyboard('{Enter}');

    const drawer = await screen.findByRole('complementary', { name: '词条详情' });
    expect(within(drawer).getByRole('heading', { name: 'brain computer interface' })).toBeInTheDocument();
    expect(within(drawer).getByText('/ˈbreɪn kəmˈpjuːtər ˈɪntərfeɪs/')).toBeInTheDocument();
    expect(within(drawer).getByText('脑机接口')).toBeInTheDocument();
    expect(within(drawer).getByText('生物医学工程')).toBeInTheDocument();
    expect(within(drawer).getByText('学术词库 · 神经工程学术词库')).toBeInTheDocument();
    expect(within(drawer).getByText(/不依赖外周神经与肌肉/)).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'electroencephalography' })).toBeInTheDocument();
  });

  it('点关联词后抽屉原地切换并发起新查询', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'bci');
    await screen.findByRole('listbox');
    await user.keyboard('{Enter}');
    const drawer = await screen.findByRole('complementary', { name: '词条详情' });

    await user.click(within(drawer).getByRole('button', { name: 'electroencephalography' }));

    expect(
      await within(await screen.findByRole('complementary', { name: '词条详情' })).findByRole('heading', {
        name: 'electroencephalography',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('electroencephalography');
  });

  it('关闭按钮可关掉抽屉', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'bci');
    await screen.findByRole('listbox');
    await user.keyboard('{Enter}');
    const drawer = await screen.findByRole('complementary', { name: '词条详情' });

    await user.click(within(drawer).getByRole('button', { name: '关闭词条' }));
    expect(screen.queryByRole('complementary', { name: '词条详情' })).toBeNull();
  });
});

describe('无结果态与 A6 兜底', () => {
  it('学术词库未收录时给出 ECDICT 兜底，兜底结果带提示带与来源徽标', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'quantum');
    expect(await screen.findByText('本地词库未收录「quantum」')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '用 ECDICT 兜底查询' }));

    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option')[0]).toHaveTextContent('quantum');
    expect(screen.getByText('通用释义 · 已包含 ECDICT 兜底词库')).toBeInTheDocument();

    await user.click(within(list).getAllByRole('option')[0]);
    const drawer = await screen.findByRole('complementary', { name: '词条详情' });
    expect(within(drawer).getByText('学术词库未收录，以下为该词通用释义')).toBeInTheDocument();
    expect(within(drawer).getByText(/通用释义 · 兜底/)).toBeInTheDocument();
    expect(within(drawer).getByText('该词条不参与取词高亮')).toBeInTheDocument();
  });

  it('兜底后仍无结果时提示 ECDICT 也未收录', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('combobox'), 'zxv');
    expect(await screen.findByText('本地词库未收录「zxv」')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '用 ECDICT 兜底查询' }));
    expect(await screen.findByText('ECDICT 也未收录「zxv」')).toBeInTheDocument();
  });

  it('缺词反馈入口打开表单，提交后带上缺词标记并收起表单', async () => {
    const user = userEvent.setup();
    const feedback = createFeedbackSpy();
    renderPage(createTestSource(), { feedbackApi: feedback.api });

    await user.type(screen.getByRole('combobox'), 'zxv');
    await screen.findByText('本地词库未收录「zxv」');
    await user.click(screen.getByRole('button', { name: '提交缺词反馈' }));

    const note = await screen.findByLabelText('缺词「zxv」的补充说明（可留空）');
    expect(note).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '提交反馈' }));

    await waitFor(() => expect(feedback.inputs).toHaveLength(1));
    expect(feedback.inputs[0]).toEqual({
      entry_id: '',
      pack_id: '',
      pack_hash: '',
      type: '其他',
      note: '[缺词] zxv',
    });
    expect(await screen.findByText('已写入 feedback.jsonl')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByLabelText('缺词「zxv」的补充说明（可留空）')).toBeNull(),
    );
  });

  it('换了查询词就收起缺词表单，避免提交到上一个词', async () => {
    const user = userEvent.setup();
    const feedback = createFeedbackSpy();
    renderPage(createTestSource(), { feedbackApi: feedback.api });

    const input = screen.getByRole('combobox');
    await user.type(input, 'zxv');
    await screen.findByText('本地词库未收录「zxv」');
    await user.click(screen.getByRole('button', { name: '提交缺词反馈' }));
    expect(await screen.findByLabelText('缺词「zxv」的补充说明（可留空）')).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'quantum');
    await screen.findByText('本地词库未收录「quantum」');

    expect(screen.queryByLabelText('缺词「zxv」的补充说明（可留空）')).toBeNull();
    expect(screen.queryByRole('button', { name: '提交反馈' })).toBeNull();
  });
});

describe('分片懒加载', () => {
  it('一次查询只加载一片，已加载的分片复用', async () => {
    const user = userEvent.setup();
    const source = createTestSource();
    renderPage(source);
    const input = screen.getByRole('combobox');

    await user.type(input, 'jsj');
    await screen.findByRole('listbox');
    expect(source.shardCalls).toEqual(['j']);

    await user.clear(input);
    await user.type(input, 'jisuanji');
    await screen.findByRole('option', { name: /computer/ });
    expect(source.shardCalls).toEqual(['j']);

    await user.clear(input);
    await user.type(input, 'nao');
    await screen.findByRole('option', { name: /brain computer interface/ });
    expect(source.shardCalls).toEqual(['j', 'n']);
  });
});

describe('最近查询', () => {
  it('打开词条后记入最近查询，清空输入后可回填', async () => {
    const user = userEvent.setup();
    renderPage();
    const input = screen.getByRole('combobox');

    await user.type(input, 'bci');
    await screen.findByRole('listbox');
    await user.keyboard('{Enter}');
    await screen.findByRole('complementary', { name: '词条详情' });

    await user.clear(input);

    const recentRow = await screen.findByLabelText('最近查询');
    expect(within(recentRow).getByRole('button', { name: 'bci' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '打开生词本' })).toBeInTheDocument();

    await user.click(within(recentRow).getByRole('button', { name: 'bci' }));
    expect(input).toHaveValue('bci');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
  });
});

describe('索引加载失败', () => {
  it('显示错误并可重试连接', async () => {
    const user = userEvent.setup();
    const base = createTestSource();
    let attempts = 0;
    const flaky: DictionarySource = {
      ...base,
      async loadIndexMeta() {
        attempts += 1;
        if (attempts === 1) throw new Error('索引清单加载失败');
        return base.loadIndexMeta();
      },
    };
    renderPage(flaky);

    expect(await screen.findByText('索引清单加载失败')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '重试连接' }));

    expect(await screen.findByText('试试')).toBeInTheDocument();
    expect(screen.queryByText('索引清单加载失败')).toBeNull();
    expect(attempts).toBe(2);
  });
});
