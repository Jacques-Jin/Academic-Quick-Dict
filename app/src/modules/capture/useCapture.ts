import { useCallback, useMemo, useRef, useState } from 'react';
import { toast } from '../../components/shell/Toast';
import { browserCodec } from '../ocr/preprocess';
import { buildCandidates, matchTerms, tokenize, type MatchResult } from '../ocr/match';
import type { CaptureImage, ImageCodec, OcrEngine, OcrWord } from '../ocr/types';
import type { DictionarySource } from '../packs/source';
import { clampRect, isUsableRect, rectsOverlap, type Rect } from './cropRect';
import { createTermMatcher } from './termMatcher';

export type CapturePhase = 'idle' | 'awaiting' | 'cropping' | 'recognizing' | 'ready' | 'error';

export interface CaptureState {
  phase: CapturePhase;
  /** 原图，裁剪态显示 */
  image: CaptureImage | null;
  /** 裁剪后的图，图钉显示与 OCR 用 */
  crop: CaptureImage | null;
  /** 最近一次框选（相对原图） */
  rect: Rect | null;
  words: OcrWord[];
  result: MatchResult | null;
  error: string | null;
  /** OCR 耗时 */
  elapsedMs: number | null;
  /** 图钉位置；null 表示用默认位置 */
  position: { x: number; y: number } | null;
}

export interface CaptureController extends CaptureState {
  /** 粘贴或选图后进入裁剪态 */
  start(blob: Blob): Promise<void>;
  /** 等用户按 Ctrl+V */
  awaitPaste(): void;
  /** 取消裁剪态 */
  cancel(): void;
  /** 确认框选：裁剪 → OCR → 匹配 */
  confirm(rect: Rect): Promise<void>;
  /** 重新框选：回到裁剪态，沿用原图 */
  reselect(): void;
  /** 小框重识别；返回是否新增命中 */
  reocr(rect: Rect): Promise<boolean>;
  retry(): Promise<void>;
  close(): void;
  move(x: number, y: number): void;
}

export interface UseCaptureOptions {
  source: DictionarySource;
  engine: OcrEngine;
  codec?: ImageCodec;
}

const IDLE: CaptureState = {
  phase: 'idle',
  image: null,
  crop: null,
  rect: null,
  words: [],
  result: null,
  error: null,
  elapsedMs: null,
  position: null,
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '识别失败';
}

/** 取词流程：图片 → 裁剪 → OCR → 词库匹配；小框重识别只跑小框 */
export function useCapture({ source, engine, codec = browserCodec }: UseCaptureOptions): CaptureController {
  const [state, setState] = useState<CaptureState>(IDLE);
  const matcher = useMemo(() => createTermMatcher(source), [source]);
  const token = useRef(0);
  const images = useRef<{ image: CaptureImage | null; crop: CaptureImage | null }>({
    image: null,
    crop: null,
  });

  const releaseAll = useCallback(() => {
    if (images.current.image) codec.release(images.current.image);
    if (images.current.crop) codec.release(images.current.crop);
    images.current = { image: null, crop: null };
  }, [codec]);

  const runMatch = useCallback(
    async (words: OcrWord[]) => {
      const tokens = tokenize(words);
      await matcher.prepare(buildCandidates(tokens));
      return matchTerms(tokens, matcher.resolve);
    },
    [matcher],
  );

  const start = useCallback(
    async (blob: Blob) => {
      const current = (token.current += 1);
      try {
        const image = await codec.decode(blob);
        if (current !== token.current) {
          codec.release(image);
          return;
        }
        releaseAll();
        images.current = { image, crop: null };
        setState((prev) => ({
          ...prev,
          phase: 'cropping',
          image,
          crop: null,
          rect: null,
          words: [],
          result: null,
          error: null,
          elapsedMs: null,
        }));
      } catch (err) {
        if (current !== token.current) return;
        setState((prev) => ({ ...prev, phase: 'error', error: messageOf(err) }));
        toast.show(`图片读取失败：${messageOf(err)}`, { tone: 'error' });
      }
    },
    [codec, releaseAll],
  );

  const awaitPaste = useCallback(() => {
    setState((prev) => ({ ...prev, phase: 'awaiting', error: null }));
  }, []);

  const cancel = useCallback(() => {
    token.current += 1;
    if (state.phase === 'cropping' || state.phase === 'awaiting') {
      if (images.current.image) codec.release(images.current.image);
      images.current = { image: null, crop: null };
      setState((prev) => ({ ...prev, phase: 'idle', image: null, rect: null }));
      return;
    }
    setState((prev) => ({ ...prev, phase: prev.crop ? 'ready' : 'idle' }));
  }, [codec, state.phase]);

  const recognizeCrop = useCallback(
    async (crop: CaptureImage, rect: Rect) => {
      const current = (token.current += 1);
      setState((prev) => ({ ...prev, phase: 'recognizing', crop, rect, words: [], result: null, error: null }));
      const startedAt = performance.now();
      try {
        const words = await engine.recognize(crop);
        const result = await runMatch(words);
        if (current !== token.current) return;
        setState((prev) => ({
          ...prev,
          phase: 'ready',
          words,
          result,
          error: null,
          elapsedMs: performance.now() - startedAt,
        }));
      } catch (err) {
        if (current !== token.current) return;
        setState((prev) => ({ ...prev, phase: 'error', error: messageOf(err) }));
        toast.show(`识别失败：${messageOf(err)}`, { tone: 'error' });
      }
    },
    [engine, runMatch],
  );

  const confirm = useCallback(
    async (rect: Rect) => {
      const image = images.current.image;
      if (!image) return;
      const clamped = clampRect(rect, image);
      if (!isUsableRect(clamped)) {
        toast.show('选区太小，请重新框选');
        return;
      }
      try {
        const crop = await codec.crop(image, clamped);
        if (images.current.crop) codec.release(images.current.crop);
        images.current.crop = crop;
        await recognizeCrop(crop, clamped);
      } catch (err) {
        setState((prev) => ({ ...prev, phase: 'error', error: messageOf(err) }));
        toast.show(`裁剪失败：${messageOf(err)}`, { tone: 'error' });
      }
    },
    [codec, recognizeCrop],
  );

  const reselect = useCallback(() => {
    if (!images.current.image) return;
    token.current += 1;
    setState((prev) => ({ ...prev, phase: 'cropping', error: null }));
  }, []);

  const retry = useCallback(async () => {
    const crop = images.current.crop;
    const rect = state.rect;
    if (!crop || !rect) return;
    await recognizeCrop(crop, rect);
  }, [recognizeCrop, state.rect]);

  const reocr = useCallback(
    async (rect: Rect): Promise<boolean> => {
      const crop = images.current.crop;
      if (!crop) return false;
      const clamped = clampRect(rect, crop);
      if (!isUsableRect(clamped)) {
        toast.show('选区太小，请重新框选');
        return false;
      }
      try {
        const sub = await codec.crop(crop, clamped);
        const fresh = await engine.recognize(sub);
        codec.release(sub);
        const shifted: OcrWord[] = fresh.map((word) => ({
          ...word,
          bbox: {
            x: word.bbox.x + clamped.x,
            y: word.bbox.y + clamped.y,
            width: word.bbox.width,
            height: word.bbox.height,
          },
        }));
        const merged = [
          ...state.words.filter(
            (word) => !shifted.some((candidate) => candidate.text === word.text && rectsOverlap(candidate.bbox, word.bbox, 2)),
          ),
          ...shifted,
        ];
        const result = await runMatch(merged);
        setState((prev) => ({ ...prev, words: merged, result }));
        const gained = result.hits > (state.result?.hits ?? 0);
        if (!gained) toast.show('仍未识别，可放大后重试');
        return gained;
      } catch (err) {
        toast.show(`重识别失败：${messageOf(err)}`, { tone: 'error' });
        return false;
      }
    },
    [codec, engine, runMatch, state.words, state.result],
  );

  const close = useCallback(() => {
    token.current += 1;
    releaseAll();
    setState(IDLE);
  }, [releaseAll]);

  const move = useCallback((x: number, y: number) => {
    setState((prev) => ({ ...prev, position: { x, y } }));
  }, []);

  return { ...state, start, awaitPaste, cancel, confirm, reselect, reocr, retry, close, move };
}
