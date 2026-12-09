import { describe, expect, it } from 'vitest';
import { completionOf, matchedPrefixLength, splitMatch } from '../src/modules/search/highlight';

describe('与已键入内容相同的部分', () => {
  it('前缀部分切出来高亮，其余不高亮', () => {
    expect(splitMatch('electrode', 'elec')).toEqual([
      { text: 'elec', matched: true },
      { text: 'trode', matched: false },
    ]);
  });

  it('大小写、空格与连字符不同也算相同', () => {
    expect(splitMatch('brain computer interface', 'Brain C')).toEqual([
      { text: 'brain c', matched: true },
      { text: 'omputer interface', matched: false },
    ]);
    expect(splitMatch('brain-computer-interface', 'braincomp')).toEqual([
      { text: 'brain-comp', matched: true },
      { text: 'uter-interface', matched: false },
    ]);
  });

  it('重音符号不算差异', () => {
    expect(splitMatch('électroencéphalographie', 'electro')).toEqual([
      { text: 'électro', matched: true },
      { text: 'encéphalographie', matched: false },
    ]);
  });

  it('相同部分出现在词形中间时同样高亮', () => {
    expect(splitMatch('wet electrode', 'elec')).toEqual([
      { text: 'wet ', matched: false },
      { text: 'elec', matched: true },
      { text: 'trode', matched: false },
    ]);
  });

  it('每一处相同部分都高亮', () => {
    expect(splitMatch('dry electrode wet electrode', 'elec')).toEqual([
      { text: 'dry ', matched: false },
      { text: 'elec', matched: true },
      { text: 'trode wet ', matched: false },
      { text: 'elec', matched: true },
      { text: 'trode', matched: false },
    ]);
  });

  it('没有相同部分时整段不高亮', () => {
    expect(splitMatch('brain computer interface', 'bci')).toEqual([
      { text: 'brain computer interface', matched: false },
    ]);
    expect(splitMatch('computer', '')).toEqual([{ text: 'computer', matched: false }]);
    expect(matchedPrefixLength('computer', 'put')).toBe(0);
  });

  it('补全预览 Tab 回填后的内容：是开头时补剩余部分，不是开头时给整词', () => {
    expect(completionOf('electrode', 'elec')).toEqual({ rest: 'trode', whole: '' });
    expect(completionOf('wet electrode', 'elec')).toEqual({ rest: '', whole: 'wet electrode' });
    expect(completionOf('brain computer interface', 'bci')).toEqual({
      rest: '',
      whole: 'brain computer interface',
    });
  });

  it('整词已键入或没键入内容时不给补全', () => {
    expect(completionOf('electrode', 'electrode')).toEqual({ rest: '', whole: '' });
    expect(completionOf('electrode', '')).toEqual({ rest: '', whole: '' });
  });
});
