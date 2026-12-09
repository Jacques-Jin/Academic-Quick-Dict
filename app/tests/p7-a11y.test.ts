import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesDir = resolve(__dirname, '../src/styles');
const files = readdirSync(stylesDir)
  .filter((name) => name.endsWith('.css'))
  .map((name) => ({
    name,
    css: readFileSync(resolve(stylesDir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
  }));

interface Rule {
  file: string;
  selector: string;
  body: string;
}

/** 逐条取规则；@media 里的内层规则按选择器取到，@keyframes 的百分比帧也会被取到但没有 color 声明 */
function rules(): Rule[] {
  const out: Rule[] = [];
  for (const { name, css } of files) {
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].trim().replace(/\s+/g, ' ');
      if (selector.startsWith('@')) continue;
      out.push({ file: name, selector, body: match[2] });
    }
  }
  return out;
}

const ALL_RULES = rules();

function rulesFor(selector: string): Rule[] {
  return ALL_RULES.filter((rule) => rule.selector.split(',').some((part) => part.trim() === selector));
}

/* ---------- 颜色解析与对比度 ---------- */

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? [...clean].map((ch) => ch + ch).join('') : clean;
  return [0, 2, 4].map((index) => Number.parseInt(full.slice(index, index + 2), 16)) as Rgb;
}

function parseColor(value: string): { rgb: Rgb; alpha: number } | null {
  const raw = value.trim();
  if (raw === 'transparent' || raw === 'inherit' || raw === 'currentColor') return null;

  const rgba = raw.match(/^rgba?\(([^)]+)\)$/);
  if (rgba) {
    const parts = rgba[1].split(',').map((part) => Number.parseFloat(part.trim()));
    if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
    return { rgb: [parts[0], parts[1], parts[2]], alpha: parts[3] ?? 1 };
  }
  if (/^#[0-9a-f]{3,8}$/i.test(raw)) {
    const rgb = hexToRgb(raw.slice(0, 7));
    const alpha = raw.length === 9 ? Number.parseInt(raw.slice(7, 9), 16) / 255 : 1;
    return { rgb, alpha };
  }
  return null;
}

function tokens(): Map<string, string> {
  const css = files.find((file) => file.name === 'tokens.css')?.css ?? '';
  const map = new Map<string, string>();
  for (const match of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) map.set(match[1], match[2].trim());
  return map;
}

const TOKENS = tokens();

function resolveValue(value: string, depth = 0): string {
  if (depth > 4) return value;
  const match = value.trim().match(/^var\((--[\w-]+)(?:,\s*(.+))?\)$/);
  if (!match) return value.trim();
  const token = TOKENS.get(match[1]);
  if (token) return resolveValue(token, depth + 1);
  return match[2] ? resolveValue(match[2], depth + 1) : value.trim();
}

function mix(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return fg.map((channel, index) => channel * alpha + bg[index] * (1 - alpha)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (value: number): number => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const BG_FROM = hexToRgb('#1b1420');
const BG_TO = hexToRgb('#241a2b');
const WHITE: Rgb = [255, 255, 255];
const GLOW = hexToRgb('#ffc46b');
const PANEL_FROM = mix(WHITE, 0.055, BG_FROM);
const PANEL_TO = mix(WHITE, 0.055, BG_TO);

/** 文字实际会落在的几种底上：渐变两端、玻璃面板、悬停暖色底（面板上再叠 12% 光晕色） */
const SURFACES: { name: string; rgb: Rgb }[] = [
  { name: '底色上端', rgb: BG_FROM },
  { name: '底色下端', rgb: BG_TO },
  { name: '玻璃面板（上端）', rgb: PANEL_FROM },
  { name: '玻璃面板（下端）', rgb: PANEL_TO },
  { name: '悬停暖色底（上端）', rgb: mix(GLOW, 0.12, PANEL_FROM) },
  { name: '悬停暖色底（下端）', rgb: mix(GLOW, 0.12, PANEL_TO) },
];

function textColors(): { where: string; raw: string; value: string; rgb: Rgb }[] {
  const out: { where: string; raw: string; value: string; rgb: Rgb }[] = [];
  for (const rule of ALL_RULES) {
    for (const match of rule.body.matchAll(/(?:^|[;{\s])color:\s*([^;]+);/g)) {
      const raw = match[1].trim();
      const value = resolveValue(raw);
      const parsed = parseColor(value);
      if (!parsed) continue;
      const rgb = parsed.alpha >= 1 ? parsed.rgb : mix(parsed.rgb, parsed.alpha, BG_TO);
      out.push({ where: `${rule.file} ${rule.selector}`, raw, value, rgb });
    }
  }
  return out;
}

describe('对比度（A23，计划要求 ≥ 4.5:1）', () => {
  it('每条文字颜色在六种底上都 ≥ 4.5:1', () => {
    const failures: string[] = [];
    for (const item of textColors()) {
      for (const surface of SURFACES) {
        const value = ratio(item.rgb, surface.rgb);
        if (value < 4.5) {
          failures.push(`${item.where} 的 ${item.value} 在${surface.name}上只有 ${value.toFixed(2)}:1`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('次要文字与主色小字用的是令牌，没有比 --text-dim 更淡的字面透明度', () => {
    const tooFaint = textColors()
      .map((item) => ({
        where: item.where,
        alpha: item.raw.match(/^rgba\(237, 230, 242, (0\.\d+)\)$/)?.[1],
      }))
      .filter((item): item is { where: string; alpha: string } => item.alpha !== undefined)
      .filter((item) => Number(item.alpha) < 0.7);
    expect(tooFaint).toEqual([]);
    expect(TOKENS.get('--text-dim')).toBe('rgba(237, 230, 242, 0.7)');
    expect(TOKENS.get('--accent-text')).toBe('#ff9a70');
  });

  it('tag 选中态的计数文字在六种 tag 色上都 ≥ 4.5:1', () => {
    const palette = ['#e95420', '#ffc46b', '#7dd3fc', '#86efac', '#f9a8d4', '#c4b5fd'];
    const text = hexToRgb('#ede6f2');
    for (const color of palette) {
      const tint = mix(hexToRgb(color), 0.22, PANEL_TO);
      expect(ratio(text, tint)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('焦点环（计划要求）', () => {
  it('base.css 里有全局 :focus-visible 焦点环', () => {
    const [rule] = rulesFor(':focus-visible');
    expect(rule?.file).toBe('base.css');
    expect(rule?.body).toMatch(/outline:\s*2px solid var\(--focus-ring\)/);
    expect(rule?.body).toMatch(/outline-offset:\s*2px/);
  });

  it('焦点环颜色在六种底上都 ≥ 3:1（非文字对比度）', () => {
    const ring = parseColor(resolveValue('var(--focus-ring)'));
    expect(ring).not.toBeNull();
    for (const surface of SURFACES) {
      expect(ratio(ring!.rgb, surface.rgb)).toBeGreaterThanOrEqual(3);
    }
  });

  it('只剩两处 outline: none，且各自有容器级或背景级指示', () => {
    const suppressed = ALL_RULES.filter((rule) => /outline:\s*none/.test(rule.body)).flatMap((rule) =>
      rule.selector.split(',').map((part) => `${rule.file} ${part.trim()}`),
    );
    expect(suppressed.sort()).toEqual([
      'capture.css .hit:focus-visible',
      'capture.css .hit:hover',
      'components.css .search-bar__input',
    ]);

    // 搜索框：外框在 focus-within 时换边框色并加光晕
    const [bar] = rulesFor('.search-bar:focus-within');
    expect(bar?.body).toMatch(/border-color:/);
    expect(bar?.body).toMatch(/box-shadow:/);

    // 取词命中层：聚焦时底色从 16% 提到 36%
    const [hit] = rulesFor('.hit:focus-visible');
    expect(hit?.body).toMatch(/background:\s*rgba\(255, 196, 107, 0\.36\)/);
  });
});

describe('列表悬停左缘亮线（A23）', () => {
  const lists = [
    'components.css .suggestion:hover',
    'components.css .word-row:hover',
    'origin.css .hit-row:hover',
    'packs.css .pack-card:hover',
    'packs.css .feedback-row:hover',
    'packs.css .diff-row:hover',
  ];

  it('六类列表悬停时左缘都有亮线', () => {
    for (const entry of lists) {
      const [file, selector] = entry.split(' ');
      const [rule] = rulesFor(selector).filter((item) => item.file === file);
      expect(rule, `${entry} 没有对应规则`).toBeDefined();
      const hasLeftLine =
        /border-left-color:\s*var\(--line-glow\)/.test(rule!.body) ||
        /box-shadow:[^;]*inset 2px 0 0 var\(--line-glow\)/.test(rule!.body);
      expect(hasLeftLine, `${entry} 没有左缘亮线`).toBe(true);
    }
  });
});
