import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, authUrl } from '../../api/client';

type ReadMode = 'single' | 'double' | 'webtoon';

interface Props {
  seriesId: string;
  chapterId: string;
  title: string;
  chapters?: { id: string; title?: string; chapter_number: number }[];
}

export default function MangaReader({ seriesId, chapterId, title, chapters }: Props) {
  const [pages, setPages] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [mode, setMode] = useState<ReadMode>('single');
  const [loading, setLoading] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const progressTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const navigate = useNavigate();

  useEffect(() => {
    setLoading(true);
    api.getMangaPages(seriesId, chapterId).then((data) => {
      setPages(data.pages.map((p: string) => authUrl(p)));
      setCurrentPage(0);
      setLoading(false);

      // Restore position
      api.getProgress('manga_chapter', chapterId).then((p) => {
        if (p.position) {
          try {
            const pos = JSON.parse(p.position);
            if (typeof pos.page_index === 'number') setCurrentPage(pos.page_index);
          } catch {}
        }
      }).catch(() => {});
    });
  }, [seriesId, chapterId]);

  const syncProgress = useCallback(
    (pageIdx: number) => {
      if (progressTimer.current) clearTimeout(progressTimer.current);
      progressTimer.current = setTimeout(() => {
        const progress = pages.length > 0 ? (pageIdx + 1) / pages.length : 0;
        api.updateProgress('manga_chapter', chapterId, {
          progress,
          position: JSON.stringify({ page_index: pageIdx }),
          is_finished: pageIdx >= pages.length - 1,
        }).catch(() => {});
      }, 1000);
    },
    [chapterId, pages.length],
  );

  const goToPage = useCallback(
    (idx: number) => {
      const p = Math.max(0, Math.min(pages.length - 1, idx));
      setCurrentPage(p);
      syncProgress(p);
    },
    [pages.length, syncProgress],
  );

  const goNextChapter = () => {
    if (!chapters) return;
    const idx = chapters.findIndex((c) => c.id === chapterId);
    if (idx >= 0 && idx < chapters.length - 1) {
      navigate(`/manga/${seriesId}/read/${chapters[idx + 1].id}`);
    }
  };

  const goPrevChapter = () => {
    if (!chapters) return;
    const idx = chapters.findIndex((c) => c.id === chapterId);
    if (idx > 0) {
      navigate(`/manga/${seriesId}/read/${chapters[idx - 1].id}`);
    }
  };

  useEffect(() => {
    if (mode !== 'single' && mode !== 'double') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        if (currentPage === 0) goPrevChapter();
        else goToPage(currentPage - (mode === 'double' ? 2 : 1));
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') {
        if (currentPage >= pages.length - 1) goNextChapter();
        else goToPage(currentPage + (mode === 'double' ? 2 : 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (loading) {
    return <div className="flex items-center justify-center h-screen bg-black text-gray-400">加载中...</div>;
  }

  return (
    <div className="flex flex-col h-screen bg-black">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800/90 border-b border-gray-700 z-10">
        <button onClick={() => navigate(-1)} className="text-gray-400 hover:text-white text-sm">
          ← 返回
        </button>
        <span className="text-white text-sm truncate max-w-md">{title}</span>
        <div className="flex items-center gap-3">
          <span className="text-gray-400 text-sm">
            {currentPage + 1} / {pages.length}
          </span>
          <div className="flex gap-1 ml-2">
            {(['single', 'double', 'webtoon'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`px-2 py-0.5 text-xs rounded ${
                  mode === m ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-400'
                }`}
              >
                {m === 'single' ? '单页' : m === 'double' ? '双页' : '条漫'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Content */}
      {mode === 'webtoon' ? (
        <div
          ref={containerRef}
          className="flex-1 overflow-y-auto flex flex-col items-center"
          onScroll={() => {
            if (!containerRef.current) return;
            const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
            const ratio = scrollTop / (scrollHeight - clientHeight);
            const estimatedPage = Math.floor(ratio * pages.length);
            if (estimatedPage !== currentPage) {
              setCurrentPage(estimatedPage);
              syncProgress(estimatedPage);
            }
          }}
        >
          {pages.map((url, i) => (
            <img
              key={i}
              src={url}
              alt={`Page ${i + 1}`}
              className="max-w-4xl w-full"
              loading={i < currentPage + 5 ? 'eager' : 'lazy'}
            />
          ))}
        </div>
      ) : (
        <div
          className="flex-1 flex items-center justify-center cursor-pointer select-none"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const clickX = e.clientX - rect.left;
            if (clickX < rect.width / 2) {
              if (currentPage === 0) goPrevChapter();
              else goToPage(currentPage - (mode === 'double' ? 2 : 1));
            } else {
              if (currentPage >= pages.length - 1) goNextChapter();
              else goToPage(currentPage + (mode === 'double' ? 2 : 1));
            }
          }}
        >
          <div className={`flex ${mode === 'double' ? 'gap-1' : ''} max-h-full`}>
            <img
              src={pages[currentPage]}
              alt={`Page ${currentPage + 1}`}
              className="max-h-[calc(100vh-48px)] object-contain"
            />
            {mode === 'double' && currentPage + 1 < pages.length && (
              <img
                src={pages[currentPage + 1]}
                alt={`Page ${currentPage + 2}`}
                className="max-h-[calc(100vh-48px)] object-contain"
              />
            )}
          </div>
          {/* Preload next pages */}
          {[1, 2, 3].map((offset) => {
            const idx = currentPage + offset + (mode === 'double' ? 1 : 0);
            return idx < pages.length ? (
              <link key={idx} rel="prefetch" href={pages[idx]} />
            ) : null;
          })}
        </div>
      )}
    </div>
  );
}
