import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';

interface Props {
  bookId: string;
  streamUrl: string;
  title: string;
}

export default function TxtReader({ bookId, streamUrl, title }: Props) {
  const navigate = useNavigate();
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [fontSize, setFontSize] = useState(18);
  const [theme, setTheme] = useState<'dark' | 'light' | 'sepia'>('dark');
  const containerRef = useRef<HTMLDivElement>(null);
  const progressTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const themes = {
    dark: { bg: 'bg-gray-900', text: 'text-gray-200' },
    light: { bg: 'bg-white', text: 'text-gray-900' },
    sepia: { bg: 'bg-[#f4ecd8]', text: 'text-[#5b4636]' },
  };

  useEffect(() => {
    const token = localStorage.getItem('access_token');
    fetch(streamUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => res.text())
      .then((text) => {
        setContent(text);
        setLoading(false);

        // Restore scroll position
        api.getProgress('book', bookId).then((p) => {
          if (p.position && containerRef.current) {
            try {
              const pos = JSON.parse(p.position);
              if (typeof pos.scroll_ratio === 'number') {
                setTimeout(() => {
                  if (containerRef.current) {
                    const { scrollHeight, clientHeight } = containerRef.current;
                    containerRef.current.scrollTop = pos.scroll_ratio * (scrollHeight - clientHeight);
                  }
                }, 100);
              }
            } catch {}
          }
        }).catch(() => {});
      })
      .catch(() => setLoading(false));
  }, [streamUrl, bookId]);

  const syncProgress = useCallback(() => {
    if (progressTimer.current) clearTimeout(progressTimer.current);
    progressTimer.current = setTimeout(() => {
      if (!containerRef.current) return;
      const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
      const maxScroll = scrollHeight - clientHeight;
      const ratio = maxScroll > 0 ? scrollTop / maxScroll : 0;
      api.updateProgress('book', bookId, {
        progress: ratio,
        position: JSON.stringify({ scroll_ratio: ratio }),
        is_finished: ratio > 0.98,
      }).catch(() => {});
    }, 2000);
  }, [bookId]);

  if (loading) {
    return <div className="flex items-center justify-center h-screen bg-gray-900 text-gray-400">加载中...</div>;
  }

  const t = themes[theme];

  return (
    <div className={`flex flex-col h-screen ${t.bg}`}>
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700">
        <button onClick={() => navigate(-1)} className="text-gray-400 hover:text-white text-sm">
          ← 返回
        </button>
        <span className="text-white text-sm truncate max-w-md">{title}</span>
        <div className="flex items-center gap-3">
          <button onClick={() => setFontSize((s) => Math.max(12, s - 2))} className="text-gray-400 hover:text-white text-lg px-2">A-</button>
          <span className="text-gray-500 text-xs">{fontSize}px</span>
          <button onClick={() => setFontSize((s) => Math.min(36, s + 2))} className="text-gray-400 hover:text-white text-lg px-2">A+</button>
          <div className="flex gap-1 ml-2">
            {(['dark', 'light', 'sepia'] as const).map((th) => (
              <button
                key={th}
                onClick={() => setTheme(th)}
                className={`w-6 h-6 rounded-full border-2 ${
                  theme === th ? 'border-blue-500' : 'border-gray-600'
                }`}
                style={{
                  background: th === 'dark' ? '#1a1a2e' : th === 'light' ? '#fff' : '#f4ecd8',
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Content */}
      <div
        ref={containerRef}
        className={`flex-1 overflow-y-auto px-6 md:px-20 lg:px-40 py-8 ${t.text}`}
        style={{ fontSize: `${fontSize}px`, lineHeight: '1.8' }}
        onScroll={syncProgress}
      >
        <pre className="whitespace-pre-wrap font-sans max-w-3xl mx-auto">{content}</pre>
      </div>
    </div>
  );
}
