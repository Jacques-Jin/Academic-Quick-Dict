import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { APP_VERSION, DATA_ROOT, FEEDBACK_DIR } from '../config';
import { sha256File, sha256Hex } from '../lib/hash';
import type { FeedbackFileInfo, FeedbackInput, FeedbackRecord, FeedbackState } from '../../src/types';

export type { FeedbackFileInfo, FeedbackState };

export const FEEDBACK_FILE = 'feedback.jsonl';
export const NOTE_MAX = 2000;

const TYPES: FeedbackRecord['type'][] = ['不够详细', '看不懂', '错误', '其他'];

function feedbackPath(dir: string): string {
  return path.join(dir, FEEDBACK_FILE);
}

function relative(file: string): string {
  return path.relative(DATA_ROOT, file).split(path.sep).join('/');
}

export function readFeedback(dir = FEEDBACK_DIR): FeedbackState {
  const file = feedbackPath(dir);
  if (!fs.existsSync(file)) {
    return { file: relative(file), path: file, sha256: null, bytes: 0, records: [], malformed: 0 };
  }

  const text = fs.readFileSync(file, 'utf8');
  const records: FeedbackRecord[] = [];
  let malformed = 0;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    try {
      records.push(JSON.parse(line) as FeedbackRecord);
    } catch {
      malformed += 1;
    }
  }

  return {
    file: relative(file),
    path: file,
    sha256: sha256Hex(text),
    bytes: Buffer.byteLength(text),
    records,
    malformed,
  };
}

export interface AppendResult {
  record: FeedbackRecord;
  state: FeedbackState;
}

/** 追加一条反馈并返回落盘后的文件信息（含重算的 SHA-256） */
export function appendFeedback(
  input: FeedbackInput,
  dir = FEEDBACK_DIR,
  now = new Date(),
): AppendResult {
  const record: FeedbackRecord = {
    entry_id: input.entry_id,
    pack_id: input.pack_id,
    pack_hash: input.pack_hash,
    type: input.type,
    note: input.note,
    time: now.toISOString(),
    version: APP_VERSION,
  };

  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(feedbackPath(dir), `${JSON.stringify(record)}\n`, 'utf8');
  return { record, state: readFeedback(dir) };
}

export function exportFeedback(dir = FEEDBACK_DIR, now = new Date()): FeedbackState {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const name = `feedback-export-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.jsonl`;
  const source = feedbackPath(dir);
  const target = path.join(dir, name);

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(target, fs.existsSync(source) ? fs.readFileSync(source, 'utf8') : '', 'utf8');

  const text = fs.readFileSync(target, 'utf8');
  return {
    file: relative(target),
    path: target,
    sha256: sha256Hex(text),
    bytes: Buffer.byteLength(text),
    records: readFeedback(dir).records,
    malformed: 0,
  };
}

function fail(res: import('express').Response, status: number, error: string, message: string): void {
  res.status(status).json({ error, message });
}

export function createFeedbackRouter(feedbackDir = FEEDBACK_DIR): Router {
  const router = Router();

  router.get('/feedback', (_req, res) => {
    res.json(readFeedback(feedbackDir));
  });

  router.post('/feedback', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const type = body.type as FeedbackRecord['type'];
    if (!TYPES.includes(type)) {
      fail(res, 400, 'bad_type', '反馈类型只能是 不够详细 / 看不懂 / 错误 / 其他');
      return;
    }
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (note.length > NOTE_MAX) {
      fail(res, 400, 'note_too_long', `备注最多 ${NOTE_MAX} 个字符`);
      return;
    }
    const text = (key: string): string => (typeof body[key] === 'string' ? (body[key] as string) : '');

    const result = appendFeedback(
      {
        entry_id: text('entry_id'),
        pack_id: text('pack_id'),
        pack_hash: text('pack_hash'),
        type,
        note,
      },
      feedbackDir,
    );
    res.status(201).json(result);
  });

  router.post('/feedback/export', (_req, res) => {
    res.json(exportFeedback(feedbackDir));
  });

  return router;
}

/** 测试与脚本用：按路径重算文件哈希，和接口返回的 sha256 对照 */
export async function feedbackFileSha256(dir = FEEDBACK_DIR): Promise<string | null> {
  const file = feedbackPath(dir);
  if (!fs.existsSync(file)) return null;
  return sha256File(file);
}
