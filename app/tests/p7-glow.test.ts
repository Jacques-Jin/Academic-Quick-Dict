import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOAST_MS } from '../src/components/shell/Toast';
import { GLOW_MIN_MS, GLOW_THRESHOLD_MS } from '../src/hooks/useGlowWait';

function source(relative: string): string {
  return readFileSync(resolve(__dirname, '..', relative), 'utf8');
}

describe('亮线与 Toast 的参数定稿（PRD 2.1、2.6）', () => {
  it('等待掩盖规则的阈值与最短时长按 PRD 取值', () => {
    expect(GLOW_THRESHOLD_MS).toBe(200);
    expect(GLOW_MIN_MS).toBe(400);
  });

  it('Toast 默认 2.5 s，带撤销动作的 3 s', () => {
    expect(TOAST_MS).toBe(2500);
    const wordbook = source('src/pages/WordbookPage.tsx');
    expect(wordbook).toMatch(/const UNDO_MS = 3000/);
    expect(wordbook).toMatch(/durationMs: UNDO_MS/);
  });

  it('全站没有转圈：样式里没有旋转关键帧', () => {
    const styles = ['base.css', 'boot.css', 'capture.css', 'components.css', 'motion.css', 'origin.css', 'packs.css']
      .map((name) => source(`src/styles/${name}`))
      .join('\n');
    expect(styles).not.toMatch(/@keyframes[^}]*spin/);
    expect(styles).not.toMatch(/rotate\(/);
  });
});

describe('等待掩盖规则的全站一致性（C67）', () => {
  /** 可能超过 200 ms 的调用点：必须在同一语句里包 runGlow( */
  const mustGlow: { file: string; pattern: RegExp }[] = [
    { file: 'src/pages/PacksPage.tsx', pattern: /api\.setState\(/g },
    { file: 'src/pages/PacksPage.tsx', pattern: /api\.remove\(/g },
    { file: 'src/pages/WordbookPage.tsx', pattern: /(?<!\w)unstar\(/g },
    { file: 'src/pages/WordbookPage.tsx', pattern: /(?<!\w)restore\(/g },
    { file: 'src/pages/WordbookPage.tsx', pattern: /renameTag\(/g },
    { file: 'src/pages/WordbookPage.tsx', pattern: /deleteTag\(/g },
    { file: 'src/pages/OriginPage.tsx', pattern: /repo\.setSetting\(/g },
    { file: 'src/pages/SearchPage.tsx', pattern: /(?<!\w)resolve\(/g },
    { file: 'src/pages/EntryPage.tsx', pattern: /(?<!\w)resolve\(/g },
    { file: 'src/components/entry/EntryActions.tsx', pattern: /(?<!\w)unstar\(/g },
    { file: 'src/components/entry/EntryActions.tsx', pattern: /(?<!\w)star\(/g },
    { file: 'src/components/entry/EntryActions.tsx', pattern: /tagEntry\(/g },
    { file: 'src/components/entry/EntryActions.tsx', pattern: /untagEntry\(/g },
    { file: 'src/components/entry/EntryActions.tsx', pattern: /createTag\(/g },
    { file: 'src/components/feedback/FeedbackForm.tsx', pattern: /api\.submit\(/g },
    { file: 'src/components/feedback/FeedbackForm.tsx', pattern: /queue\.enqueue\(/g },
  ];

  it('每个慢调用点前面都有 runGlow(', () => {
    const missing: string[] = [];
    for (const { file, pattern } of mustGlow) {
      const text = source(file);
      for (const match of text.matchAll(pattern)) {
        const before = text.slice(Math.max(0, match.index - 240), match.index);
        if (!/runGlow\(/.test(before)) missing.push(`${file}: ${match[0]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('这些文件都引入了 useGlowWait', () => {
    const files = [...new Set(mustGlow.map((item) => item.file))];
    for (const file of files) {
      expect(source(file), file).toMatch(/useGlowWait/);
    }
  });

  it('阅读器的打开文献、翻页与选中查词都接在同一个亮线开关上', () => {
    const reader = source('src/pages/ReaderPage.tsx');
    expect(reader).toMatch(/useGlowFlag\(docLoading \|\| pageLoading \|\| entryLoading\)/);
    expect(reader).toMatch(/setDocLoading\(true\)/);
  });

  it('凡是渲染亮线的文件都用等待钩子驱动', () => {
    const files = [
      'src/pages/SearchPage.tsx',
      'src/pages/EntryPage.tsx',
      'src/pages/WordbookPage.tsx',
      'src/pages/OriginPage.tsx',
      'src/pages/ReaderPage.tsx',
      'src/pages/PacksPage.tsx',
      'src/pages/FeedbackPage.tsx',
      'src/pages/SettingsPage.tsx',
      'src/components/entry/EntryActions.tsx',
      'src/components/feedback/FeedbackForm.tsx',
    ];
    for (const file of files) {
      const text = source(file);
      expect(text, file).toMatch(/<GlowLine/);
      expect(text, file).toMatch(/useGlowWait|useGlowFlag/);
    }
  });
});
