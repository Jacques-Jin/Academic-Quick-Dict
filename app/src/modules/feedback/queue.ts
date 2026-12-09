import type { FeedbackInput } from '../../types';
import { openUserDataDb, type QueuedFeedback } from '../userdata/repoIdb';

export interface FeedbackQueue {
  /** 离线提交：先落本机队列 */
  enqueue(input: FeedbackInput): Promise<number>;
  list(): Promise<QueuedFeedback[]>;
  /** 联网后按入队顺序补写；中途失败就停下，剩下的留在队列里 */
  flush(submit: (input: FeedbackInput) => Promise<unknown>): Promise<{ sent: number; left: number }>;
  clear(): Promise<void>;
}

/** 反馈队列与用户数据同库（PRD 5.4 的 `feedbackQueue` 仓库） */
export function createFeedbackQueue(dbName = 'quickdict-userdata'): FeedbackQueue {
  return {
    async enqueue(input) {
      const database = await openUserDataDb(dbName);
      return Number(
        await database.add('feedbackQueue', { input, queuedAt: new Date().toISOString() }),
      );
    },

    async list() {
      const database = await openUserDataDb(dbName);
      return database.getAll('feedbackQueue');
    },

    async flush(submit) {
      const database = await openUserDataDb(dbName);
      const items = await database.getAll('feedbackQueue');
      let sent = 0;
      for (const item of items) {
        try {
          await submit(item.input);
        } catch {
          break;
        }
        await database.delete('feedbackQueue', item.id as number);
        sent += 1;
      }
      return { sent, left: items.length - sent };
    },

    async clear() {
      await (await openUserDataDb(dbName)).clear('feedbackQueue');
    },
  };
}
