import { useEffect, useRef, useState } from 'react';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, RefProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import type { TextLayer } from 'pdfjs-dist';

export interface PdfOutlineItem {
  id: string;
  title: string;
  page: number;
  depth: number;
}

interface PdfOutlineNode {
  title: string;
  dest: string | unknown[] | null;
  items?: PdfOutlineNode[];
}

function clampPage(page: number, pageCount?: number) {
  const safePage = Number.isFinite(page) ? Math.floor(page) : 1;
  const maxPage = pageCount && pageCount > 0 ? pageCount : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(safePage, 1), maxPage);
}

function isPdfRef(value: unknown): value is RefProxy {
  return (
    typeof value === 'object'
    && value !== null
    && typeof (value as { num?: unknown }).num === 'number'
    && typeof (value as { gen?: unknown }).gen === 'number'
  );
}

async function resolveOutlinePage(documentProxy: PDFDocumentProxy, dest: PdfOutlineNode['dest']) {
  const resolvedDest = typeof dest === 'string' ? await documentProxy.getDestination(dest) : dest;
  if (!Array.isArray(resolvedDest) || resolvedDest.length === 0) {
    return null;
  }

  const pageRef = resolvedDest[0];
  if (typeof pageRef === 'number') {
    return Math.max(1, Math.floor(pageRef) + 1);
  }
  if (!isPdfRef(pageRef)) {
    return null;
  }

  const pageIndex = await documentProxy.getPageIndex(pageRef);
  return pageIndex + 1;
}

async function flattenOutline(
  documentProxy: PDFDocumentProxy,
  nodes: PdfOutlineNode[],
  depth = 0,
  parentId = 'outline',
): Promise<PdfOutlineItem[]> {
  const items: PdfOutlineItem[] = [];

  for (const [index, node] of nodes.entries()) {
    const id = `${parentId}-${index}`;
    const page = await resolveOutlinePage(documentProxy, node.dest).catch(() => null);
    const title = node.title.trim();

    if (title && page) {
      items.push({
        id,
        title,
        page,
        depth: Math.min(depth, 3),
      });
    }

    if (node.items?.length) {
      items.push(...await flattenOutline(documentProxy, node.items, depth + 1, id));
    }
  }

  return items;
}

export function PdfReaderSurface({
  title,
  src,
  page,
  zoom,
  pageCountHint,
  onPageCountChange,
  onOutlineChange,
}: {
  title: string;
  src: string;
  page: number;
  zoom: number;
  pageCountHint?: number;
  onPageCountChange?: (pageCount: number) => void;
  onOutlineChange?: (outline: PdfOutlineItem[]) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const textLayerTaskRef = useRef<TextLayer | null>(null);

  const [documentProxy, setDocumentProxy] = useState<PDFDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(pageCountHint ?? 0);
  const [renderWidth, setRenderWidth] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState('');
  const [textLayerAvailable, setTextLayerAvailable] = useState(true);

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
    onOutlineChange?.([]);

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

        void loadedDocument.getOutline().then(async (outline) => {
          if (!active) {
            return;
          }

          const outlineItems = outline?.length
            ? await flattenOutline(loadedDocument, outline as PdfOutlineNode[])
            : [];
          if (active) {
            onOutlineChange?.(outlineItems);
          }
        }).catch(() => {
          if (active) {
            onOutlineChange?.([]);
          }
        });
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
  }, [onOutlineChange, onPageCountChange, src]);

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

        const textContainer = textLayerRef.current;
        if (textContainer) {
          textLayerTaskRef.current?.cancel();
          textContainer.replaceChildren();
          textContainer.style.width = `${Math.ceil(viewport.width)}px`;
          textContainer.style.height = `${Math.ceil(viewport.height)}px`;
          textContainer.style.setProperty('--total-scale-factor', String(viewport.scale));
          try {
            const pdfjs = await import('pdfjs-dist');
            const textContent = await pdfPage.getTextContent();
            const hasText = textContent.items.some((item) => 'str' in item && String(item.str || '').trim());
            if (!hasText) {
              setTextLayerAvailable(false);
            } else {
              const textLayer = new pdfjs.TextLayer({
                textContentSource: textContent,
                container: textContainer,
                viewport,
              });
              textLayerTaskRef.current = textLayer;
              await textLayer.render();
              if (active) {
                setTextLayerAvailable(true);
              }
            }
          } catch {
            if (active) {
              setTextLayerAvailable(false);
            }
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '页面渲染失败';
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
      {loading ? <p className="muted-copy">正在打开 PDF…</p> : null}
      {rendering && !loading ? <p className="muted-copy">正在渲染页面…</p> : null}
      {!loading && !textLayerAvailable ? (
        <p className="muted-copy">当前页面没有可选文字。扫描件无法选中、复制或作为标注目标；当前也不能高亮或标注。</p>
      ) : (
        <p className="muted-copy">当前可以选中和复制文字，还不能高亮或标注。</p>
      )}

      <div ref={containerRef} className="pdf-canvas-shell">
        <div className="pdf-page-layers">
          <canvas
            ref={canvasRef}
            className="pdf-canvas"
            aria-label={`${title} PDF page ${effectivePage}${effectivePageCount ? ` of ${effectivePageCount}` : ''}`}
          />
          <div ref={textLayerRef} className="textLayer pdf-text-layer" />
        </div>
      </div>
    </div>
  );
}
