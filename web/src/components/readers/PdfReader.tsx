import { useState, useCallback, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import { api } from '../../api/client';

pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface Props {
  contentType: 'book' | 'paper';
  contentId: string;
  streamUrl: string;
  title: string;
  extraToolbar?: React.ReactNode;
}

export default function PdfReader({ contentType, contentId, streamUrl, title, extraToolbar }: Props) {
  const navigate = useNavigate();
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.2);
  const containerRef = useRef<HTMLDivElement>(null);
  const progressTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
    // Restore saved position
    api.getProgress(contentType, contentId).then((p) => {
      if (p.position) {
        try {
          const pos = JSON.parse(p.position);
          if (pos.page) setCurrentPage(pos.page);
        } catch {}
      }
    }).catch(() => {});
  };

  const syncProgress = useCallback(
    (page: number) => {
      if (progressTimer.current) clearTimeout(progressTimer.current);
      progressTimer.current = setTimeout(() => {
        const progress = numPages > 0 ? page / numPages : 0;
        api.updateProgress(contentType, contentId, {
          progress,
          position: JSON.stringify({ page }),
          is_finished: page >= numPages,
        }).catch(() => {});
      }, 1500);
    },
    [contentType, contentId, numPages],
  );

  const goToPage = (page: number) => {
    const p = Math.max(1, Math.min(numPages, page));
    setCurrentPage(p);
    syncProgress(p);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        goToPage(currentPage - 1);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') {
        goToPage(currentPage + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  return (
    <div className="flex flex-col h-screen bg-gray-900">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700">
        <button onClick={() => navigate(-1)} className="text-gray-400 hover:text-white text-sm">
          ← 返回
        </button>
        <span className="text-white text-sm truncate max-w-md">{title}</span>
        <div className="flex items-center gap-3">
          <button onClick={() => goToPage(currentPage - 1)} className="text-gray-400 hover:text-white px-2">←</button>
          <input
            type="number"
            value={currentPage}
            onChange={(e) => goToPage(Number(e.target.value))}
            className="w-14 text-center bg-gray-700 text-white rounded px-1 py-0.5 text-sm"
            min={1}
            max={numPages}
          />
          <span className="text-gray-500 text-sm">/ {numPages}</span>
          <button onClick={() => goToPage(currentPage + 1)} className="text-gray-400 hover:text-white px-2">→</button>
          <span className="text-gray-600 mx-2">|</span>
          <button onClick={() => setScale((s) => Math.max(0.5, s - 0.2))} className="text-gray-400 hover:text-white text-sm px-1">-</button>
          <span className="text-gray-500 text-xs">{Math.round(scale * 100)}%</span>
          <button onClick={() => setScale((s) => Math.min(3, s + 0.2))} className="text-gray-400 hover:text-white text-sm px-1">+</button>
          {extraToolbar}
        </div>
      </div>

      {/* PDF Content */}
      <div ref={containerRef} className="flex-1 overflow-auto flex justify-center py-4 bg-gray-950">
        <Document file={streamUrl} onLoadSuccess={onDocumentLoadSuccess} loading={<div className="text-gray-400 p-8">加载中...</div>}>
          <Page pageNumber={currentPage} scale={scale} />
        </Document>
      </div>
    </div>
  );
}
