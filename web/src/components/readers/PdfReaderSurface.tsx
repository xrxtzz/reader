import { useEffect, useRef, useState } from 'react';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';

function clampPage(page: number, pageCount?: number) {
  const safePage = Number.isFinite(page) ? Math.floor(page) : 1;
  const maxPage = pageCount && pageCount > 0 ? pageCount : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(safePage, 1), maxPage);
}

export function PdfReaderSurface({
  title,
  src,
  page,
  zoom,
  pageCountHint,
  onPageCountChange,
}: {
  title: string;
  src: string;
  page: number;
  zoom: number;
  pageCountHint?: number;
  onPageCountChange?: (pageCount: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);

  const [documentProxy, setDocumentProxy] = useState<PDFDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(pageCountHint ?? 0);
  const [renderWidth, setRenderWidth] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const currentContainer = container;

    function updateWidth() {
      setRenderWidth(currentContainer.clientWidth || 960);
    }

    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(() => updateWidth());
    observer.observe(currentContainer);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let task: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
    let nextDocument: PDFDocumentProxy | null = null;

    setLoading(true);
    setError('');

    void import('pdfjs-dist').then((pdfjs) => {
      if (!active) {
        return;
      }

      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      task = pdfjs.getDocument(src);

      return task.promise.then((loadedDocument) => {
        nextDocument = loadedDocument;
        if (!active) {
          void loadedDocument.destroy();
          return;
        }

        setDocumentProxy(loadedDocument);
        setPageCount(loadedDocument.numPages);
        onPageCountChange?.(loadedDocument.numPages);
        setLoading(false);
      });
    }).catch((err: unknown) => {
      if (!active) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to open PDF');
      setLoading(false);
    });

    return () => {
      active = false;
      renderTaskRef.current?.cancel();
      void task?.destroy();
      void nextDocument?.destroy();
    };
  }, [onPageCountChange, src]);

  useEffect(() => {
    let active = true;

    async function renderPage() {
      if (!documentProxy || !canvasRef.current || !renderWidth) {
        return;
      }

      setRendering(true);
      renderTaskRef.current?.cancel();

      try {
        const targetPage = clampPage(page, pageCount || documentProxy.numPages);
        const pdfPage = await documentProxy.getPage(targetPage);
        if (!active || !canvasRef.current) {
          return;
        }

        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const availableWidth = Math.max(renderWidth - 96, 320);
        const viewport = pdfPage.getViewport({
          scale: Math.max((availableWidth / baseViewport.width) * zoom, 0.2),
        });
        const outputScale = window.devicePixelRatio || 1;
        const canvas = canvasRef.current;
        const context = canvas.getContext('2d');
        if (!context) {
          throw new Error('Canvas context is not available');
        }

        canvas.width = Math.ceil(viewport.width * outputScale);
        canvas.height = Math.ceil(viewport.height * outputScale);
        canvas.style.width = `${Math.ceil(viewport.width)}px`;
        canvas.style.height = `${Math.ceil(viewport.height)}px`;

        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);

        const renderTask = pdfPage.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
        });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to render PDF page';
        if (active && !message.toLowerCase().includes('cancel')) {
          setError(message);
        }
      } finally {
        if (active) {
          setRendering(false);
        }
      }
    }

    void renderPage();
    return () => {
      active = false;
      renderTaskRef.current?.cancel();
    };
  }, [documentProxy, page, pageCount, renderWidth, zoom]);

  const effectivePageCount = pageCount || pageCountHint || 0;
  const effectivePage = clampPage(page, effectivePageCount);

  return (
    <div className="pdf-reader">
      {error ? <p className="form-error">{error}</p> : null}
      {loading ? <p className="muted-copy">Opening PDF…</p> : null}
      {rendering && !loading ? <p className="muted-copy">Rendering page…</p> : null}

      <div ref={containerRef} className="pdf-canvas-shell">
        <canvas
          ref={canvasRef}
          className="pdf-canvas"
          aria-label={`${title} PDF page ${effectivePage}${effectivePageCount ? ` of ${effectivePageCount}` : ''}`}
        />
      </div>
    </div>
  );
}
