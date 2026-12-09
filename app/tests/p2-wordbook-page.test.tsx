// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastHost, toast } from '../src/components/shell/Toast';
import { sha256Hex } from '../src/lib/hash';
import { DictionarySourceProvider } from '../src/modules/packs/SourceContext';
import type { UserDataRepo } from '../src/modules/userdata/repo';
import { createIdbUserDataRepo } from '../src/modules/userdata/repoIdb';
import { canonicalJson, payloadOf } from '../src/modules/userdata/transfer';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { SearchPage } from '../src/pages/SearchPage';
import { WordbookPage } from '../src/pages/WordbookPage';
import type { UserDataExport, WordSnapshot } from '../src/types';
import { createTestSource } from './helpers/dictionarySource';

let seq = 0;
let repo: UserDataRepo;

function snapshot(term: string, packId = 'neuro-en'): WordSnapshot {
  return {
    term,
    term_zh: `${term} 的中文名`,
    phonetic: `/${term}/`,
    definitions: [`${term} 的释义`],
    packId,
    packHash: 'pack-hash-1',
  };
}

async function seed(): Promise<{ hard: number; exam: number }> {
  await repo.addWord('neuro-en:eeg', snapshot('EEG'), '2026-12-08T01:00:00.000Z');
  await repo.addWord('neuro-en:electrode', snapshot('electrode'), '2026-12-08T02:00:00.000Z');
  await repo.addWord('neuro-en:dry-electrode', snapshot('dry electrode'), '2026-12-08T03:00:00.000Z');
  const hard = await repo.createTag('难词');
  const exam = await repo.createTag('考试');
  await repo.tagEntry('neuro-en:eeg', hard.id);
  await repo.tagEntry('neuro-en:electrode', exam.id);
  return { hard: hard.id, exam: exam.id };
}

function renderWordbook(download?: (filename: string, data: UserDataExport) => void) {
  return render(
    <MemoryRouter initialEntries={['/wordbook']}>
      <UserDataProvider repo={repo}>
        <WordbookPage download={download} />
        <ToastHost />
      </UserDataProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  seq += 1;
  repo = createIdbUserDataRepo({ name: `quickdict-wordbook-${seq}` });
  toast.clear();
});

describe('生词本页面', () => {
  it('没有生词时显示引导与总数', async () => {
    renderWordbook();

    expect(await screen.findByText('从词条页点星加入生词本')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去查词' })).toHaveAttribute('href', '/');
    expect(screen.getByText('共 0 词')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '按 tag 筛选' })).toBeNull();
  });

  it('列出词、中文、释义、tag、加入日期，并给出打开与移除', async () => {
    await seed();
    renderWordbook();

    const rows = await screen.findAllByRole('article');
    expect(rows).toHaveLength(3);
    expect(screen.getByText('共 3 词')).toBeInTheDocument();

    const first = rows[0];
    expect(within(first).getByText('dry electrode')).toBeInTheDocument();
    expect(within(first).getByText('dry electrode 的中文名')).toBeInTheDocument();
    expect(within(first).getByText('dry electrode 的释义')).toBeInTheDocument();
    expect(within(first).getByText('2026-12-08')).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: '打开' })).toHaveAttribute(
      'href',
      '/entry/neuro-en:dry-electrode',
    );
    expect(within(first).getByRole('button', { name: '移除 dry electrode' })).toBeInTheDocument();

    const eeg = rows[2];
    expect(within(eeg).getByText('难词')).toBeInTheDocument();
  });

  it('多选 tag 取并集，「全部」清空筛选', async () => {
    await seed();
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    const filter = screen.getByRole('group', { name: '按 tag 筛选' });
    await user.click(within(filter).getByRole('button', { name: /难词/ }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('EEG')).toBeInTheDocument();

    await user.click(within(filter).getByRole('button', { name: /考试/ }));
    expect(screen.getAllByRole('article')).toHaveLength(2);

    await user.click(within(filter).getByRole('button', { name: '全部' }));
    expect(screen.getAllByRole('article')).toHaveLength(3);
  });

  it('筛选落空时提示并可清空筛选', async () => {
    await repo.addWord('neuro-en:eeg', snapshot('EEG'), '2026-12-08T01:00:00.000Z');
    const tag = await repo.createTag('难词');
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    await user.click(screen.getByRole('button', { name: /难词/ }));
    expect(screen.getByText('没有符合所选 tag 的生词')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '清空筛选' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(tag.id).toBeGreaterThan(0);
  });

  it('可在加入时间与字母序之间切换', async () => {
    await seed();
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    const terms = () =>
      Array.from(document.querySelectorAll('.word-row__term')).map((node) => node.textContent);
    expect(terms()).toEqual(['dry electrode', 'electrode', 'EEG']);

    await user.click(screen.getByRole('button', { name: '字母' }));
    expect(terms()).toEqual(['dry electrode', 'EEG', 'electrode']);

    await user.click(screen.getByRole('button', { name: '加入时间' }));
    expect(terms()).toEqual(['dry electrode', 'electrode', 'EEG']);
  });

  it('移除后给撤销，撤销后词与 tag 都回来', async () => {
    await seed();
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    await user.click(screen.getByRole('button', { name: '移除 EEG' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
    expect(screen.getByText('共 2 词')).toBeInTheDocument();

    const toast = await screen.findByRole('status');
    expect(within(toast).getByText('已移除「EEG」')).toBeInTheDocument();

    await user.click(within(toast).getByRole('button', { name: '撤销' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3));
    const eeg = screen.getAllByRole('article')[2];
    expect(within(eeg).getByText('EEG')).toBeInTheDocument();
    expect(within(eeg).getByText('难词')).toBeInTheDocument();
  });

  it('词库已移除的生词只显示快照，没有打开入口', async () => {
    const scoped = createIdbUserDataRepo({
      name: `quickdict-wordbook-missing-${seq}`,
      knownPackIds: () => new Set(['neuro-en']),
    });
    await scoped.addWord('gone-pack:ghost', snapshot('ghost', 'gone-pack'), '2026-12-08T01:00:00.000Z');

    render(
      <MemoryRouter initialEntries={['/wordbook']}>
        <UserDataProvider repo={scoped}>
          <WordbookPage />
          <ToastHost />
        </UserDataProvider>
      </MemoryRouter>,
    );

    const row = await screen.findByRole('article');
    expect(within(row).getByText('词库已移除')).toBeInTheDocument();
    expect(within(row).queryByRole('link', { name: '打开' })).toBeNull();
    expect(within(row).getByText('ghost 的释义')).toBeInTheDocument();
  });

  it('导出把文件交给下载并提示', async () => {
    await seed();
    const download = vi.fn();
    const user = userEvent.setup();
    renderWordbook(download);
    await screen.findAllByRole('article');

    await user.click(screen.getByRole('button', { name: '导出' }));

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [filename, data] = download.mock.calls[0] as [string, UserDataExport];
    expect(filename).toMatch(/^export-\d{8}\.json$/);
    expect(data.words).toHaveLength(3);
    expect(data.tags).toHaveLength(2);
    expect(await screen.findByText('已导出到浏览器下载目录')).toBeInTheDocument();
  });

  it('导入文件后显示摘要与冲突，并刷新列表', async () => {
    await seed();
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    const exported = (await repo.exportAll()).data;
    const next = structuredClone(exported);
    next.words[0].snapshot.definitions = ['改过的释义'];
    next.words.push({
      entryId: 'neuro-en:erp',
      addedAt: '2026-12-08T05:00:00.000Z',
      snapshot: snapshot('ERP'),
    });
    next.payloadSha256 = await sha256Hex(canonicalJson(payloadOf(next)));

    const file = new File([JSON.stringify(next)], 'export.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('选择导入文件'), file);

    const summary = await screen.findByText(/生词 \+1 \/ 覆盖 1/);
    const panel = summary.closest('.import-summary') as HTMLElement;
    expect(within(panel).getByText(/生词「neuro-en:dry-electrode」/)).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(4);
    expect(screen.getByText('改过的释义')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: '关闭摘要' }));
    expect(screen.queryByText(/生词 \+1 \/ 覆盖 1/)).toBeNull();
  });

  it('导入不是 JSON 的文件时只报错不改数据', async () => {
    await seed();
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    const file = new File(['这不是 JSON'], 'bad.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('选择导入文件'), file);

    expect(await screen.findByText('不是合法的 JSON 文件')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);
  });

  it('管理 tag 里改名后，筛选条与词条上的 tag 都跟着变', async () => {
    await seed();
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    await user.click(screen.getByRole('button', { name: '管理 tag' }));
    const manager = screen.getByRole('region', { name: 'tag 管理' });
    const input = within(manager).getByLabelText('难词 的名称');
    const row = input.closest('li') as HTMLElement;
    expect(within(row).getByRole('button', { name: '重命名' })).toBeDisabled();
    expect(within(row).getByText('1 词')).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, '重点');
    await user.click(within(row).getByRole('button', { name: '重命名' }));

    expect(await screen.findByText('已重命名为「重点」')).toBeInTheDocument();
    await waitFor(() =>
      expect(within(manager).getByLabelText('重点 的名称')).toHaveValue('重点'),
    );
    const filter = screen.getByRole('group', { name: '按 tag 筛选' });
    expect(within(filter).getByRole('button', { name: /重点/ })).toBeInTheDocument();
    expect(within(filter).queryByRole('button', { name: /难词/ })).toBeNull();
    expect(within(screen.getAllByRole('article')[2]).getByText('重点')).toBeInTheDocument();
  });

  it('改名成已有的 tag 时只报错，数据不变', async () => {
    await seed();
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    await user.click(screen.getByRole('button', { name: '管理 tag' }));
    const manager = screen.getByRole('region', { name: 'tag 管理' });
    const input = within(manager).getByLabelText('难词 的名称');
    const row = input.closest('li') as HTMLElement;
    await user.clear(input);
    await user.type(input, '考试');
    await user.click(within(row).getByRole('button', { name: '重命名' }));

    expect(await screen.findByText('已有同名 tag')).toBeInTheDocument();
    const filter = screen.getByRole('group', { name: '按 tag 筛选' });
    expect(within(filter).getByRole('button', { name: /难词/ })).toBeInTheDocument();
  });

  it('删除 tag 需二次确认，删掉后筛选条与词条上的 tag 一起消失', async () => {
    await seed();
    const user = userEvent.setup();
    renderWordbook();
    await screen.findAllByRole('article');

    const filter = screen.getByRole('group', { name: '按 tag 筛选' });
    await user.click(within(filter).getByRole('button', { name: /难词/ }));
    expect(screen.getAllByRole('article')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: '管理 tag' }));
    const manager = screen.getByRole('region', { name: 'tag 管理' });
    const row = within(manager).getByLabelText('难词 的名称').closest('li') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: '删除' }));
    expect(within(row).getByRole('button', { name: '确认删除' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);

    await user.click(within(row).getByRole('button', { name: '确认删除' }));

    expect(await screen.findByText('已删除 tag「难词」')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(screen.getByRole('group', { name: '按 tag 筛选' })).queryByRole('button', {
          name: /难词/,
        }),
      ).toBeNull(),
    );
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.getByText('共 3 词')).toBeInTheDocument();
    expect(screen.queryByText('难词')).toBeNull();
  });
});

describe('词条抽屉与生词本联动', () => {
  it('抽屉内收藏、新建 tag、打 tag，再在生词本按该 tag 筛出来', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <DictionarySourceProvider source={createTestSource()}>
          <UserDataProvider repo={repo}>
            <Routes>
              <Route path="/" element={<SearchPage />} />
              <Route path="/wordbook" element={<WordbookPage />} />
            </Routes>
            <ToastHost />
          </UserDataProvider>
        </DictionarySourceProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByRole('combobox'), 'bci');
    await screen.findByRole('listbox');
    await user.keyboard('{Enter}');
    const drawer = await screen.findByRole('complementary', { name: '词条详情' });

    const star = within(drawer).getByRole('button', { name: '加入生词本' });
    expect(star).toHaveAttribute('aria-pressed', 'false');
    await user.click(star);
    expect(await screen.findByText('已加入生词本「brain computer interface」')).toBeInTheDocument();

    const starred = await within(drawer).findByRole('button', { name: '从生词本移除' });
    expect(starred).toHaveAttribute('aria-pressed', 'true');

    await user.type(within(drawer).getByLabelText('新 tag 名'), '必背');
    await user.click(within(drawer).getByRole('button', { name: '新建 tag' }));

    const chip = await within(drawer).findByRole('button', { name: '必背' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    await user.click(chip);
    await waitFor(() => expect(chip).toHaveAttribute('aria-pressed', 'true'));

    await user.clear(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('link', { name: '打开生词本' }));

    const filter = await screen.findByRole('group', { name: '按 tag 筛选' });
    const tagChip = within(filter).getByRole('button', { name: /必背/ });
    expect(tagChip).toHaveTextContent('1');

    await user.click(tagChip);
    const rows = screen.getAllByRole('article');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText('brain computer interface')).toBeInTheDocument();
  });
});
