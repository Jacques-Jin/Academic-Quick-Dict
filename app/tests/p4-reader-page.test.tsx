// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastHost, toast } from '../src/components/shell/Toast';
import { DictionarySourceProvider } from '../src/modules/packs/SourceContext';
import type { PdfDocLike, PdfLoader, PdfTextItemLike } from '../src/modules/reader/pdfDoc';
import { createIdbUserDataRepo } from '../src/modules/userdata/repoIdb';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { ReaderPage } from '../src/pages/ReaderPage';
import { createTestSource } from './helpers/dictionarySource';

interface FakePage {
  items: PdfTextItemLike[];
}

function item(str: string, x: number, y: number): PdfTextItemLike {
  return { str, transform: [10, 0, 0, 10, x, y], width: str.length * 5 };
}

const PAGES: FakePage[] = [
  { items: [item('The electrode impedance is low.', 40, 700), item('An electrode is placed.', 40, 660)] },
  { items: [item('Second page mentions electrode once.', 40, 700)] },
  { items: [item('Third page has no hit.', 40, 700)] },
];

function createFakeLoader() {
  const calls = { urls: [] as string[], rendered: [] as number[], destroyed: 0 };

  const loader: PdfLoader = vi.fn(async (url: string) => {
    calls.urls.push(url);
    const doc: PdfDocLike = {
      numPages: PAGES.length,
      async getPage(pageNumber: number) {
        return {
          getViewport: ({ scale }: { scale: number }) => ({
            width: 600 * scale,
            height: 800 * scale,
            transform: [scale, 0, 0, -scale, 0, 800 * scale],
          }),
          render: () => {
            calls.rendered.push(pageNumber);
            return { promise: Promise.resolve(), cancel: () => undefined };
          },
          getTextContent: async () => ({
            items: PAGES[pageNumber - 1].items.map((entry, index) =>
              index === 0 ? { ...entry, fontName: 'f1' } : entry,
            ),
            styles: { f1: { fontFamily: 'serif', ascent: 0.9 } },
          }),
        };
      },
      async destroy() {
        calls.destroyed += 1;
      },
    };
    return doc;
  });

  return { loader, calls };
}

let dbSeq = 0;

function renderReader(loader: PdfLoader, entry = '/reader?doc=a%2Fone.pdf&page=1&term=electrode') {
  dbSeq += 1;
  const repo = createIdbUserDataRepo({ name: `quickdict-p4-reader-${dbSeq}` });
  return render(
    <MemoryRouter initialEntries={['/', entry]}>
      <DictionarySourceProvider source={createTestSource()}>
        <UserDataProvider repo={repo}>
          <Routes>
            <Route path="/" element={<div>来源页</div>} />
            <Route path="/reader" element={<ReaderPage loader={loader} />} />
          </Routes>
          <ToastHost />
        </UserDataProvider>
      </DictionarySourceProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  toast.clear();
});

describe('A14：阅读器定位与高亮', () => {
  it('打开指定页，命中词在文本层里高亮，并显示本页命中数', async () => {
    const { loader, calls } = createFakeLoader();
    renderReader(loader);

    expect(await screen.findByText(/命中词「electrode」本页 2 处/)).toBeInTheDocument();
    const layer = screen.getByTestId('text-layer');
    const marks = within(layer).getAllByText('electrode');
    expect(marks).toHaveLength(2);
    expect(marks[0].tagName).toBe('MARK');
    // styles 里的字体族透传到文本层
    expect((layer.querySelector('.text-layer__item') as HTMLElement).style.fontFamily).toBe('serif');
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    expect(calls.urls[0]).toContain('/api/file?path=a%2Fone.pdf');
  });

  it('按页码参数直接落到该页', async () => {
    const { loader } = createFakeLoader();
    renderReader(loader, '/reader?doc=a%2Fone.pdf&page=2&term=electrode');

    expect(await screen.findByText('2 / 3')).toBeInTheDocument();
    expect(await screen.findByText(/本页 1 处/)).toBeInTheDocument();
  });

  it('缺少文献路径时给出提示而不是白屏', async () => {
    const { loader } = createFakeLoader();
    renderReader(loader, '/reader');

    expect(await screen.findByText('缺少文献路径')).toBeInTheDocument();
  });
});

describe('阅读器翻页与缩放', () => {
  it('← / → 翻页，页码与文本层随之更新', async () => {
    const { loader } = createFakeLoader();
    renderReader(loader);
    await screen.findByTestId('text-layer');

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await screen.findByText('2 / 3')).toBeInTheDocument();
    expect(await screen.findByText(/Second page mentions/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(await screen.findByText('1 / 3')).toBeInTheDocument();
  });

  it('首页时 ← 不越界，末页时 → 不越界', async () => {
    const { loader } = createFakeLoader();
    renderReader(loader);
    await screen.findByTestId('text-layer');

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('1 / 3')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await screen.findByText('3 / 3');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled();
  });

  it('缩放改变页面尺寸', async () => {
    const user = userEvent.setup();
    const { loader } = createFakeLoader();
    renderReader(loader);
    const layer = await screen.findByTestId('text-layer');
    const before = layer.style.width;

    await user.click(screen.getByRole('button', { name: '放大' }));
    expect(await screen.findByText('140%')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('text-layer').style.width).not.toBe(before));
  });
});

describe('选中文字查词', () => {
  it('选中文本后出现查词胶囊，点开词条抽屉', async () => {
    const user = userEvent.setup();
    const { loader } = createFakeLoader();
    renderReader(loader);
    const layer = await screen.findByTestId('text-layer');

    // 只选命中词本身（高亮包着的那一段）
    const target = within(layer).getAllByText('electrode')[0];
    const range = document.createRange();
    range.selectNodeContents(target);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent.mouseUp(layer);

    const capsule = await screen.findByRole('button', { name: '查词「electrode」' });

    await user.click(capsule);
    const drawer = await screen.findByRole('complementary', { name: '词条详情' });
    expect(within(drawer).getByText('electrode')).toBeInTheDocument();
  });

  it('未收录的选词给出提示', async () => {
    const user = userEvent.setup();
    const { loader } = createFakeLoader();
    renderReader(loader, '/reader?doc=a%2Fone.pdf&page=3');
    const layer = await screen.findByTestId('text-layer');

    const target = layer.querySelector('.text-layer__item') as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(target);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent.mouseUp(layer);

    await user.click(await screen.findByRole('button', { name: /查词「/ }));
    expect(await screen.findByText(/本地词库未收录/)).toBeInTheDocument();
  });
});

describe('Esc 与返回', () => {
  it('抽屉开着时 Esc 先关抽屉', async () => {
    const user = userEvent.setup();
    const { loader } = createFakeLoader();
    renderReader(loader);
    const layer = await screen.findByTestId('text-layer');

    const target = within(layer).getAllByText('electrode')[0];
    const range = document.createRange();
    range.selectNodeContents(target);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent.mouseUp(layer);
    await user.click(await screen.findByRole('button', { name: '查词「electrode」' }));
    await screen.findByRole('complementary', { name: '词条详情' });

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('complementary', { name: '词条详情' })).toBeNull());
    expect(screen.queryByText('来源页')).toBeNull();
  });

  it('没有抽屉时 Esc 返回上一页', async () => {
    const { loader } = createFakeLoader();
    renderReader(loader);
    await screen.findByTestId('text-layer');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByText('来源页')).toBeInTheDocument();
  });

  it('离开阅读器时释放 pdf.js 文档', async () => {
    const { loader, calls } = createFakeLoader();
    const view = renderReader(loader);
    await screen.findByTestId('text-layer');

    view.unmount();
    await waitFor(() => expect(calls.destroyed).toBe(1));
  });
});
