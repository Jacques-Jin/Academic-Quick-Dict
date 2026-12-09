import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { EntryActions } from '../components/entry/EntryActions';
import { EntryDrawer } from '../components/entry/EntryDrawer';
import { PageNav } from '../components/reader/PageNav';
import { PdfCanvas } from '../components/reader/PdfCanvas';
import { GlowLine } from '../components/shell/GlowLine';
import { toast } from '../components/shell/Toast';
import { useEscapeChain } from '../hooks/useGlobalShortcuts';
import { useGlowFlag } from '../hooks/useGlowFlag';
import { api } from '../lib/api';
import { findTermMatches } from '../lib/termFind';
import { useDictionarySource } from '../modules/packs/SourceContext';
import { loadPdfDocument, type PdfDocLike, type PdfLoader, type PdfPageLike, type PdfTextItemLike, type PdfTextStyleLike, type PdfViewportLike } from '../modules/reader/pdfDoc';
import { useSearch } from '../modules/search/useSearch';
import type { Entry } from '../types';

const DEFAULT_SCALE = 1.2;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '文献打开失败';
}

export interface ReaderPageProps {
  /** 注入 PDF 加载器；默认用 pdf.js */
  loader?: PdfLoader;
}

/** `/reader?doc=&page=&term=`：打开文献并定位到命中页（PRD F6） */
export function ReaderPage({ loader = loadPdfDocument }: ReaderPageProps) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const source = useDictionarySource();
  const { packs, resolveExact } = useSearch(source, { query: '', mode: 'auto', scope: 'all' });

  const docPath = params.get('doc') ?? '';
  const term = params.get('term') ?? '';

  const [doc, setDoc] = useState<PdfDocLike | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNo, setPageNo] = useState(() => Math.max(1, Number(params.get('page') ?? '1') || 1));
  const [scale, setScale] = useState(DEFAULT_SCALE);
  const [page, setPage] = useState<PdfPageLike | null>(null);
  const [viewport, setViewport] = useState<PdfViewportLike | null>(null);
  const [items, setItems] = useState<PdfTextItemLike[]>([]);
  const [textStyles, setTextStyles] = useState<Record<string, PdfTextStyleLike>>({});
  const [pageLoading, setPageLoading] = useState(false);
  const [docLoading, setDocLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ text: string } | null>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [entryLoading, setEntryLoading] = useState(false);

  const pageToken = useRef(0);
  const slow = useGlowFlag(docLoading || pageLoading || entryLoading);

  useEffect(() => {
    if (!docPath) {
      setError('缺少文献路径');
      return;
    }
    let cancelled = false;
    setError(null);
    setDocLoading(true);
    void loader(api.fileUrl(docPath))
      .then((opened) => {
        if (cancelled) {
          void opened.destroy();
          return;
        }
        setDoc(opened);
        setNumPages(opened.numPages);
        setPageNo((current) => Math.min(Math.max(1, current), opened.numPages));
        setDocLoading(false);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(messageOf(err));
        setDocLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [docPath, loader]);

  // 换文献或离开页面时释放 pdf.js 文档
  useEffect(() => {
    if (!doc) return;
    return () => {
      void doc.destroy();
    };
  }, [doc]);

  useEffect(() => {
    if (!doc) return;
    const token = (pageToken.current += 1);
    setPageLoading(true);
    void (async () => {
      const nextPage = await doc.getPage(pageNo);
      const nextViewport = nextPage.getViewport({ scale });
      const content = await nextPage.getTextContent();
      if (token !== pageToken.current) return;
      setPage(nextPage);
      setViewport(nextViewport);
      setItems(content.items as PdfTextItemLike[]);
      setTextStyles(content.styles ?? {});
      setPageLoading(false);
    })().catch((err: unknown) => {
      if (token !== pageToken.current) return;
      setError(messageOf(err));
      setPageLoading(false);
    });
  }, [doc, pageNo, scale]);

  const goTo = useCallback(
    (next: number) => {
      const clamped = Math.min(Math.max(1, next), numPages || 1);
      setPageNo(clamped);
      const nextParams: Record<string, string> = { doc: docPath, page: String(clamped) };
      if (term) nextParams.term = term;
      setParams(nextParams, { replace: true });
    },
    [docPath, numPages, setParams, term],
  );

  const hitCount = useMemo(
    () => items.reduce((sum, item) => sum + findTermMatches(term, item.str ?? '').length, 0),
    [items, term],
  );

  const lookup = useCallback(
    async (text: string) => {
      setEntryLoading(true);
      try {
        const row = await resolveExact(text, 'all');
        if (!row) {
          toast.show(`本地词库未收录「${text}」`);
          return;
        }
        const found = await source.getEntry(row.i);
        if (!found) {
          toast.show('词条不存在或词库已变更', { tone: 'error' });
          return;
        }
        setEntry(found);
        setSelection(null);
      } catch {
        toast.show('词条读取失败', { tone: 'error', retry: () => void lookup(text) });
      } finally {
        setEntryLoading(false);
      }
    },
    [resolveExact, source],
  );

  const closeDrawer = useCallback(() => {
    setEntry(null);
    setEntryLoading(false);
  }, []);

  useEscapeChain(
    useCallback(() => {
      if (entry || entryLoading) {
        closeDrawer();
        return true;
      }
      navigate(-1);
      return true;
    }, [entry, entryLoading, closeDrawer, navigate]),
  );

  if (!docPath) {
    return (
      <div className="app-main__column reader-page">
        <div className="no-result">
          <div className="no-result__title">缺少文献路径</div>
          <div className="no-result__actions">
            <button type="button" className="ghost-button" onClick={() => navigate(-1)}>
              返回
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {slow ? (
        <div className="topline">
          <GlowLine variant="sweep" />
        </div>
      ) : null}

      <div className="app-main__column reader-page">
        <header className="reader-head">
          <button type="button" className="ghost-button" onClick={() => navigate(-1)}>
            返回
          </button>
          <span className="reader-head__doc" title={docPath}>
            {docPath.split('/').pop()}
          </span>
          {term ? (
            <span className="reader-head__term">
              命中词「{term}」本页 {hitCount} 处
            </span>
          ) : null}
        </header>

        <PageNav page={pageNo} numPages={numPages} scale={scale} onPage={goTo} onScale={setScale} />

        {error ? (
          <div className="no-result">
            <div className="no-result__title">{error}</div>
          </div>
        ) : null}

        {selection ? (
          <div className="reader-capsule">
            <button type="button" className="ghost-button" onClick={() => void lookup(selection.text)}>
              查词「{selection.text}」
            </button>
            <button type="button" className="ghost-button" onClick={() => setSelection(null)}>
              关闭
            </button>
          </div>
        ) : null}

        <div className="reader-stage">
          {page && viewport && !pageLoading ? (
            <PdfCanvas
              page={page}
              viewport={viewport}
              items={items}
              styles={textStyles}
              term={term}
              onSelect={(text) => setSelection({ text })}
            />
          ) : null}
        </div>
      </div>

      <EntryDrawer
        entry={entry}
        loading={entryLoading}
        packs={packs}
        onClose={closeDrawer}
        onRelated={(next) => void lookup(next)}
        actions={entry ? <EntryActions entry={entry} /> : null}
      />
    </>
  );
}
