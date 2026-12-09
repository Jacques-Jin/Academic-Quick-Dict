import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { APP_ROOT } from '../server/config';
import { loadOcrFixtures } from '../scripts/lib/ocrRunner';
import { createTermMatcher } from '../src/modules/capture/termMatcher';
import type { DictionarySource } from '../src/modules/packs/source';
import { buildCandidates, matchTerms, tokenize, type MatchResult, type OcrToken } from '../src/modules/ocr/match';
import { createOcrWorker, extractWords } from '../src/modules/ocr/worker';
import { SearchIndex } from '../src/modules/search/engine';
import { normalizeKey } from '../src/modules/search/normalize';
import { createTestSource } from './helpers/dictionarySource';

const FIXTURE_DIR = path.join(APP_ROOT, 'tests', 'fixtures', 'ocr');
const LANG_PATH = path.join(APP_ROOT, 'public', 'ocr');

interface Sample {
  file: string;
  expected: string;
  /** 期望词被 OCR 词级识别出来 */
  recognized: boolean;
  /** 期望词所在的词被取词匹配命中 */
  hit: boolean;
  ms: number;
  result: MatchResult;
  tokens: OcrToken[];
}

let samples: Sample[] = [];
let index: SearchIndex;
let source: DictionarySource;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

beforeAll(async () => {
  source = createTestSource();
  const meta = await source.loadIndexMeta();
  index = new SearchIndex(
    meta.packs,
    meta.shards.map((shard) => shard.key),
  );

  const matcher = createTermMatcher(source);
  const worker = await createOcrWorker({
    langs: ['eng'],
    langPath: LANG_PATH,
    cachePath: path.join(APP_ROOT, '.cache', 'tess'),
  });

  try {
    for (const fixture of loadOcrFixtures(FIXTURE_DIR)) {
      const image = fs.readFileSync(path.join(FIXTURE_DIR, fixture.file));
      const startedAt = performance.now();
      const { data } = await worker.recognize(image, {}, { blocks: true });
      const tokens = tokenize(extractWords(data));
      await matcher.prepare(buildCandidates(tokens));
      const result = matchTerms(tokens, matcher.resolve);
      const ms = performance.now() - startedAt;

      const target = normalizeKey(fixture.expected);
      const at = tokens.findIndex((token) => normalizeKey(token.raw) === target);
      samples.push({
        file: fixture.file,
        expected: fixture.expected,
        recognized: at >= 0,
        // 命中词条本身与期望词一致才算命中；被更长的词组连带吃掉不算
        hit:
          at >= 0 &&
          result.matches.some((match) => match.tokens.includes(at) && normalizeKey(match.term) === target),
        ms,
        result,
        tokens,
      });
    }
  } finally {
    await worker.terminate();
  }
}, 180_000);

describe('A8：OCR 准确率（真实样本 + 取词流水线）', () => {
  it('20 个样本词级完全匹配 ≥ 17/20，中位耗时 ≤ 2 s', () => {
    expect(samples).toHaveLength(20);

    const recognized = samples.filter((sample) => sample.recognized).length;
    const medianMs = median(samples.map((sample) => sample.ms));
    const maxMs = Math.max(...samples.map((sample) => sample.ms));
    console.log(`[A8] 词级匹配 ${recognized}/${samples.length}，中位 ${medianMs.toFixed(0)} ms，最大 ${maxMs.toFixed(0)} ms`);
    for (const sample of samples.filter((s) => !s.recognized)) {
      console.log(`[A8] 未识别 ${sample.file}（${sample.expected}）→ ${sample.tokens.map((t) => t.raw).join(' ')}`);
    }

    expect(recognized).toBeGreaterThanOrEqual(17);
    expect(medianMs).toBeLessThanOrEqual(2000);
  });

  it('学术词库的期望词都被取词命中，兜底词库的期望词都不高亮', async () => {
    const rows: { sample: Sample; academic: boolean }[] = [];
    for (const sample of samples) {
      const shardKey = index.requiredShard(sample.expected);
      if (shardKey && index.hasShard(shardKey) && !index.isShardLoaded(shardKey)) {
        index.loadShard(await source.loadShard(shardKey));
      }
      const row = shardKey ? index.exact(sample.expected, 'all') : null;
      rows.push({ sample, academic: row ? index.isAcademicPack(row.p) : false });
    }

    const checked = rows.filter((row) => row.sample.recognized);
    for (const { sample, academic } of checked) {
      if (academic) {
        expect(sample.hit, `${sample.file} 的 ${sample.expected} 应命中高亮`).toBe(true);
      } else {
        expect(sample.hit, `${sample.file} 的 ${sample.expected} 不应高亮`).toBe(false);
      }
    }
    expect(checked.filter((row) => row.academic).length).toBeGreaterThan(0);
  });

  it('命中的词框覆盖识别出的词框，且统计口径自洽', () => {
    const withHits = samples.filter((sample) => sample.result.matches.length > 0);
    expect(withHits.length).toBeGreaterThan(0);

    for (const sample of withHits) {
      for (const match of sample.result.matches) {
        expect(match.bbox.width).toBeGreaterThan(0);
        expect(match.bbox.height).toBeGreaterThan(0);
        for (const at of match.tokens) {
          const token = sample.tokens[at];
          expect(match.bbox.x).toBeLessThanOrEqual(token.bbox.x + 1);
          expect(match.bbox.y).toBeLessThanOrEqual(token.bbox.y + 1);
          expect(match.bbox.x + match.bbox.width).toBeGreaterThanOrEqual(token.bbox.x + token.bbox.width - 1);
          expect(match.bbox.y + match.bbox.height).toBeGreaterThanOrEqual(token.bbox.y + token.bbox.height - 1);
        }
      }
      expect(sample.result.hits).toBe(sample.result.matches.length);
      expect(sample.result.recognized).toBe(sample.tokens.length);
      expect(sample.result.hits + sample.result.fallback.length).toBeLessThanOrEqual(sample.result.recognized);
    }
  });
});
