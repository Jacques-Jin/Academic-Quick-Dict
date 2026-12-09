// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { ToastHost, toast } from '../src/components/shell/Toast';
import { DictionarySourceProvider } from '../src/modules/packs/SourceContext';
import { createIdbUserDataRepo } from '../src/modules/userdata/repoIdb';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { SearchPage } from '../src/pages/SearchPage';
import { createTestSource } from './helpers/dictionarySource';

let dbSeq = 0;

function renderPage() {
  dbSeq += 1;
  const repo = createIdbUserDataRepo({ name: `quickdict-p7-${dbSeq}` });
  return render(
    <MemoryRouter>
      <DictionarySourceProvider source={createTestSource()}>
        <UserDataProvider repo={repo}>
          <SearchPage />
          <ToastHost />
        </UserDataProvider>
      </DictionarySourceProvider>
    </MemoryRouter>,
  );
}

/** 建议列表出现的那一刻（MutationObserver，不带测试库的轮询开销） */
function whenListAppears(): Promise<number> {
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (document.querySelector('[role="listbox"]')) {
        observer.disconnect();
        resolve(performance.now());
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

beforeEach(() => {
  toast.clear();
});

describe('A2：停止输入到建议出现', () => {
  it('端到端 ≤ 150 ms（120 ms 防抖 + 查询 + 渲染）', async () => {
    renderPage();
    const input = await screen.findByRole('combobox');

    // 预热：让索引分片先加载完，测的只是防抖 + 查询 + 渲染
    fireEvent.change(input, { target: { value: 'ee' } });
    await screen.findByRole('listbox');
    fireEvent.change(input, { target: { value: '' } });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());

    const appeared = whenListAppears();
    const started = performance.now();
    fireEvent.change(input, { target: { value: 'eeg' } });
    const elapsed = (await appeared) - started;

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(elapsed).toBeLessThanOrEqual(150);
  });
});
