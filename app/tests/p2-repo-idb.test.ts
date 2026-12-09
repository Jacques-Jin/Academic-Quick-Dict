import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api';
import { createIdbUserDataRepo } from '../src/modules/userdata/repoIdb';
import type { UserDataRepo } from '../src/modules/userdata/repo';
import { sha256Hex } from '../src/lib/hash';
import { canonicalJson, payloadOf } from '../src/modules/userdata/transfer';
import type { WordSnapshot } from '../src/types';

let seq = 0;
let name: string;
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

beforeEach(() => {
  seq += 1;
  name = `quickdict-idb-${seq}`;
  repo = createIdbUserDataRepo({ name });
});

describe('IndexedDB 生词本', () => {
  it('新库为空', async () => {
    expect(await repo.listWords()).toEqual([]);
    expect(await repo.listTags()).toEqual([]);
    expect(await repo.listRecent()).toEqual([]);
    expect(await repo.listSettings()).toEqual({});
  });

  it('加入生词、重复加入覆盖、默认按时间倒序', async () => {
    const first = await repo.addWord('p:eeg', snapshot('EEG'), '2026-12-08T01:00:00.000Z');
    expect(first.entryId).toBe('p:eeg');
    expect(first.snapshot.definitions).toEqual(['EEG 的释义']);
    expect(first.tags).toEqual([]);
    expect(first.packMissing).toBe(false);

    await repo.addWord('p:alpha', snapshot('Alpha'), '2026-12-08T02:00:00.000Z');
    await repo.addWord('p:gamma', snapshot('gamma'), '2026-12-08T03:00:00.000Z');
    await repo.addWord('p:eeg', snapshot('EEG', 'neuro-en-v0.2'), '2026-12-08T04:00:00.000Z');

    const words = await repo.listWords();
    expect(words.map((item) => item.entryId)).toEqual(['p:eeg', 'p:gamma', 'p:alpha']);
    expect(words[0].snapshot.packId).toBe('neuro-en-v0.2');

    const alpha = await repo.listWords({ sort: 'alpha' });
    expect(alpha.map((item) => item.snapshot.term)).toEqual(['Alpha', 'EEG', 'gamma']);
  });

  it('移除生词连带清掉关联', async () => {
    await repo.addWord('p:eeg', snapshot('EEG'));
    const tag = await repo.createTag('难词');
    await repo.tagEntry('p:eeg', tag.id);

    await repo.removeWord('p:eeg');

    expect(await repo.listWords()).toEqual([]);
    expect((await repo.listTags())[0].count).toBe(0);
  });

  it('按已知词库标记 packMissing', async () => {
    const scoped = createIdbUserDataRepo({
      name: `${name}-known`,
      knownPackIds: () => new Set(['neuro-en']),
    });
    await scoped.addWord('p:eeg', snapshot('EEG'));
    await scoped.addWord('gone:x', snapshot('x', 'gone-pack'));

    const words = await scoped.listWords();
    expect(words.find((item) => item.entryId === 'p:eeg')?.packMissing).toBe(false);
    expect(words.find((item) => item.entryId === 'gone:x')?.packMissing).toBe(true);
  });
});

describe('IndexedDB tag', () => {
  it('创建、重名、空名、超长、改名、删除', async () => {
    const first = await repo.createTag('  难词 ');
    expect(first.name).toBe('难词');
    expect(first.id).toBeGreaterThan(0);
    expect(first.color).toMatch(/^#/);

    await expect(repo.createTag('难词')).rejects.toMatchObject({ status: 409 });
    await expect(repo.createTag('   ')).rejects.toMatchObject({ status: 400 });
    await expect(repo.createTag('x'.repeat(25))).rejects.toMatchObject({ status: 400 });

    const second = await repo.createTag('考试');
    const renamed = await repo.renameTag(second.id, '必背');
    expect(renamed.name).toBe('必背');

    await expect(repo.renameTag(second.id, '难词')).rejects.toMatchObject({ status: 409 });
    await expect(repo.renameTag(9999, '不存在')).rejects.toMatchObject({ status: 404 });

    await repo.deleteTag(second.id);
    expect((await repo.listTags()).map((tag) => tag.name)).toEqual(['难词']);
    await expect(repo.deleteTag(second.id)).rejects.toBeInstanceOf(ApiError);
  });

  it('打 tag、去 tag、计数与按 tag 筛选', async () => {
    await repo.addWord('p:eeg', snapshot('EEG'), '2026-12-08T01:00:00.000Z');
    await repo.addWord('p:bci', snapshot('BCI'), '2026-12-08T02:00:00.000Z');
    await repo.addWord('p:erp', snapshot('ERP'), '2026-12-08T03:00:00.000Z');
    const hard = await repo.createTag('难词');
    const exam = await repo.createTag('考试');

    const tagged = await repo.tagEntry('p:eeg', hard.id);
    expect(tagged.tags.map((tag) => tag.name)).toEqual(['难词']);
    await repo.tagEntry('p:eeg', exam.id);
    await repo.tagEntry('p:bci', exam.id);

    await expect(repo.tagEntry('p:missing', hard.id)).rejects.toMatchObject({ status: 404 });
    await expect(repo.tagEntry('p:eeg', 9999)).rejects.toMatchObject({ status: 404 });

    const tags = await repo.listTags();
    expect(tags.map((tag) => [tag.name, tag.count])).toEqual([
      ['考试', 2],
      ['难词', 1],
    ]);

    expect((await repo.listWords({ tagIds: [hard.id] })).map((item) => item.entryId)).toEqual(['p:eeg']);
    expect(
      (await repo.listWords({ tagIds: [hard.id, exam.id] })).map((item) => item.entryId).sort(),
    ).toEqual(['p:bci', 'p:eeg']);
    expect((await repo.listWords({ tagIds: [] })).map((item) => item.entryId)).toEqual([
      'p:erp',
      'p:bci',
      'p:eeg',
    ]);

    const untagged = await repo.untagEntry('p:eeg', hard.id);
    expect(untagged.tags.map((tag) => tag.name)).toEqual(['考试']);
  });
});

describe('IndexedDB 最近查询与设置', () => {
  it('最近查询忽略大小写去重、最多 8 条', async () => {
    for (let index = 0; index < 10; index += 1) {
      await repo.pushRecent(`q${index}`);
    }
    let recent = await repo.listRecent();
    expect(recent).toHaveLength(8);

    recent = await repo.pushRecent('Q9');
    expect(recent).toHaveLength(8);
    expect(recent.filter((item) => item.query.toLowerCase() === 'q9')).toHaveLength(1);

    expect(await repo.pushRecent('   ')).toHaveLength(8);

    await repo.clearRecent();
    expect(await repo.listRecent()).toEqual([]);
  });

  it('设置项可读写覆盖', async () => {
    await repo.setSetting('motion', 'reduced');
    await repo.setSetting('scan_root', 'D:/文献');
    await repo.setSetting('motion', 'off');

    expect(await repo.listSettings()).toEqual({ motion: 'off', scan_root: 'D:/文献' });
  });
});

describe('IndexedDB 导出与导入', () => {
  async function seed(): Promise<void> {
    await repo.addWord('p:eeg', snapshot('EEG'), '2026-12-08T01:00:00.000Z');
    const tag = await repo.createTag('难词');
    await repo.tagEntry('p:eeg', tag.id);
    await repo.setSetting('motion', 'reduced');
    await repo.pushRecent('eeg');
  }

  it('导出带校验值且不落盘，原样导入摘要为零', async () => {
    await seed();

    const exported = await repo.exportAll();
    expect(exported.file).toBeNull();
    expect(exported.data.payloadSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(exported.data.words).toHaveLength(1);

    const summary = await repo.importAll(exported.data);
    expect(summary.words).toEqual({ added: 0, updated: 0 });
    expect(summary.conflicts).toEqual([]);
    expect((await repo.listWords())).toHaveLength(1);
    expect((await repo.listTags())).toHaveLength(1);
  });

  it('导入有差异的文件按导入方覆盖并列出冲突', async () => {
    await seed();
    const exported = await repo.exportAll();

    const next = structuredClone(exported.data);
    next.words[0].snapshot.definitions = ['改过的释义'];
    next.words.push({
      entryId: 'p:erp',
      addedAt: '2026-12-08T05:00:00.000Z',
      snapshot: snapshot('ERP'),
    });
    next.tags.push({ name: '新标签', color: '#7dd3fc' });
    next.entryTags.push({ entryId: 'p:erp', tagName: '新标签' });
    next.payloadSha256 = await sha256Hex(canonicalJson(payloadOf(next)));

    const summary = await repo.importAll(next);
    expect(summary.words).toEqual({ added: 1, updated: 1 });
    expect(summary.tags).toEqual({ added: 1, updated: 0 });
    expect(summary.entryTags.added).toBe(1);
    expect(summary.conflicts).toHaveLength(1);

    const words = await repo.listWords({ sort: 'alpha' });
    expect(words.find((item) => item.entryId === 'p:eeg')?.snapshot.definitions).toEqual(['改过的释义']);
    const erp = words.find((item) => item.entryId === 'p:erp');
    expect(erp?.tags.map((tag) => tag.name)).toEqual(['新标签']);
  });

  it('被改动或格式不对的文件拒收', async () => {
    await seed();
    const exported = await repo.exportAll();

    const tampered = structuredClone(exported.data);
    tampered.words.push({
      entryId: 'p:tampered',
      addedAt: '2026-12-08T06:00:00.000Z',
      snapshot: snapshot('tampered'),
    });

    await expect(repo.importAll(tampered)).rejects.toMatchObject({ status: 400 });
    await expect(repo.importAll({ schema: 'other' })).rejects.toMatchObject({ status: 400 });
    expect((await repo.listWords()).map((item) => item.entryId)).toEqual(['p:eeg']);
  });
});

describe('IndexedDB 持久化', () => {
  it('重新打开同名库后生词、tag、最近查询、设置都还在', async () => {
    await repo.addWord('p:eeg', snapshot('EEG'), '2026-12-08T01:00:00.000Z');
    const tag = await repo.createTag('难词');
    await repo.tagEntry('p:eeg', tag.id);
    await repo.setSetting('motion', 'reduced');
    await repo.pushRecent('eeg');

    const reopened = createIdbUserDataRepo({ name });

    const words = await reopened.listWords();
    expect(words).toHaveLength(1);
    expect(words[0].tags.map((item) => item.name)).toEqual(['难词']);
    expect(await reopened.listTags()).toHaveLength(1);
    expect(await reopened.listRecent()).toHaveLength(1);
    expect(await reopened.listSettings()).toEqual({ motion: 'reduced' });
  });
});
