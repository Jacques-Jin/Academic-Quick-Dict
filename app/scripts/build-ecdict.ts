import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse';
import { pinyin } from 'pinyin-pro';
import type { Entry, PackManifest } from '../src/types';
import { makeAcronym, makeEntryId, normalizeTerm } from '../src/modules/search/normalize';
import { writePack } from '../server/lib/packIo';
import { APP_ROOT, PACKS_DIR } from '../server/config';

const PACK_ID = 'ecdict-50k';
const TARGET = 50000;
const POOL_MARGIN = 5000;
const CSV_URL = 'https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv';
const CACHE_DIR = path.join(APP_ROOT, '.cache');
const CSV_PATH = path.join(CACHE_DIR, 'ecdict.csv');

const TAG_LABELS: Record<string, string> = {
  zk: '中考',
  gk: '高考',
  cet4: '四级',
  cet6: '六级',
  ky: '考研',
  toefl: '托福',
  ielts: '雅思',
  gre: 'GRE',
};

interface RankRow {
  word: string;
  frq: number | null;
  bnc: number | null;
}

async function ensureCsv(): Promise<string> {
  if (fs.existsSync(CSV_PATH) && fs.statSync(CSV_PATH).size > 10_000_000) return CSV_PATH;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log(`[ecdict] 下载 ${CSV_URL}`);
  const res = await fetch(CSV_URL);
  if (!res.ok || !res.body) throw new Error(`下载失败：${res.status}`);
  const file = fs.createWriteStream(CSV_PATH);
  await new Promise<void>((resolve, reject) => {
    const reader = res.body!.getReader();
    const pump = async (): Promise<void> => {
      const { done, value } = await reader.read();
      if (done) {
        file.end(() => resolve());
        return;
      }
      if (!file.write(value)) {
        await new Promise<void>((r) => file.once('drain', () => r()));
      }
      await pump();
    };
    pump().catch(reject);
  });
  return CSV_PATH;
}

function toNumber(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function collectRanks(csvPath: string): Promise<RankRow[]> {
  const rows: RankRow[] = [];
  const parser = fs.createReadStream(csvPath).pipe(
    parse({ columns: true, skip_empty_lines: true, relax_column_count: true }),
  );
  for await (const record of parser as AsyncIterable<Record<string, string>>) {
    const word = (record.word ?? '').trim();
    if (!word) continue;
    rows.push({ word, frq: toNumber(record.frq), bnc: toNumber(record.bnc) });
  }
  return rows;
}

function pickWords(rows: RankRow[], target: number): Map<string, number> {
  const byFrq = rows.filter((r) => r.frq !== null).sort((a, b) => a.frq! - b.frq!);
  const picked = new Map<string, number>();
  for (const row of byFrq) {
    if (picked.size >= target) break;
    picked.set(row.word, row.frq!);
  }
  if (picked.size < target) {
    const byBnc = rows
      .filter((r) => r.frq === null && r.bnc !== null)
      .sort((a, b) => a.bnc! - b.bnc!);
    for (const row of byBnc) {
      if (picked.size >= target) break;
      picked.set(row.word, row.bnc!);
    }
  }
  return picked;
}

function extractChinese(text: string): string {
  const matches = text.match(/[\u4e00-\u9fff]+/g);
  if (!matches) return '';
  return matches.join('；').slice(0, 20);
}

function toEntry(record: Record<string, string>, weight: number, updatedAt: string): Entry | null {
  const word = (record.word ?? '').trim();
  const translation = (record.translation ?? '').trim();
  if (!word || !translation) return null;
  if (!/[\u4e00-\u9fff]/.test(translation)) return null;

  const definitions = translation
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const termZh = extractChinese(definitions[0] ?? '');
  const tags = (record.tag ?? '')
    .split(/\s+/)
    .map((t) => TAG_LABELS[t])
    .filter((t): t is string => Boolean(t));

  const zhForPinyin = termZh.replace(/[；]/g, ' ');
  const py = zhForPinyin ? pinyin(zhForPinyin, { toneType: 'none', type: 'array' }).join(' ') : '';
  const ini = zhForPinyin ? pinyin(zhForPinyin, { pattern: 'first', toneType: 'none', type: 'array' }).join('') : '';

  return {
    id: makeEntryId(PACK_ID, word),
    term: word,
    term_zh: termZh,
    phonetic: record.phonetic ? `/${record.phonetic.trim()}/` : '',
    definitions,
    examples: [],
    fields: ['通用英语', ...tags],
    related: [],
    synonyms: [],
    aliases: {
      pinyin: py,
      initials: ini,
      acronym: makeAcronym(word),
      fr: '',
    },
    highlight: false,
    source: { packId: PACK_ID, packHash: '', updatedAt },
    weight,
  };
}

async function main() {
  const csvPath = await ensureCsv();
  console.log('[ecdict] 第一遍：读取词频');
  const ranks = await collectRanks(csvPath);
  console.log(`[ecdict] 共 ${ranks.length} 行`);
  const picked = pickWords(ranks, TARGET + POOL_MARGIN);
  console.log(`[ecdict] 候选池 ${picked.size} 个词`);

  const updatedAt = new Date().toISOString().slice(0, 10);
  const entries: Entry[] = [];
  const seenIds = new Set<string>();

  console.log('[ecdict] 第二遍：生成词条');
  const parser = fs.createReadStream(csvPath).pipe(
    parse({ columns: true, skip_empty_lines: true, relax_column_count: true }),
  );
  for await (const record of parser as AsyncIterable<Record<string, string>>) {
    const word = (record.word ?? '').trim();
    const weight = picked.get(word);
    if (weight === undefined) continue;
    if (seenIds.has(`${PACK_ID}:${normalizeTerm(word)}`)) continue;
    const entry = toEntry(record, weight, updatedAt);
    if (!entry) continue;
    seenIds.add(entry.id);
    entries.push(entry);
  }

  // 候选池中有少量行没有中文释义会被丢弃，按词频升序截断回目标条数
  entries.sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0) || a.id.localeCompare(b.id));
  const finalEntries = entries.slice(0, TARGET);

  const manifest: PackManifest = {
    id: PACK_ID,
    name: 'ECDICT 精简词库',
    version: '1.0.0',
    schema_version: 1,
    entry_count: finalEntries.length,
    sha256: '',
    note: `从 ECDICT 按 frq 词频升序取前 ${TARGET} 条，不足部分用 bnc 补齐；仅作兜底，不参与取词高亮`,
    highlight_default: false,
    built_at: updatedAt,
  };

  const dir = path.join(PACKS_DIR, PACK_ID);
  const finalManifest = writePack(dir, manifest, finalEntries);
  console.log(`[ecdict] 写入 ${dir}`);
  console.log(`[ecdict] 条数 ${finalManifest.entry_count}，sha256 ${finalManifest.sha256}`);
  if (finalManifest.entry_count < TARGET) {
    console.error(`[ecdict] 实际条数 ${finalManifest.entry_count} 少于目标 ${TARGET}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
