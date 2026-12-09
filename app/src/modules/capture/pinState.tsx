import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useDictionarySource } from '../packs/SourceContext';
import { createTesseractEngine } from '../ocr/ocrClient';
import type { ImageCodec, OcrEngine } from '../ocr/types';
import { ocrLangPath, useOptionalSettings } from '../settings/store';
import { useCapture, type CaptureController } from './useCapture';

export interface PinEntry {
  /** 词库里的词条 id */
  id?: string;
  /** 未命中词走兜底查询时用词形 */
  term?: string;
}

export interface PinContextValue extends CaptureController {
  /** 图钉里打开的词条；null 表示没开 */
  entry: PinEntry | null;
  openEntry(id: string): void;
  openFallback(term: string): void;
  closeEntry(): void;
}

const PinContext = createContext<PinContextValue | null>(null);

export interface PinProviderProps {
  children: ReactNode;
  /** 测试注入假引擎；默认用本地 tesseract.js */
  engine?: OcrEngine;
  codec?: ImageCodec;
}

/** 图钉状态挂在路由之上，切换分区不丢（PRD A10） */
export function PinProvider({ children, engine, codec }: PinProviderProps) {
  const source = useDictionarySource();
  const { settings } = useOptionalSettings();
  // 切了 OCR 质量档就换一套模型目录，旧引擎随 effect 清理
  const fallbackEngine = useMemo(
    () => createTesseractEngine({ langPath: ocrLangPath(settings.ocr_quality) }),
    [settings.ocr_quality],
  );
  const capture = useCapture({ source, engine: engine ?? fallbackEngine, codec });
  const [entry, setEntry] = useState<PinEntry | null>(null);

  useEffect(
    () => () => {
      if (!engine) void fallbackEngine.dispose();
    },
    [engine, fallbackEngine],
  );

  const openEntry = useCallback((id: string) => setEntry({ id }), []);
  const openFallback = useCallback((term: string) => setEntry({ term }), []);
  const closeEntry = useCallback(() => setEntry(null), []);

  const value = useMemo<PinContextValue>(
    () => ({ ...capture, entry, openEntry, openFallback, closeEntry }),
    [capture, entry, openEntry, openFallback, closeEntry],
  );

  return <PinContext.Provider value={value}>{children}</PinContext.Provider>;
}

export function usePin(): PinContextValue {
  const value = useContext(PinContext);
  if (!value) throw new Error('usePin 必须在 <PinProvider> 内使用');
  return value;
}
