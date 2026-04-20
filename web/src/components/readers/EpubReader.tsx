import { useState, useCallback, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ReactReader } from 'react-reader';
import type { Rendition } from 'epubjs';
import { api } from '../../api/client';

interface Props {
  bookId: string;
  streamUrl: string;
  title: string;
}

export default function EpubReader({ bookId, streamUrl, title }: Props) {
  const navigate = useNavigate();
  const [location, setLocation] = useState<string | number>(0);
  const [fontSize, setFontSize] = useState(100);
  const [theme, setTheme] = useState<'light' | 'dark' | 'sepia'>('dark');
  const renditionRef = useRef<Rendition | null>(null);
  const progressTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    api.getProgress('book', bookId).then((p) => {
      if (p.position) {
        try {
          const pos = JSON.parse(p.position);
          if (pos.cfi) setLocation(pos.cfi);
        } catch {}
      }
    }).catch(() => {});
  }, [bookId]);

  const themes = {
    light: { body: { color: '#1a1a1a', background: '#ffffff' } },
    dark: { body: { color: '#e0e0e0', background: '#1a1a2e' } },
    sepia: { body: { color: '#5b4636', background: '#f4ecd8' } },
  };

  const locationChanged = useCallback(
    (epubcfi: string) => {
      setLocation(epubcfi);

      // Debounced progress sync
      if (progressTimer.current) clearTimeout(progressTimer.current);
      progressTimer.current = setTimeout(() => {
        if (renditionRef.current) {
          const displayed = renditionRef.current.location;
          const progress = displayed?.start?.percentage ?? 0;
          api.updateProgress('book', bookId, {
            progress,
            position: JSON.stringify({ cfi: epubcfi }),
            is_finished: progress > 0.98,
          }).catch(() => {});
        }
      }, 2000);
    },
    [bookId],
  );

  const getRendition = useCallback(
    (rendition: Rendition) => {
      renditionRef.current = rendition;
      rendition.themes.register('custom', themes[theme]);
      rendition.themes.select('custom');
      rendition.themes.fontSize(`${fontSize}%`);
    },
    [theme, fontSize],
  );

  const changeFontSize = (delta: number) => {
    const newSize = Math.max(70, Math.min(200, fontSize + delta));
    setFontSize(newSize);
    renditionRef.current?.themes.fontSize(`${newSize}%`);
  };

  const changeTheme = (t: 'light' | 'dark' | 'sepia') => {
    setTheme(t);
    if (renditionRef.current) {
      renditionRef.current.themes.register('custom', themes[t]);
      renditionRef.current.themes.select('custom');
    }
  };

  return (
    <div className="flex flex-col h-screen bg-gray-900">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700">
        <button onClick={() => navigate(-1)} className="text-gray-400 hover:text-white text-sm">
          ← 返回
        </button>
        <span className="text-white text-sm truncate max-w-md">{title}</span>
        <div className="flex items-center gap-3">
          <button onClick={() => changeFontSize(-10)} className="text-gray-400 hover:text-white text-lg px-2">A-</button>
          <span className="text-gray-500 text-xs">{fontSize}%</span>
          <button onClick={() => changeFontSize(10)} className="text-gray-400 hover:text-white text-lg px-2">A+</button>
          <div className="flex gap-1 ml-2">
            {(['light', 'dark', 'sepia'] as const).map((t) => (
              <button
                key={t}
                onClick={() => changeTheme(t)}
                className={`w-6 h-6 rounded-full border-2 ${
                  theme === t ? 'border-blue-500' : 'border-gray-600'
                }`}
                style={{
                  background: t === 'light' ? '#fff' : t === 'dark' ? '#1a1a2e' : '#f4ecd8',
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Reader */}
      <div className="flex-1">
        <ReactReader
          url={streamUrl}
          location={location}
          locationChanged={locationChanged}
          getRendition={getRendition}
          epubOptions={{ flow: 'paginated', manager: 'default' }}
        />
      </div>
    </div>
  );
}
