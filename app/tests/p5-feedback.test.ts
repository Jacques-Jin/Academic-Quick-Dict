import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_VERSION, DATA_ROOT, FEEDBACK_DIR } from '../server/config';
import { createUserDb, type UserDb } from '../server/db/userDb';
import { startServer } from '../server/index';
import {
  feedbackFileSha256,
  readFeedback,
  type AppendResult,
  type FeedbackState,
} from '../server/routes/feedback';
import { sha256File } from '../server/lib/hash';
import type { FeedbackRecord } from '../src/types';
import { makeTempDir, removeDir } from './helpers/temp';

/** file 字段的口径：相对词典根的路径，分隔符统一成 / */
function relToRoot(abs: string): string {
  return path.relative(DATA_ROOT, abs).split(path.sep).join('/');
}

interface Reply<T> {
  status: number;
  body: T;
}

function makeClient(base: string) {
  return async function call<T>(url: string, init: RequestInit = {}): Promise<Reply<T>> {
    const res = await fetch(`${base}${url}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  };
}

describe('反馈接口（A19 / A20）', () => {
  let feedbackDir: string;
  let userDir: string;
  let db: UserDb;
  let server: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof makeClient>;

  beforeAll(async () => {
    feedbackDir = makeTempDir('feedback');
    userDir = makeTempDir('feedback-user');
    db = createUserDb(userDir);
    server = await startServer(0, { userDb: db, userdataDir: userDir, feedbackDir });
    call = makeClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    removeDir(feedbackDir);
    removeDir(userDir);
  });

  it('还没有反馈时文件不存在，哈希为空', async () => {
    const state = await call<FeedbackState>('/api/feedback');
    expect(state.status).toBe(200);
    expect(state.body.path).toBe(path.join(feedbackDir, 'feedback.jsonl'));
    expect(state.body.file).toBe(relToRoot(state.body.path));
    expect(state.body.sha256).toBeNull();
    expect(state.body.bytes).toBe(0);
    expect(state.body.records).toEqual([]);
  });

  it('默认目录下的反馈文件就是词典根的 feedback/feedback.jsonl', () => {
    // 只读，不往真实数据目录写东西
    const state = readFeedback();
    expect(state.path).toBe(path.join(FEEDBACK_DIR, 'feedback.jsonl'));
    expect(state.file).toBe('feedback/feedback.jsonl');
  });

  it('A19：提交一条「错误」反馈，JSONL 多一行且七字段齐全', async () => {
    const created = await call<AppendResult>('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({
        entry_id: 'neuro-en:electrode',
        pack_id: 'neuro-en',
        pack_hash: 'pack-hash-1',
        type: '错误',
        note: '释义第 2 条过时了',
      }),
    });
    expect(created.status).toBe(201);

    const record = created.body.record;
    expect(Object.keys(record).sort()).toEqual(
      ['entry_id', 'note', 'pack_hash', 'pack_id', 'time', 'type', 'version'].sort(),
    );
    expect(record.type).toBe('错误');
    expect(record.version).toBe(APP_VERSION);
    expect(new Date(record.time).toString()).not.toBe('Invalid Date');

    const file = path.join(feedbackDir, 'feedback.jsonl');
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual(record);
  });

  it('A19：界面拿到的哈希与重新计算的文件哈希一致', async () => {
    const state = await call<FeedbackState>('/api/feedback');
    const recomputed = await feedbackFileSha256(feedbackDir);
    const byPath = await sha256File(path.join(feedbackDir, 'feedback.jsonl'));

    expect(state.body.sha256).toBe(recomputed);
    expect(state.body.sha256).toBe(byPath);
    expect(state.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(state.body.bytes).toBe(fs.statSync(path.join(feedbackDir, 'feedback.jsonl')).size);
  });

  it('缺词反馈词条与词库字段为空串，备注带 [缺词] 前缀', async () => {
    const created = await call<AppendResult>('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({
        entry_id: '',
        pack_id: '',
        pack_hash: '',
        type: '其他',
        note: '[缺词] quantum\n文献里常见',
      }),
    });
    expect(created.status).toBe(201);
    expect(created.body.record.entry_id).toBe('');
    expect(created.body.record.pack_id).toBe('');
    expect(created.body.record.pack_hash).toBe('');
    expect(created.body.record.note.startsWith('[缺词] quantum')).toBe(true);

    const list = await call<FeedbackState>('/api/feedback');
    expect(list.body.records).toHaveLength(2);
    expect(list.body.malformed).toBe(0);
  });

  it('类型不合法或备注过长时返回 400，不写文件', async () => {
    const badType = await call<{ error: string }>('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({ type: '随便写', note: '' }),
    });
    expect(badType.status).toBe(400);
    expect(badType.body.error).toBe('bad_type');

    const longNote = await call<{ error: string }>('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({ type: '错误', note: 'x'.repeat(2001) }),
    });
    expect(longNote.status).toBe(400);
    expect(longNote.body.error).toBe('note_too_long');

    const state = await call<FeedbackState>('/api/feedback');
    expect(state.body.records).toHaveLength(2);
  });

  it('A20：导出文件内容与列表一致，哈希等于文件实算', async () => {
    const before = await call<FeedbackState>('/api/feedback');
    const exported = await call<FeedbackState>('/api/feedback/export', { method: 'POST' });

    expect(exported.status).toBe(200);
    expect(path.basename(exported.body.file)).toMatch(/^feedback-export-\d{8}\.jsonl$/);
    expect(exported.body.path).toBe(path.join(feedbackDir, path.basename(exported.body.file)));
    expect(exported.body.file).toBe(relToRoot(exported.body.path));
    expect(exported.body.records).toEqual(before.body.records);

    const file = path.join(feedbackDir, path.basename(exported.body.file));
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.trim().split('\n').map((line) => JSON.parse(line) as FeedbackRecord);
    expect(lines).toEqual(before.body.records);
    expect(exported.body.sha256).toBe(await sha256File(file));
    // 导出只是副本，原文件不动
    expect((await call<FeedbackState>('/api/feedback')).body.sha256).toBe(before.body.sha256);
  });

  it('文件里出现坏行时列表跳过并计数，哈希仍按整个文件算', async () => {
    fs.appendFileSync(path.join(feedbackDir, 'feedback.jsonl'), 'not json\n', 'utf8');
    const state = await call<FeedbackState>('/api/feedback');
    expect(state.body.malformed).toBe(1);
    expect(state.body.records).toHaveLength(2);
    expect(state.body.sha256).toBe(await feedbackFileSha256(feedbackDir));
  });
});
