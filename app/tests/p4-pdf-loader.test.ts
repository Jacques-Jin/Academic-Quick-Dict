import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeTask {
  url: string;
  destroyed: number;
  promise: Promise<unknown>;
  destroy(): Promise<void>;
}

const state = vi.hoisted(() => ({
  tasks: [] as FakeTask[],
  failWith: null as Error | null,
  workerSrc: '',
}));

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {
    set workerSrc(value: string) {
      state.workerSrc = value;
    },
    get workerSrc() {
      return state.workerSrc;
    },
  },
  getDocument: ({ url }: { url: string }) => {
    const doc = {
      numPages: 3,
      async getPage(pageNumber: number) {
        return { pageNumber };
      },
    };
    const task: FakeTask = {
      url,
      destroyed: 0,
      promise: state.failWith ? Promise.reject(state.failWith) : Promise.resolve(doc),
      async destroy() {
        task.destroyed += 1;
      },
    };
    state.tasks.push(task);
    return task;
  },
}));

const { loadPdfDocument } = await import('../src/modules/reader/pdfDoc');

beforeEach(() => {
  state.tasks.length = 0;
  state.failWith = null;
  state.workerSrc = '';
});

describe('pdf.js 加载器', () => {
  it('透传文档对象，并把 worker 指到 pdf.js 的 worker 文件', async () => {
    const doc = await loadPdfDocument('/api/file?path=a.pdf');

    expect(doc.numPages).toBe(3);
    expect(await doc.getPage(2)).toEqual({ pageNumber: 2 });
    expect(state.tasks[0].url).toBe('/api/file?path=a.pdf');
    expect(state.workerSrc).toContain('pdf.worker');
  });

  it('销毁落在 loadingTask 上，重复调用只销毁一次', async () => {
    const doc = await loadPdfDocument('/api/file?path=a.pdf');

    await doc.destroy();
    expect(state.tasks[0].destroyed).toBe(1);

    await doc.destroy();
    expect(state.tasks[0].destroyed).toBe(1);
  });

  it('打开失败时把错误抛给调用方', async () => {
    state.failWith = new Error('文献打不开');

    await expect(loadPdfDocument('/api/file?path=a.pdf')).rejects.toThrow('文献打不开');
  });
});
