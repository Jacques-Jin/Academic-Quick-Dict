import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUserDb, type UserDb } from '../server/db/userDb';
import type { WordSnapshot } from '../src/types';
import { makeTempDir, removeDir } from './helpers/temp';

let dir: string;
let db: UserDb;

function snapshot(term: string, packId = 'neuro-en-v0.1'): WordSnapshot {
  return {
    term,
    term_zh: `${term} 的中文名`,
    phonetic: `/${term}/`,
    definitions: [`${term} 的释义一`, `${term} 的释义二`],
    packId,
    packHash: 'pack-hash-1',
  };
}

beforeEach(() => {
  dir = makeTempDir('userdb');
  db = createUserDb(dir);
});

afterEach(() => {
  db.close();
  removeDir(dir);
});

describe('生词本', () => {
  it('新库四张表都是空的', () => {
    expect(db.listWords()).toEqual([]);
    expect(db.listTags()).toEqual([]);
    expect(db.listRecent()).toEqual([]);
    expect(db.listSettings()).toEqual({});
  });

  it('加入生词后能按 id 取回完整快照，重复加入只覆盖不新增', () => {
    db.addWord('neuro-en-v0.1:eeg', '2026-12-08T01:00:00.000Z', snapshot('EEG'));

    const item = db.getWord('neuro-en-v0.1:eeg');
    expect(item?.snapshot.term).toBe('EEG');
    expect(item?.snapshot.definitions).toHaveLength(2);
    expect(item?.addedAt).toBe('2026-12-08T01:00:00.000Z');
    expect(item?.tags).toEqual([]);
    expect(item?.packMissing).toBe(false);

    db.addWord('neuro-en-v0.1:eeg', '2026-12-08T02:00:00.000Z', snapshot('EEG', 'neuro-en-v0.2'));

    expect(db.listWords()).toHaveLength(1);
    expect(db.getWord('neuro-en-v0.1:eeg')?.snapshot.packId).toBe('neuro-en-v0.2');
  });

  it('默认按加入时间倒序，sort=alpha 按词形排序', () => {
    db.addWord('p:beta', '2026-12-08T01:00:00.000Z', snapshot('beta'));
    db.addWord('p:alpha', '2026-12-08T02:00:00.000Z', snapshot('Alpha'));
    db.addWord('p:gamma', '2026-12-08T03:00:00.000Z', snapshot('gamma'));

    expect(db.listWords().map((item) => item.snapshot.term)).toEqual(['gamma', 'Alpha', 'beta']);
    expect(db.listWords({ sort: 'alpha' }).map((item) => item.snapshot.term)).toEqual([
      'Alpha',
      'beta',
      'gamma',
    ]);
  });

  it('移除生词返回 true，不存在返回 false，关联 tag 一并清掉', () => {
    db.addWord('p:eeg', '2026-12-08T01:00:00.000Z', snapshot('EEG'));
    const tag = db.createTag('重点');
    expect(tag).not.toBeNull();
    db.tagEntry('p:eeg', tag!.id);

    expect(db.removeWord('p:eeg')).toBe(true);
    expect(db.removeWord('p:eeg')).toBe(false);
    expect(db.listWords()).toEqual([]);
    expect(db.listTags()[0].count).toBe(0);
  });

  it('词库已移除时标记 packMissing', () => {
    db.addWord('gone-pack:eeg', '2026-12-08T01:00:00.000Z', snapshot('EEG', 'gone-pack'));

    expect(db.listWords({}, new Set(['neuro-en-v0.1']))[0].packMissing).toBe(true);
    expect(db.listWords({}, new Set(['gone-pack']))[0].packMissing).toBe(false);
  });
});

describe('tag', () => {
  it('创建、重名（忽略大小写）、改名、删除', () => {
    const first = db.createTag('重点');
    expect(first).toMatchObject({ name: '重点' });
    expect(first!.color).toMatch(/^#/);

    expect(db.createTag(' 重点 ')).toBeNull();
    expect(db.createTag('ZHONGDIAN')).not.toBeNull();
    expect(db.createTag('   ')).toBeNull();
    expect(db.createTag('x'.repeat(25))).toBeNull();

    const renamed = db.renameTag(first!.id, ' 必背 ');
    expect(renamed?.name).toBe('必背');
    expect(db.renameTag(first!.id, 'zhongdian')).toBeNull();
    expect(db.renameTag(9999, '不存在')).toBeNull();

    expect(db.deleteTag(first!.id)).toBe(true);
    expect(db.deleteTag(first!.id)).toBe(false);
  });

  it('给生词打 tag、去 tag，并统计每个 tag 的词数', () => {
    db.addWord('p:eeg', '2026-12-08T01:00:00.000Z', snapshot('EEG'));
    db.addWord('p:bci', '2026-12-08T02:00:00.000Z', snapshot('BCI'));
    const hard = db.createTag('难词')!;
    const exam = db.createTag('考试')!;

    expect(db.tagEntry('p:eeg', hard.id)).toBe(true);
    expect(db.tagEntry('p:eeg', exam.id)).toBe(true);
    expect(db.tagEntry('p:bci', hard.id)).toBe(true);
    expect(db.tagEntry('p:missing', hard.id)).toBe(false);
    expect(db.tagEntry('p:eeg', 9999)).toBe(false);
    expect(db.tagEntry('p:eeg', hard.id)).toBe(true);

    expect(db.getWord('p:eeg')?.tags.map((tag) => tag.name)).toEqual(['考试', '难词']);
    expect(db.listTags()).toEqual([
      { id: exam.id, name: '考试', color: exam.color, count: 1 },
      { id: hard.id, name: '难词', color: hard.color, count: 2 },
    ]);

    expect(db.untagEntry('p:eeg', hard.id)).toBe(true);
    expect(db.untagEntry('p:eeg', hard.id)).toBe(false);
    expect(db.listTags().find((tag) => tag.id === hard.id)?.count).toBe(1);
  });

  it('按多个 tag 筛选取并集，筛不中时为空', () => {
    db.addWord('p:eeg', '2026-12-08T01:00:00.000Z', snapshot('EEG'));
    db.addWord('p:bci', '2026-12-08T02:00:00.000Z', snapshot('BCI'));
    db.addWord('p:erp', '2026-12-08T03:00:00.000Z', snapshot('ERP'));
    const hard = db.createTag('难词')!;
    const exam = db.createTag('考试')!;
    db.tagEntry('p:eeg', hard.id);
    db.tagEntry('p:bci', exam.id);

    expect(db.listWords({ tagIds: [hard.id] }).map((item) => item.entryId)).toEqual(['p:eeg']);
    expect(
      db
        .listWords({ tagIds: [hard.id, exam.id] })
        .map((item) => item.entryId)
        .sort(),
    ).toEqual(['p:bci', 'p:eeg']);
    expect(db.listWords({ tagIds: [] }).map((item) => item.entryId)).toEqual([
      'p:erp',
      'p:bci',
      'p:eeg',
    ]);
  });
});

describe('最近查询与设置', () => {
  it('最近查询忽略大小写去重、最多 8 条、按时间倒序', () => {
    for (let index = 0; index < 10; index += 1) {
      db.pushRecent(`q${index}`, `2026-12-08T00:00:${String(index).padStart(2, '0')}.000Z`);
    }
    expect(db.listRecent()).toHaveLength(8);
    expect(db.listRecent()[0].query).toBe('q9');

    db.pushRecent('Q9', '2026-12-08T01:00:00.000Z');
    expect(db.listRecent()).toHaveLength(8);
    expect(db.listRecent()[0]).toEqual({ query: 'Q9', at: '2026-12-08T01:00:00.000Z' });

    db.pushRecent('   ', '2026-12-08T02:00:00.000Z');
    expect(db.listRecent()).toHaveLength(8);

    db.clearRecent();
    expect(db.listRecent()).toEqual([]);
  });

  it('设置项可读写覆盖', () => {
    expect(db.getSetting('motion')).toBeNull();
    db.setSetting('motion', 'reduced');
    db.setSetting('scan_root', 'D:/文献');
    db.setSetting('motion', 'off');

    expect(db.listSettings()).toEqual({ motion: 'off', scan_root: 'D:/文献' });
    expect(db.getSetting('motion')).toBe('off');
  });
});

describe('导出与导入', () => {
  it('导出的载荷导入到另一个库后内容一致，无重复无丢失', () => {
    db.addWord('p:eeg', '2026-12-08T01:00:00.000Z', snapshot('EEG'));
    db.addWord('p:bci', '2026-12-08T02:00:00.000Z', snapshot('BCI'));
    const hard = db.createTag('难词')!;
    db.createTag('考试');
    db.tagEntry('p:eeg', hard.id);
    db.setSetting('motion', 'reduced');
    db.pushRecent('eeg', '2026-12-08T03:00:00.000Z');

    const payload = db.exportPayload();
    expect(payload.words).toHaveLength(2);
    expect(payload.tags.map((tag) => tag.name)).toEqual(['考试', '难词']);
    expect(payload.entryTags).toEqual([{ entryId: 'p:eeg', tagName: '难词' }]);

    const otherDir = makeTempDir('userdb-import');
    const other = createUserDb(otherDir);
    try {
      other.importPayload(payload);
      expect(other.exportPayload()).toEqual(payload);

      other.importPayload(payload);
      expect(other.listWords()).toHaveLength(2);
      expect(other.listTags()).toHaveLength(2);
      expect(other.getWord('p:eeg')?.tags.map((tag) => tag.name)).toEqual(['难词']);
    } finally {
      other.close();
      removeDir(otherDir);
    }
  });

  it('导入失败时整批回滚', () => {
    db.addWord('p:eeg', '2026-12-08T01:00:00.000Z', snapshot('EEG'));

    const broken = db.exportPayload();
    broken.words.push({ entryId: 'p:new', addedAt: '2026-12-08T03:00:00.000Z', snapshot: snapshot('NEW') });
    broken.words.push({
      entryId: 'p:bad',
      addedAt: '2026-12-08T04:00:00.000Z',
      snapshot: undefined as never,
    });

    expect(() => db.importPayload(broken)).toThrow();
    expect(db.listWords().map((item) => item.entryId)).toEqual(['p:eeg']);
  });
});

describe('关闭', () => {
  it('重复关闭不报错', () => {
    db.close();
    expect(() => db.close()).not.toThrow();
  });
});
