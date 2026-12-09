import { describe, expect, it } from 'vitest';
import {
  containsRoot,
  dropContainedRoots,
  findRootOverlaps,
  normalizeRootPath,
  parseRootsSetting,
  serializeRootsSetting,
} from '../src/lib/scanRoots';

describe('语料根目录归一', () => {
  it('反斜杠、重复斜杠与结尾斜杠都收成一种写法', () => {
    expect(normalizeRootPath('  D:\\文献\\教材\\  ')).toBe('D:/文献/教材');
    expect(normalizeRootPath('D:/文献//教材/')).toBe('D:/文献/教材');
    expect(normalizeRootPath('D:/文献')).toBe('D:/文献');
    expect(normalizeRootPath('')).toBe('');
    expect(normalizeRootPath('   ')).toBe('');
  });

  it('盘符根目录与文件系统根保留结尾斜杠', () => {
    expect(normalizeRootPath('C:\\')).toBe('C:/');
    expect(normalizeRootPath('c:')).toBe('c:/');
    expect(normalizeRootPath('/')).toBe('/');
  });
});

describe('包含关系检测', () => {
  it('父子目录算包含，同级与同名前缀不算', () => {
    expect(containsRoot('D:/语料', 'D:/语料/教材')).toBe(true);
    expect(containsRoot('D:/语料', 'D:/语料')).toBe(true);
    expect(containsRoot('D:/语料', 'D:/语料2')).toBe(false);
    expect(containsRoot('D:/语料/教材', 'D:/语料')).toBe(false);
  });

  it('大小写与分隔符不同也认得出是同一个目录', () => {
    expect(containsRoot('d:/语料', 'D:\\语料\\教材')).toBe(true);
    expect(findRootOverlaps(['D:/语料', 'd:\\语料\\'])).toEqual([
      { parent: 'D:/语料', child: 'd:\\语料\\', duplicate: true },
    ]);
  });

  it('每一对包含关系都指出谁包含谁，空项不参与', () => {
    expect(findRootOverlaps(['D:/语料', 'D:/语料/教材', 'D:/讲义', ''])).toEqual([
      { parent: 'D:/语料', child: 'D:/语料/教材', duplicate: false },
    ]);
    expect(findRootOverlaps(['', '   '])).toEqual([]);
    expect(findRootOverlaps(['D:/语料', 'D:/讲义'])).toEqual([]);
  });

  it('去重后只留最外层的根目录，顺序不变', () => {
    expect(dropContainedRoots(['D:/语料/教材', 'D:/语料', 'd:/语料', 'D:/讲义', ''])).toEqual([
      'D:/语料',
      'D:/讲义',
    ]);
  });
});

describe('设置项读写', () => {
  it('存的是 JSON 字符串数组，读取时归一', () => {
    expect(parseRootsSetting(JSON.stringify(['D:\\语料\\', ' D:/讲义 ']))).toEqual(['D:/语料', 'D:/讲义']);
    expect(serializeRootsSetting(['D:\\语料\\', '', '  ', 'D:/讲义'])).toBe(
      JSON.stringify(['D:/语料', 'D:/讲义']),
    );
  });

  it('只有旧的单值 scan_root 时按一个根目录读出来', () => {
    expect(parseRootsSetting(undefined, 'D:\\语料\\')).toEqual(['D:/语料']);
    expect(parseRootsSetting('不是 JSON', 'D:/语料')).toEqual(['D:/语料']);
    expect(parseRootsSetting(undefined, undefined)).toEqual([]);
    expect(parseRootsSetting('[]', 'D:/语料')).toEqual([]);
  });

  it('数组里混进非字符串项时丢掉', () => {
    expect(parseRootsSetting(JSON.stringify(['D:/语料', 3, null]))).toEqual(['D:/语料']);
  });
});
