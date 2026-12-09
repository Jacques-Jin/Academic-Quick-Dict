import fs from 'node:fs';
import path from 'node:path';
import { pinyin } from 'pinyin-pro';
import type { Entry, PackManifest } from '../src/types';
import { makeAcronym, makeEntryId } from '../src/modules/search/normalize';
import { writePack } from '../server/lib/packIo';
import { APP_ROOT } from '../server/config';

const PACK_ID = 'synthetic-100k';
const COUNT = Number(process.env.SYNTHETIC_COUNT ?? 100000);
const OUT_DIR = path.join(APP_ROOT, 'tests', 'fixtures', PACK_ID);

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYLLABLES = [
  'ba', 'be', 'bi', 'bo', 'bu', 'ca', 'ce', 'ci', 'co', 'cu', 'da', 'de', 'di', 'do', 'du',
  'fa', 'fe', 'fi', 'fo', 'fu', 'ga', 'ge', 'gi', 'go', 'gu', 'ha', 'he', 'hi', 'ho', 'hu',
  'ja', 'je', 'ji', 'jo', 'ju', 'ka', 'ke', 'ki', 'ko', 'ku', 'la', 'le', 'li', 'lo', 'lu',
  'ma', 'me', 'mi', 'mo', 'mu', 'na', 'ne', 'ni', 'no', 'nu', 'pa', 'pe', 'pi', 'po', 'pu',
  'ra', 're', 'ri', 'ro', 'ru', 'sa', 'se', 'si', 'so', 'su', 'ta', 'te', 'ti', 'to', 'tu',
  'va', 've', 'vi', 'vo', 'vu', 'wa', 'we', 'wi', 'wo', 'wu', 'xa', 'xe', 'xi', 'xo', 'xu',
  'ya', 'ye', 'yi', 'yo', 'yu', 'za', 'ze', 'zi', 'zo', 'zu',
];

const HAN = '神信电生物神经工程接口系统模型算法信号控制网络学习深度特征训练数据频谱功率相位滤波电极阻抗采样噪声参考通道无线电池放大器';

const FIELDS = ['神经工程', '信号处理', '机器学习', '人机交互', '通用英语'];

function randomWord(rand: () => number, minLen: number, maxLen: number): string {
  const target = minLen + Math.floor(rand() * (maxLen - minLen + 1));
  let word = '';
  while (word.length < target) {
    word += SYLLABLES[Math.floor(rand() * SYLLABLES.length)];
  }
  return word.slice(0, target);
}

function randomHan(rand: () => number, min: number, max: number): string {
  const n = min + Math.floor(rand() * (max - min + 1));
  let out = '';
  for (let i = 0; i < n; i += 1) out += HAN[Math.floor(rand() * HAN.length)];
  return out;
}

function main() {
  const rand = mulberry32(20261207);
  const entries: Entry[] = [];
  const seen = new Set<string>();

  while (entries.length < COUNT) {
    const wordCount = rand() < 0.55 ? 1 : rand() < 0.7 ? 2 : 3;
    const words: string[] = [];
    for (let i = 0; i < wordCount; i += 1) words.push(randomWord(rand, 3, 9));
    const term = words.join(rand() < 0.2 ? '-' : ' ');
    const id = makeEntryId(PACK_ID, term);
    if (seen.has(id)) continue;
    seen.add(id);

    const termZh = randomHan(rand, 2, 6);
    const py = pinyin(termZh, { toneType: 'none', type: 'array' }).join(' ');
    const ini = pinyin(termZh, { pattern: 'first', toneType: 'none', type: 'array' }).join('');
    const useFr = rand() < 0.08;

    entries.push({
      id,
      term,
      term_zh: termZh,
      phonetic: `/${term.replace(/\s+/g, ' ')}/`,
      definitions: [`${termZh}的合成释义，用于性能测试`],
      examples: [],
      fields: [FIELDS[Math.floor(rand() * FIELDS.length)]],
      related: [],
      synonyms: [],
      aliases: {
        pinyin: py,
        initials: ini,
        acronym: makeAcronym(term),
        fr: useFr ? randomWord(rand, 3, 8) : '',
      },
      highlight: false,
      source: { packId: PACK_ID, packHash: '', updatedAt: '2026-12-07' },
      weight: 1 + Math.floor(rand() * 50000),
    });
  }

  const manifest: PackManifest = {
    id: PACK_ID,
    name: '合成性能测试词库',
    version: '1.0.0',
    schema_version: 1,
    entry_count: entries.length,
    sha256: '',
    note: '仅用于 A2 性能测试，不进入运行时索引',
    highlight_default: false,
    built_at: '2026-12-07',
  };

  const finalManifest = writePack(OUT_DIR, manifest, entries);
  console.log(`[synthetic] 写入 ${OUT_DIR}`);
  console.log(`[synthetic] 条数 ${finalManifest.entry_count}，sha256 ${finalManifest.sha256}`);
}

main();
