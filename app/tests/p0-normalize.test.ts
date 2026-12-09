import { describe, expect, it } from 'vitest';
import {
  hasCJK,
  isAsciiAlphaNum,
  makeAcronym,
  makeEntryId,
  normalizeKey,
  normalizeTerm,
  stripAccents,
} from '../src/modules/search/normalize';

describe('normalizeTerm（PRD 5.1 id 归一）', () => {
  it('全小写并去首尾空白', () => {
    expect(normalizeTerm('  Brain-Computer Interface  ')).toBe('brain-computer-interface');
  });

  it('空白与连字符统一为单个连字符', () => {
    expect(normalizeTerm('brain   computer\tinterface')).toBe('brain-computer-interface');
    expect(normalizeTerm('brain--computer')).toBe('brain-computer');
  });

  it('去除其余标点', () => {
    expect(normalizeTerm('electroencephalography (EEG)')).toBe('electroencephalography-eeg');
    expect(normalizeTerm('10-20, 10-10')).toBe('10-20-10-10');
  });

  it('去掉首尾连字符', () => {
    expect(normalizeTerm('-eeg-')).toBe('eeg');
  });

  it('保留中文与重音字母', () => {
    expect(normalizeTerm('Électrode')).toBe('électrode');
    expect(normalizeTerm('脑机 接口')).toBe('脑机-接口');
  });
});

describe('stripAccents / normalizeKey', () => {
  it('法文别名去重音', () => {
    expect(stripAccents('électroencéphalographie')).toBe('electroencephalographie');
    expect(stripAccents('Système Nerveux')).toBe('Systeme Nerveux');
  });

  it('匹配键去掉空格、连字符与标点并小写', () => {
    expect(normalizeKey('Brain-Computer Interface')).toBe('braincomputerinterface');
    expect(normalizeKey('Électrode')).toBe('electrode');
  });

  it('匹配键保留中文', () => {
    expect(normalizeKey('脑机 接口')).toBe('脑机接口');
  });
});

describe('makeEntryId', () => {
  it('由词库 id 与归一词形拼成', () => {
    expect(makeEntryId('neuro-en', 'Brain Computer Interface')).toBe('neuro-en:brain-computer-interface');
  });
});

describe('makeAcronym', () => {
  it('多词取首字母', () => {
    expect(makeAcronym('brain computer interface')).toBe('bci');
    expect(makeAcronym('Brain-Computer Interface')).toBe('bci');
  });

  it('单词返回空串', () => {
    expect(makeAcronym('electrode')).toBe('');
  });
});

describe('字符判定', () => {
  it('hasCJK', () => {
    expect(hasCJK('脑机接口')).toBe(true);
    expect(hasCJK('bci 脑机')).toBe(true);
    expect(hasCJK('bci')).toBe(false);
  });

  it('isAsciiAlphaNum', () => {
    expect(isAsciiAlphaNum('bci123')).toBe(true);
    expect(isAsciiAlphaNum('bci-1')).toBe(false);
    expect(isAsciiAlphaNum('脑机')).toBe(false);
  });
});
