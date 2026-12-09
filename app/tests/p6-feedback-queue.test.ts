// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFeedbackQueue, type FeedbackQueue } from '../src/modules/feedback/queue';
import type { FeedbackInput } from '../src/types';

let seq = 0;
let name: string;
let queue: FeedbackQueue;

function inputOf(note: string): FeedbackInput {
  return {
    entry_id: 'neuro-en:eeg',
    pack_id: 'neuro-en',
    pack_hash: 'pack-hash-1',
    type: '错误',
    note,
  };
}

beforeEach(() => {
  seq += 1;
  name = `quickdict-queue-${seq}`;
  queue = createFeedbackQueue(name);
});

describe('离线反馈队列', () => {
  it('新队列为空', async () => {
    expect(await queue.list()).toEqual([]);
  });

  it('入队后能按入队顺序读出来，并带上入队时间', async () => {
    await queue.enqueue(inputOf('第一条'));
    await queue.enqueue(inputOf('第二条'));

    const items = await queue.list();
    expect(items.map((item) => item.input.note)).toEqual(['第一条', '第二条']);
    expect(items.every((item) => typeof item.id === 'number')).toBe(true);
    expect(items.every((item) => !Number.isNaN(Date.parse(item.queuedAt)))).toBe(true);
  });

  it('补写成功后队列清空', async () => {
    await queue.enqueue(inputOf('第一条'));
    await queue.enqueue(inputOf('第二条'));

    const submit = vi.fn(async (_input: FeedbackInput) => undefined);
    expect(await queue.flush(submit)).toEqual({ sent: 2, left: 0 });
    expect(submit.mock.calls.map((call) => call[0].note)).toEqual(['第一条', '第二条']);
    expect(await queue.list()).toEqual([]);
  });

  it('补写中途失败就停下，剩下的留在队列里', async () => {
    await queue.enqueue(inputOf('第一条'));
    await queue.enqueue(inputOf('第二条'));

    let calls = 0;
    const submit = vi.fn(async (_input: FeedbackInput) => {
      calls += 1;
      if (calls === 2) throw new Error('服务还没起来');
    });

    expect(await queue.flush(submit)).toEqual({ sent: 1, left: 1 });
    expect((await queue.list()).map((item) => item.input.note)).toEqual(['第二条']);

    // 服务恢复后再补写一次，只补剩下的那条
    const retry = vi.fn(async (_input: FeedbackInput) => undefined);
    expect(await queue.flush(retry)).toEqual({ sent: 1, left: 0 });
    expect(retry.mock.calls.map((call) => call[0].note)).toEqual(['第二条']);
  });

  it('clear 清空队列', async () => {
    await queue.enqueue(inputOf('第一条'));
    await queue.clear();
    expect(await queue.list()).toEqual([]);
  });
});
