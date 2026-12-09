// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntryActions } from '../src/components/entry/EntryActions';
import { FeedbackForm } from '../src/components/feedback/FeedbackForm';
import { ToastHost, toast } from '../src/components/shell/Toast';
import type { FeedbackApi } from '../src/modules/feedback/feedbackApi';
import { createIdbUserDataRepo } from '../src/modules/userdata/repoIdb';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { FeedbackPage } from '../src/pages/FeedbackPage';
import { sha256Hex } from '../server/lib/hash';
import type { Entry, FeedbackInput, FeedbackRecord, FeedbackState } from '../src/types';

const PATH = 'D:/词典/feedback/feedback.jsonl';

/** 按服务端的规则维护 JSONL：追加一行、重算整个文件的 SHA-256 */
class FakeStore {
  lines: string[] = [];
  calls: { submit: FeedbackInput[]; export: number; state: number } = { submit: [], export: 0, state: 0 };

  get state(): FeedbackState {
    const text = this.lines.length > 0 ? `${this.lines.join('\n')}\n` : '';
    const records: FeedbackRecord[] = [];
    let malformed = 0;
    for (const line of this.lines) {
      try {
        records.push(JSON.parse(line) as FeedbackRecord);
      } catch {
        malformed += 1;
      }
    }
    return {
      file: 'feedback/feedback.jsonl',
      path: PATH,
      sha256: this.lines.length > 0 ? sha256Hex(text) : null,
      bytes: Buffer.byteLength(text),
      records,
      malformed,
    };
  }

  api(): FeedbackApi {
    return {
      state: vi.fn(async () => {
        this.calls.state += 1;
        return this.state;
      }),
      submit: vi.fn(async (input: FeedbackInput) => {
        this.calls.submit.push(input);
        const record: FeedbackRecord = {
          ...input,
          time: '2026-12-08T02:00:00.000Z',
          version: '0.1.0',
        };
        this.lines.push(JSON.stringify(record));
        return { record, state: this.state };
      }),
      export: vi.fn(async () => {
        this.calls.export += 1;
        return { ...this.state, file: 'feedback/feedback-export-20261208.jsonl' };
      }),
    };
  }
}

function entry(): Entry {
  return {
    id: 'neuro-en:electrode',
    term: 'electrode',
    term_zh: '电极',
    phonetic: '/ɪˈlektrəʊd/',
    definitions: ['电极'],
    examples: [],
    fields: ['生物医学工程'],
    related: [],
    synonyms: [],
    aliases: { pinyin: 'dian ji', initials: 'dj', acronym: '', fr: '' },
    highlight: true,
    source: { packId: 'neuro-en', packHash: 'pack-hash-1', updatedAt: '2026-12-01T00:00:00.000Z' },
  };
}

let dbSeq = 0;

beforeEach(() => {
  localStorage.clear();
  toast.clear();
});

describe('反馈中心（A19、A20）', () => {
  it('展示文件路径、SHA-256 与记录列表', async () => {
    const store = new FakeStore();
    store.lines.push(
      JSON.stringify({
        entry_id: 'neuro-en:electrode',
        pack_id: 'neuro-en',
        pack_hash: 'pack-hash-1',
        type: '错误',
        note: '释义第 2 条过时了',
        time: '2026-12-08T01:00:00.000Z',
        version: '0.1.0',
      } satisfies FeedbackRecord),
    );
    render(
      <>
        <FeedbackPage api={store.api()} />
        <ToastHost />
      </>,
    );

    expect(await screen.findByText('feedback/feedback.jsonl')).toBeInTheDocument();
    expect(screen.getByText(sha256Hex(`${store.lines[0]}\n`))).toBeInTheDocument();
    expect(screen.getByText('共 1 条')).toBeInTheDocument();
    expect(screen.getByText('释义第 2 条过时了')).toBeInTheDocument();
    expect(screen.getByText(/词条 neuro-en:electrode/)).toBeInTheDocument();
    expect(screen.getByText(/指纹 pack-hash-1/)).toBeInTheDocument();
  });

  it('还没有反馈时显示文件尚未创建', async () => {
    const store = new FakeStore();
    render(
      <>
        <FeedbackPage api={store.api()} />
        <ToastHost />
      </>,
    );

    expect(await screen.findByText('文件尚未创建')).toBeInTheDocument();
    expect(screen.getByText('还没有反馈记录')).toBeInTheDocument();
  });

  it('提交一条「错误」反馈后列表多一条，界面哈希等于文件实算', async () => {
    const user = userEvent.setup();
    const store = new FakeStore();
    render(
      <>
        <FeedbackPage api={store.api()} />
        <ToastHost />
      </>,
    );
    await screen.findByText('文件尚未创建');

    await user.click(screen.getByRole('radio', { name: '错误' }));
    await user.type(screen.getByRole('textbox'), '释义第 2 条过时了');
    await user.click(screen.getByRole('button', { name: '提交反馈' }));

    await waitFor(() => expect(store.calls.submit).toHaveLength(1));
    expect(store.calls.submit[0]).toEqual({
      entry_id: '',
      pack_id: '',
      pack_hash: '',
      type: '错误',
      note: '释义第 2 条过时了',
    });

    expect(await screen.findByText('释义第 2 条过时了')).toBeInTheDocument();
    expect(screen.getByText(sha256Hex(`${store.lines[0]}\n`))).toBeInTheDocument();
    expect(screen.getByText('共 1 条')).toBeInTheDocument();
  });

  it('备注为空时不提交，备注超长时输入被截在 2000 字', async () => {
    const user = userEvent.setup();
    const store = new FakeStore();
    render(
      <>
        <FeedbackPage api={store.api()} />
        <ToastHost />
      </>,
    );
    await screen.findByText('文件尚未创建');

    expect(screen.getByRole('button', { name: '提交反馈' })).toBeDisabled();

    const box = screen.getByRole('textbox');
    await user.click(box);
    await user.paste('x'.repeat(2100));
    expect(box).toHaveValue('x'.repeat(2000));
    expect(screen.getByText('2000 / 2000')).toBeInTheDocument();
  });

  it('点击导出后生成导出文件，列表内容不变', async () => {
    const user = userEvent.setup();
    const store = new FakeStore();
    store.lines.push(
      JSON.stringify({
        entry_id: '',
        pack_id: '',
        pack_hash: '',
        type: '其他',
        note: '[缺词] quantum',
        time: '2026-12-08T01:00:00.000Z',
        version: '0.1.0',
      } satisfies FeedbackRecord),
    );
    render(
      <>
        <FeedbackPage api={store.api()} />
        <ToastHost />
      </>,
    );
    const before = await screen.findByText(sha256Hex(`${store.lines[0]}\n`));

    await user.click(screen.getByRole('button', { name: '导出' }));

    await waitFor(() => expect(store.calls.export).toBe(1));
    expect(await screen.findByText('已导出 feedback/feedback-export-20261208.jsonl')).toBeInTheDocument();
    expect(screen.getByText(before.textContent ?? '')).toBeInTheDocument();
  });

  it('复制路径把绝对路径写进剪贴板', async () => {
    const user = userEvent.setup();
    const store = new FakeStore();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(
      <>
        <FeedbackPage api={store.api()} />
        <ToastHost />
      </>,
    );
    await screen.findByText('feedback/feedback.jsonl');

    await user.click(screen.getByRole('button', { name: '复制路径' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(PATH));
    expect(await screen.findByText('已复制文件路径')).toBeInTheDocument();
  });

  it('坏行被跳过并计数', async () => {
    const store = new FakeStore();
    store.lines.push('not json');
    render(
      <>
        <FeedbackPage api={store.api()} />
        <ToastHost />
      </>,
    );

    expect(await screen.findByText('有 1 行无法解析，已跳过')).toBeInTheDocument();
  });
});

describe('词条内与缺词反馈表单', () => {
  it('词条内的反馈自动带上词条 id、词库 id 与指纹', async () => {
    const user = userEvent.setup();
    const store = new FakeStore();
    dbSeq += 1;
    render(
      <MemoryRouter>
        <UserDataProvider repo={createIdbUserDataRepo({ name: `quickdict-p5-feedback-${dbSeq}` })}>
          <EntryActions entry={entry()} feedbackApi={store.api()} />
          <ToastHost />
        </UserDataProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: '反馈' }));
    await user.click(screen.getByRole('radio', { name: '不够详细' }));
    await user.type(screen.getByRole('textbox'), '缺少示例句');
    await user.click(screen.getByRole('button', { name: '提交反馈' }));

    await waitFor(() => expect(store.calls.submit).toHaveLength(1));
    expect(store.calls.submit[0]).toEqual({
      entry_id: 'neuro-en:electrode',
      pack_id: 'neuro-en',
      pack_hash: 'pack-hash-1',
      type: '不够详细',
      note: '缺少示例句',
    });
    // 提交后表单收起
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('缺词反馈没有词条与词库，备注以 [缺词] <词> 开头', async () => {
    const user = userEvent.setup();
    const store = new FakeStore();
    render(
      <>
        <FeedbackForm missingTerm="quantum" api={store.api()} />
        <ToastHost />
      </>,
    );

    expect(screen.getByText('缺词「quantum」的补充说明（可留空）')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox'), '文献里常见');
    await user.click(screen.getByRole('button', { name: '提交反馈' }));

    await waitFor(() => expect(store.calls.submit).toHaveLength(1));
    expect(store.calls.submit[0]).toEqual({
      entry_id: '',
      pack_id: '',
      pack_hash: '',
      type: '其他',
      note: '[缺词] quantum\n文献里常见',
    });
  });

  it('缺词反馈不填补充说明也能提交', async () => {
    const user = userEvent.setup();
    const store = new FakeStore();
    render(
      <>
        <FeedbackForm missingTerm="zxv" api={store.api()} />
        <ToastHost />
      </>,
    );

    await user.click(screen.getByRole('button', { name: '提交反馈' }));

    await waitFor(() => expect(store.calls.submit).toHaveLength(1));
    expect(store.calls.submit[0].note).toBe('[缺词] zxv');
  });

  it('提交失败时提示错误并可重试', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const api: FeedbackApi = {
      state: vi.fn(),
      export: vi.fn(),
      submit: vi.fn(async (input: FeedbackInput) => {
        attempts += 1;
        if (attempts === 1) throw new Error('反馈写入失败');
        return {
          record: { ...input, time: '2026-12-08T02:00:00.000Z', version: '0.1.0' },
          state: {
            file: 'feedback/feedback.jsonl',
            path: PATH,
            sha256: 'abc',
            bytes: 1,
            records: [],
            malformed: 0,
          },
        };
      }),
    };
    render(
      <>
        <FeedbackForm missingTerm="zxv" api={api} />
        <ToastHost />
      </>,
    );

    await user.click(screen.getByRole('button', { name: '提交反馈' }));
    expect(await screen.findByText('反馈写入失败')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(attempts).toBe(2));
  });
});

describe('反馈列表渲染', () => {
  it('缺词记录显示为缺词反馈，不显示词条与词库', async () => {
    const store = new FakeStore();
    store.lines.push(
      JSON.stringify({
        entry_id: '',
        pack_id: '',
        pack_hash: '',
        type: '其他',
        note: '[缺词] quantum',
        time: '2026-12-08T01:00:00.000Z',
        version: '0.1.0',
      } satisfies FeedbackRecord),
    );
    render(
      <>
        <FeedbackPage api={store.api()} />
        <ToastHost />
      </>,
    );

    const row = await screen.findByText('[缺词] quantum');
    expect(within(row.closest('li')!).getByText('缺词反馈')).toBeInTheDocument();
  });
});
