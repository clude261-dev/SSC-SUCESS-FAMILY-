import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  fetchBuiltinFileBytes,
  getDownloadAttr,
  isBuiltinFileUrl,
  toDownloadUrl,
} from '../lib/storage';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasViewerProps {
  url: string;
  title?: string;
  fileName?: string;
  onTryFallbackViewer?: () => void;
}

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  baseWidth: number;
  zoom: number;
}

function PdfPageCanvas({ pdfDoc, pageNumber, baseWidth, zoom }: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [shouldRender, setShouldRender] = useState(pageNumber <= 2);
  const [rendered, setRendered] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number>(1.414); // A4 default
  const [pageError, setPageError] = useState(false);

  useEffect(() => {
    if (shouldRender) return;
    const node = wrapperRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setShouldRender(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldRender(true);
          observer.disconnect();
        }
      },
      { rootMargin: '500px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldRender]);

  useEffect(() => {
    if (!shouldRender) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    async function drawPage() {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const unscaledViewport = page.getViewport({ scale: 1 });
        if (unscaledViewport.width > 0) {
          setAspectRatio(unscaledViewport.height / unscaledViewport.width);
        }

        const safeWidth = Math.max(240, baseWidth);
        const cssScale = (safeWidth / unscaledViewport.width) * zoom;
        const viewport = page.getViewport({ scale: cssScale });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        renderTask = page.render({
          canvas,
          viewport,
          transform,
        });
        await renderTask.promise;
        if (!cancelled) {
          setRendered(true);
          setPageError(false);
        }
      } catch (err) {
        const isCancel =
          err instanceof Error &&
          (err.name === 'RenderingCancelledException' ||
            err.message.toLowerCase().includes('cancelled'));
        if (!cancelled && !isCancel) {
          setPageError(true);
        }
      }
    }

    void drawPage();
    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, baseWidth, zoom, shouldRender]);

  const placeholderHeight = Math.round(Math.max(240, baseWidth) * zoom * aspectRatio);

  return (
    <div
      ref={wrapperRef}
      className="relative mx-auto bg-white shadow-sm rounded-md overflow-hidden border border-slate-200 dark:border-slate-700"
      style={{
        width: `${Math.floor(Math.max(240, baseWidth) * zoom)}px`,
        minHeight: rendered ? undefined : `${placeholderHeight}px`,
      }}
    >
      <canvas ref={canvasRef} className="block max-w-none" />
      {!rendered && !pageError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-slate-50 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-[11px] font-medium">পৃষ্ঠা {pageNumber} লোড হচ্ছে...</span>
        </div>
      )}
      {pageError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-50 p-4 text-center text-xs text-slate-500">
          পৃষ্ঠা {pageNumber} দেখাতে সমস্যা হয়েছে।
        </div>
      )}
      <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-slate-900/65 px-1.5 py-0.5 text-[10px] font-mono text-white">
        {pageNumber}
      </span>
    </div>
  );
}

const INITIAL_MAX_PAGES = 20;

export function PdfCanvasViewer({
  url,
  title,
  fileName,
  onTryFallbackViewer,
}: PdfCanvasViewerProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [visiblePages, setVisiblePages] = useState(INITIAL_MAX_PAGES);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading');
  const [loadPct, setLoadPct] = useState<number>(0);
  const [errorDetail, setErrorDetail] = useState('');
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(600);

  const isLocalUpload = url.startsWith('/api/uploads/');

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(240, el.clientWidth - (window.innerWidth < 640 ? 16 : 24));
      setContainerWidth(next);
    };
    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }

    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [status]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    setStatus('loading');
    setLoadPct(0);
    setErrorDetail('');
    setPdfDoc(null);
    setNumPages(0);
    setVisiblePages(INITIAL_MAX_PAGES);
    setZoom(1);

    async function loadPdf() {
      try {
        let bytes: Uint8Array | null = null;
        if (isBuiltinFileUrl(url)) {
          bytes = await fetchBuiltinFileBytes(
            url,
            (pct) => {
              if (!cancelled) setLoadPct(pct);
            },
            controller.signal
          );
          if (cancelled) return;
          if (!bytes || bytes.length === 0) {
            setStatus('error');
            setErrorDetail('ফাইলটি সরাসরি লোড করা যায়নি। নিচের বাটন থেকে খুলে দেখো।');
            return;
          }
        } else {
          const res = await fetch(url, {
            signal: controller.signal,
            credentials: isLocalUpload ? 'same-origin' : 'omit',
          });

          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok || ct.includes('text/html')) {
            if (cancelled) return;
            if (isLocalUpload) {
              setStatus('unavailable');
            } else {
              setStatus('error');
              setErrorDetail('ফাইলটি সরাসরি লোড করা যায়নি। নিচের বাটন থেকে খুলে দেখো।');
            }
            return;
          }

          const buffer = await res.arrayBuffer();
          if (cancelled) return;
          bytes = new Uint8Array(buffer);
        }

        // Quick PDF signature check in first 1024 bytes (avoids crashing on SPA HTML/error bodies)
        const probeLen = Math.min(bytes.length, 1024);
        let headerText = '';
        for (let i = 0; i < probeLen; i++) {
          headerText += String.fromCharCode(bytes[i]);
        }
        if (!headerText.includes('%PDF')) {
          if (isLocalUpload) {
            setStatus('unavailable');
          } else {
            setStatus('error');
            setErrorDetail('এটি সঠিক PDF ফাইল হিসেবে পড়া যায়নি।');
          }
          return;
        }

        loadingTask = pdfjsLib.getDocument({
          data: bytes,
          stopAtErrors: false,
        });
        const loadedDoc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy().catch(() => {});
          return;
        }
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('abort')) return;
        if (isLocalUpload) {
          setStatus('unavailable');
        } else {
          setStatus('error');
          setErrorDetail('এই ব্রাউজার থেকে PDF সার্ভারটি সরাসরি পড়া যায়নি (CORS সীমাবদ্ধতা)। নিচের বিকল্প বাটনে ট্যাপ করো।');
        }
      }
    }

    void loadPdf();

    return () => {
      cancelled = true;
      controller.abort();
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [url, isLocalUpload]);

  if (status === 'unavailable') {
    return (
      <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs sm:text-sm text-amber-900 dark:text-amber-200 leading-relaxed space-y-1">
        <p className="font-bold">এই পুরোনো PDF ফাইলটি এই হোস্টিংয়ে পাওয়া যায়নি</p>
        <p>
          আগের ফাইলটি লোকাল সার্ভারে সেভ হয়েছিল। এখন সরাসরি ফোন থেকেই আবার আপলোড করে দাও — এরপর সবাই যেকোনো ব্রাউজারে পড়তে ও ডাউনলোড করতে পারবে।
        </p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
          <p className="leading-relaxed">{errorDetail}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onTryFallbackViewer && (
            <button
              type="button"
              onClick={onTryFallbackViewer}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              বিকল্প ভিউয়ারে দেখো
            </button>
          )}
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            পূর্ণ স্ক্রিনে পড়ো
          </a>
          <a
            href={toDownloadUrl(url)}
            target="_blank"
            rel="noreferrer"
            download={getDownloadAttr(url, fileName)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600"
          >
            <Download className="h-3.5 w-3.5" />
            ডাউনলোড করো
          </a>
        </div>
      </div>
    );
  }

  const pageNumbers = Array.from({ length: Math.min(numPages, visiblePages) }, (_, i) => i + 1);
  const remainingPages = Math.max(0, numPages - visiblePages);

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 px-2.5 sm:px-3 py-2 text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-200 min-w-0 flex-1 truncate">
          {status === 'loading'
            ? loadPct > 0
              ? `PDF লোড হচ্ছে... ${loadPct}%`
              : 'PDF লোড হচ্ছে...'
            : `মোট ${numPages} পৃষ্ঠা${title ? ` · ${title}` : ''}`}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
            disabled={status !== 'ready' || zoom <= 0.6}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            title="ছোট করো"
            aria-label="জুম আউট"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-11 text-center font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
            disabled={status !== 'ready' || zoom >= 2.2}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            title="বড় করো"
            aria-label="জুম ইন"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              title="রিসেট জুম"
              aria-label="রিসেট জুম"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Canvas Pages */}
      <div
        ref={scrollContainerRef}
        className="max-h-[65dvh] sm:max-h-[520px] overflow-auto scroll-touch p-2 sm:p-3 space-y-2.5 sm:space-y-3"
      >
        {status === 'loading' && (
          <div className="flex flex-col items-center justify-center py-16 gap-2 text-slate-500 dark:text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin text-teal-700 dark:text-teal-400" />
            <p className="text-xs font-medium">
              {loadPct > 0
                ? `বড় PDF অংশে অংশে লোড হচ্ছে... ${loadPct}%`
                : 'সব ব্রাউজারে পড়ার জন্য PDF প্রস্তুত হচ্ছে...'}
            </p>
          </div>
        )}

        {status === 'ready' &&
          pdfDoc &&
          pageNumbers.map((pageNum) => (
            <PdfPageCanvas
              key={pageNum}
              pdfDoc={pdfDoc}
              pageNumber={pageNum}
              baseWidth={containerWidth}
              zoom={zoom}
            />
          ))}

        {status === 'ready' && remainingPages > 0 && (
          <div className="flex justify-center pt-1 pb-2">
            <button
              type="button"
              onClick={() => setVisiblePages((prev) => prev + 20)}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              আরো পৃষ্ঠা দেখাও (বাকি {remainingPages} পৃষ্ঠা)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
