import { useEffect, useRef, useState } from 'react';
import type Tesseract from 'tesseract.js';
import { createOcrWorker, extractWords, type OcrWord } from '../modules/ocr/worker';

interface Report {
  words: OcrWord[];
  ms: number;
  text: string;
}

export function OcrSpike() {
  const [status, setStatus] = useState('模型加载中…');
  const [report, setReport] = useState<Report | null>(null);
  const [imageUrl, setImageUrl] = useState<string>('');
  const workerRef = useRef<Tesseract.Worker | null>(null);

  useEffect(() => {
    let cancelled = false;
    createOcrWorker({
      langs: ['eng', 'chi_sim'],
      langPath: '/ocr',
      corePath: '/ocr/core',
      workerPath: '/ocr/worker.min.js',
    })
      .then((worker) => {
        if (cancelled) {
          void worker.terminate();
          return;
        }
        workerRef.current = worker;
        setStatus('模型已加载，可粘贴或选择图片');
      })
      .catch((err: unknown) => setStatus(`模型加载失败：${String(err)}`));

    return () => {
      cancelled = true;
      void workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items ?? [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) void run(file);
          return;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  async function run(file: File) {
    const worker = workerRef.current;
    if (!worker) {
      setStatus('模型尚未就绪');
      return;
    }
    setImageUrl(URL.createObjectURL(file));
    const start = performance.now();
    const { data } = await worker.recognize(file, {}, { blocks: true });
    const ms = performance.now() - start;
    const words = extractWords(data);
    setReport({ words, ms, text: data.text });
    setStatus(`识别完成：${words.length} 个词，${ms.toFixed(0)} ms`);
  }

  function exportReport() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ocr-spike-report.json';
    a.click();
  }

  return (
    <div style={{ padding: 24, maxWidth: 960, margin: '0 auto' }}>
      <h1 style={{ fontSize: 18 }}>OCR 探针（开发环境）</h1>
      <p style={{ color: 'var(--text-dim)' }}>{status}</p>
      <input
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void run(file);
        }}
      />
      <button type="button" onClick={exportReport} disabled={!report} style={{ marginLeft: 12 }}>
        导出报告
      </button>

      {imageUrl ? (
        <div style={{ position: 'relative', marginTop: 16, display: 'inline-block' }}>
          <img src={imageUrl} alt="待识别图片" style={{ maxWidth: '100%' }} />
          {report?.words.map((word, index) => (
            <div
              key={`${word.text}-${index}`}
              style={{
                position: 'absolute',
                left: word.bbox.x,
                top: word.bbox.y,
                width: word.bbox.width,
                height: word.bbox.height,
                border: '1px solid var(--line-glow)',
                background: 'rgba(255, 196, 107, 0.12)',
                pointerEvents: 'none',
              }}
            />
          ))}
        </div>
      ) : null}

      {report ? (
        <pre style={{ marginTop: 16, whiteSpace: 'pre-wrap', color: 'var(--text-dim)' }}>
          {report.text}
        </pre>
      ) : null}
    </div>
  );
}
