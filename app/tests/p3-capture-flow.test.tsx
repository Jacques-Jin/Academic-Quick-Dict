// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { CaptureOverlay } from '../src/components/capture/CaptureOverlay';
import { PinPanel } from '../src/components/capture/PinPanel';
import { ToastHost, toast } from '../src/components/shell/Toast';
import { TopBar } from '../src/components/shell/TopBar';
import { PinProvider } from '../src/modules/capture/pinState';
import type { CaptureImage, ImageCodec, OcrEngine, OcrWord } from '../src/modules/ocr/types';
import { DictionarySourceProvider } from '../src/modules/packs/SourceContext';
import { createIdbUserDataRepo } from '../src/modules/userdata/repoIdb';
import { UserDataProvider } from '../src/modules/userdata/UserDataContext';
import { PlaceholderPage } from '../src/pages/PlaceholderPage';
import { SearchPage } from '../src/pages/SearchPage';
import { WordbookPage } from '../src/pages/WordbookPage';
import { createTestSource } from './helpers/dictionarySource';

let seq = 0;
let repo: ReturnType<typeof createIdbUserDataRepo>;

function word(text: string, x: number, y: number, width = 60, height = 20): OcrWord {
  return { text, bbox: { x, y, width, height }, confidence: 92 };
}

const PHRASE = [word('Brain', 10, 10, 50, 20), word('computer', 65, 10, 70, 20), word('interface', 140, 10, 70, 20)];

function createCodec(): ImageCodec & { released: CaptureImage[] } {
  const released: CaptureImage[] = [];
  return {
    released,
    async decode(blob) {
      return { width: 400, height: 200, url: 'blob:mock-image', source: {}, blob };
    },
    async crop(image, rect) {
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        url: 'blob:mock-crop',
        source: {},
        blob: image.blob,
      };
    },
    release(image) {
      released.push(image);
    },
  };
}

/** 每次识别按顺序返回一组词，用完就重复最后一组 */
function createEngine(responses: OcrWord[][]): OcrEngine & { calls: number } {
  const engine = {
    calls: 0,
    async recognize() {
      const words = responses[Math.min(engine.calls, responses.length - 1)];
      engine.calls += 1;
      return words;
    },
    async dispose() {},
  };
  return engine;
}

/** 识别结果由测试手动放行，用来观察识别中的界面 */
function createGatedEngine(): OcrEngine & { calls: number; release(words: OcrWord[]): void; fail(message: string): void } {
  let settle: { ok: (words: OcrWord[]) => void; err: (error: Error) => void } | null = null;
  const engine = {
    calls: 0,
    recognize() {
      engine.calls += 1;
      return new Promise<OcrWord[]>((resolve, reject) => {
        settle = { ok: resolve, err: reject };
      });
    },
    async dispose() {},
    release(words: OcrWord[]) {
      settle?.ok(words);
    },
    fail(message: string) {
      settle?.err(new Error(message));
    },
  };
  return engine;
}

function renderApp(engine: OcrEngine, codec: ImageCodec) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <DictionarySourceProvider source={createTestSource()}>
        <UserDataProvider repo={repo}>
          <PinProvider engine={engine} codec={codec}>
            <TopBar status="online" />
            <nav>
              <Link to="/">搜索</Link>
              <Link to="/wordbook">生词本</Link>
              <Link to="/packs">词库</Link>
            </nav>
            <Routes>
              <Route path="/" element={<SearchPage />} />
              <Route path="/wordbook" element={<WordbookPage />} />
              <Route path="/packs" element={<PlaceholderPage title="词库管理" stage="P5" />} />
            </Routes>
            <CaptureOverlay />
            <PinPanel />
            <ToastHost />
          </PinProvider>
        </UserDataProvider>
      </DictionarySourceProvider>
    </MemoryRouter>,
  );
}

function imageFile(): File {
  return new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' });
}

async function pasteImage(file: File): Promise<void> {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }] },
  });
  await act(async () => {
    window.dispatchEvent(event);
  });
}

function drag(node: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }): void {
  fireEvent.pointerDown(node, { button: 0, pointerId: 1, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(node, { pointerId: 1, clientX: to.x, clientY: to.y });
  fireEvent.pointerUp(node, { pointerId: 1, clientX: to.x, clientY: to.y });
}

async function cropAndConfirm(): Promise<void> {
  const box = await screen.findByTestId('crop-box');
  drag(box, { x: 0, y: 0 }, { x: 400, y: 200 });
  await act(async () => {
    fireEvent.keyDown(window, { key: 'Enter' });
  });
}

beforeEach(() => {
  seq += 1;
  repo = createIdbUserDataRepo({ name: `quickdict-capture-${seq}` });
  toast.clear();
});

describe('A7：取词主流程', () => {
  it('粘贴 → 框选 → 确认闪光 → 等待亮线 → 扫描揭示 → 点词开抽屉 → Esc 关闭', async () => {
    const user = userEvent.setup();
    const engine = createGatedEngine();
    renderApp(engine, createCodec());

    await pasteImage(imageFile());
    expect(await screen.findByRole('dialog', { name: '取词裁剪' })).toBeInTheDocument();
    expect(screen.getByTestId('crop-box')).toBeInTheDocument();

    const box = screen.getByTestId('crop-box');
    drag(box, { x: 0, y: 0 }, { x: 400, y: 200 });
    const selection = screen.getByTestId('crop-selection');
    expect(within(selection).getByText('400 x 200')).toBeInTheDocument();

    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter' });
    });

    // 确认闪光与识别中的循环亮线
    expect(document.querySelector('.capture-overlay--flash')).not.toBeNull();
    const looping = await screen.findByTestId('sweep-line');
    expect(looping).toHaveAttribute('data-looping', 'true');

    await act(async () => {
      engine.release([...PHRASE, word('impedance', 10, 40, 80, 20), word('qqx', 100, 40, 40, 20)]);
    });

    const area = await screen.findByTestId('pin-area');
    expect(within(area).getByTestId('highlight-layer')).toBeInTheDocument();
    expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 2 / 识别 5');

    const hits = within(screen.getByTestId('highlight-layer')).getAllByRole('button');
    const phraseHit = hits.find((node) => node.getAttribute('aria-label')?.startsWith('Brain computer interface'));
    expect(phraseHit).toBeDefined();
    await waitFor(() => expect(phraseHit).toHaveAttribute('data-revealed', 'true'));
    expect(screen.getByRole('button', { name: 'qqx：未收录，点击兜底查询' })).toBeInTheDocument();

    await user.click(phraseHit as HTMLElement);
    const drawer = await screen.findByRole('complementary', { name: '词条详情' });
    expect(within(drawer).getByRole('heading', { name: 'brain computer interface' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('complementary', { name: '词条详情' })).toBeNull());
    expect(screen.getByTestId('pin-area')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('pin-area')).toBeNull());
  });

  it('点「粘贴截图」进入等待，按 Esc 取消', async () => {
    const user = userEvent.setup();
    renderApp(createEngine([PHRASE]), createCodec());

    await user.click(screen.getByRole('button', { name: '粘贴截图' }));
    const overlay = await screen.findByRole('dialog', { name: '取词裁剪' });
    expect(within(overlay).getByText('按 Ctrl+V 粘贴截图')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '取词裁剪' })).toBeNull());
  });

  it('等待粘贴时选图片也能进入裁剪态', async () => {
    const user = userEvent.setup();
    renderApp(createEngine([PHRASE]), createCodec());

    await user.click(screen.getByRole('button', { name: '粘贴截图' }));
    const overlay = await screen.findByRole('dialog', { name: '取词裁剪' });
    fireEvent.change(within(overlay).getByLabelText('选择取词图片'), { target: { files: [imageFile()] } });

    expect(await screen.findByTestId('crop-box')).toBeInTheDocument();
  });

  it('顶栏「选图取词」直接进入裁剪态', async () => {
    renderApp(createEngine([PHRASE]), createCodec());

    const topbar = screen.getByRole('banner');
    fireEvent.change(within(topbar).getByLabelText('选择取词图片'), { target: { files: [imageFile()] } });

    expect(await screen.findByTestId('crop-box')).toBeInTheDocument();
  });

  it('框选太小时提示重新框选，不进入识别', async () => {
    const engine = createEngine([PHRASE]);
    renderApp(engine, createCodec());

    await pasteImage(imageFile());
    const box = await screen.findByTestId('crop-box');
    drag(box, { x: 10, y: 10 }, { x: 13, y: 13 });
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter' });
    });

    expect(await screen.findByText('选区太小，请重新框选')).toBeInTheDocument();
    expect(engine.calls).toBe(0);
    expect(screen.queryByTestId('pin-area')).toBeNull();
  });

  it('裁剪态按 Esc 取消，图片被释放', async () => {
    const user = userEvent.setup();
    const codec = createCodec();
    renderApp(createEngine([PHRASE]), codec);

    await pasteImage(imageFile());
    await screen.findByTestId('crop-box');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('crop-box')).toBeNull());
    expect(codec.released).toHaveLength(1);
  });
});

describe('A9：小框重识别', () => {
  it('漏识别的词重识别后加入高亮', async () => {
    const engine = createEngine([PHRASE, [word('impedance', 5, 5, 70, 20)]]);
    renderApp(engine, createCodec());

    await pasteImage(imageFile());
    await cropAndConfirm();

    const area = await screen.findByTestId('pin-area');
    await waitFor(() => expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 1 / 识别 3'));

    drag(area, { x: 10, y: 10 }, { x: 110, y: 60 });
    await waitFor(() => expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 2 / 识别 4'));
    expect(screen.getByRole('button', { name: 'impedance：阻抗' })).toBeInTheDocument();
    expect(screen.queryByText('仍未识别，可放大后重试')).toBeNull();
    expect(engine.calls).toBe(2);
  });

  it('重识别没有新命中时给出失败提示，不报错', async () => {
    const engine = createEngine([PHRASE, []]);
    renderApp(engine, createCodec());

    await pasteImage(imageFile());
    await cropAndConfirm();

    const area = await screen.findByTestId('pin-area');
    await waitFor(() => expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 1 / 识别 3'));

    drag(area, { x: 10, y: 10 }, { x: 110, y: 60 });

    expect(await screen.findByText('仍未识别，可放大后重试')).toBeInTheDocument();
    expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 1 / 识别 3');
    expect(screen.getByTestId('pin-area')).toBeInTheDocument();
  });

  it('小框太小时只提示，不跑识别', async () => {
    const engine = createEngine([PHRASE]);
    renderApp(engine, createCodec());

    await pasteImage(imageFile());
    await cropAndConfirm();
    const area = await screen.findByTestId('pin-area');
    await waitFor(() => expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 1 / 识别 3'));

    drag(area, { x: 10, y: 10 }, { x: 12, y: 12 });

    expect(await screen.findByText('选区太小，请重新框选')).toBeInTheDocument();
    expect(engine.calls).toBe(1);
  });
});

describe('A10：图钉跨区常驻', () => {
  it('切到生词本与词库再回来，图钉仍在原位且高亮与计数不变', async () => {
    const user = userEvent.setup();
    renderApp(createEngine([[...PHRASE, word('impedance', 10, 40, 80, 20)]]), createCodec());

    await pasteImage(imageFile());
    await cropAndConfirm();
    await screen.findByTestId('pin-area');
    await waitFor(() => expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 2 / 识别 4'));
    const before = within(screen.getByTestId('highlight-layer'))
      .getAllByRole('button')
      .map((node) => node.getAttribute('aria-label'));

    await user.click(screen.getByRole('link', { name: '生词本' }));
    expect(await screen.findByText('共 0 词')).toBeInTheDocument();
    expect(screen.getByTestId('pin-area')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: '词库' }));
    expect(await screen.findByText('词库管理')).toBeInTheDocument();
    expect(screen.getByTestId('pin-area')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: '搜索' }));
    expect(await screen.findByRole('combobox')).toBeInTheDocument();

    expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 2 / 识别 4');
    expect(
      within(screen.getByTestId('highlight-layer'))
        .getAllByRole('button')
        .map((node) => node.getAttribute('aria-label')),
    ).toEqual(before);
  });
});

describe('识别失败与未命中', () => {
  it('识别失败时给错误与重试，重试成功后出高亮', async () => {
    const user = userEvent.setup();
    const engine = createGatedEngine();
    renderApp(engine, createCodec());

    await pasteImage(imageFile());
    await cropAndConfirm();
    await screen.findByTestId('sweep-line');

    await act(async () => {
      engine.fail('模型加载失败');
    });

    expect(await screen.findByText('模型加载失败')).toBeInTheDocument();
    expect(screen.getByText('识别失败：模型加载失败')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('sweep-line')).toBeInTheDocument();

    await act(async () => {
      engine.release(PHRASE);
    });
    await waitFor(() => expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 1 / 识别 3'));
  });

  it('没有命中词库时提示可点词兜底，点未收录词给出提示', async () => {
    const user = userEvent.setup();
    renderApp(createEngine([[word('qqx', 10, 10, 40, 20)]]), createCodec());

    await pasteImage(imageFile());
    await cropAndConfirm();

    expect(await screen.findByText('未命中学术词库，可点任意词走兜底')).toBeInTheDocument();
    expect(screen.getByTestId('pin-counts')).toHaveTextContent('命中 0 / 识别 1');

    await user.click(screen.getByRole('button', { name: 'qqx：未收录，点击兜底查询' }));
    expect(await screen.findByText('本地词库未收录「qqx」')).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: '词条详情' })).toBeNull();
  });

  it('未命中的词点击后走 ECDICT 兜底查询并标注来源', async () => {
    const user = userEvent.setup();
    renderApp(createEngine([[word('signal', 10, 10, 60, 20)]]), createCodec());

    await pasteImage(imageFile());
    await cropAndConfirm();
    await screen.findByText('未命中学术词库，可点任意词走兜底');

    await user.click(screen.getByRole('button', { name: 'signal：未收录，点击兜底查询' }));
    const drawer = await screen.findByRole('complementary', { name: '词条详情' });
    expect(within(drawer).getByRole('heading', { name: 'signal' })).toBeInTheDocument();
    expect(within(drawer).getByText('学术词库未收录，以下为该词通用释义')).toBeInTheDocument();
  });
});
