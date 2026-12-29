import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, authUrl, mangaChapterReadPath } from '../api/client';
import type { MangaChapter, MangaSeries } from '../api/client';
import { EmptyState } from '../components/ui';
import { ReaderShell, type ReaderPanel, type ReaderTheme } from '../components/readers/ReaderShell';
import { loadReaderPreferences, saveReaderPreferences, type MangaReadMode } from '../lib/reader-prefs';
import { useProgressSave } from '../lib/progress-save';

function serializeMangaPosition(chapterId: string, page: number) {
  return JSON.stringify({ kind: 'manga_page', chapter_id: chapterId, page });
}

function parseMangaPage(position?: string) {
  if (!position) {
    return 0;
  }
  try {
    const parsed = JSON.parse(position) as { page?: number };
    return Number.isFinite(parsed.page) ? Math.max(0, Math.floor(parsed.page as number)) : 0;
  } catch {
    return 0;
  }
}

export default function MangaRead() {
  const { seriesId, chapterId } = useParams<{ seriesId: string; chapterId: string }>();
  const navigate = useNavigate();
  const prefs = loadReaderPreferences();
  const [series, setSeries] = useState<MangaSeries | null>(null);
  const [chapters, setChapters] = useState<MangaChapter[]>([]);
  const [pages, setPages] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<MangaReadMode>(prefs.mangaMode);
  const [theme] = useState<ReaderTheme>(prefs.theme);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pageErrors, setPageErrors] = useState<Record<number, boolean>>({});
  const { saveError, saveProgress, retrySave } = useProgressSave('manga_chapter', chapterId);
  const stripRef = useRef<HTMLDivElement | null>(null);

  const chapter = useMemo(() => chapters.find((item) => item.id === chapterId) || null, [chapterId, chapters]);
  const chapterIndex = chapters.findIndex((item) => item.id === chapterId);
  const previousChapter = chapterIndex > 0 ? chapters[chapterIndex - 1] : null;
  const nextChapter = chapterIndex >= 0 && chapterIndex < chapters.length - 1 ? chapters[chapterIndex + 1] : null;

  useEffect(() => {
    let active = true;

    async function load() {
      if (!seriesId || !chapterId) {
        return;
      }
      setLoading(true);
      setError('');
      try {
        const [detail, pageResponse, progress] = await Promise.all([
          api.getManga(seriesId),
          api.getMangaPages(seriesId, chapterId),
          api.getProgress('manga_chapter', chapterId),
        ]);
        if (!active) {
          return;
        }
        setSeries(detail.series);
        setChapters(detail.chapters);
        setPages(pageResponse.pages.map((item) => authUrl(item)));
        setPage(parseMangaPage(progress.position));
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '打开漫画阅读器失败');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [chapterId, seriesId]);

  useEffect(() => {
    saveReaderPreferences({ ...loadReaderPreferences(), mangaMode: mode, theme });
  }, [mode, theme]);

  async function persist(nextPage: number) {
    if (!chapterId || pages.length === 0) {
      return;
    }
    const clamped = Math.min(Math.max(nextPage, 0), pages.length - 1);
    setPage(clamped);
    await saveProgress({
      progress: pages.length <= 1 ? 1 : clamped / (pages.length - 1),
      position: serializeMangaPosition(chapterId, clamped),
      is_finished: clamped >= pages.length - 1,
    });
  }

  useEffect(() => {
    if (mode !== 'strip' || !stripRef.current) {
      return;
    }
    const root = stripRef.current;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
      const index = Number((visible?.target as HTMLElement | undefined)?.dataset.pageIndex);
      if (Number.isFinite(index) && index !== page) {
        void persist(index);
      }
    }, { root, threshold: 0.55 });
    root.querySelectorAll('[data-page-index]').forEach((node) => observer.observe(node));
    return () => observer.disconnect();
    // persist closes over the current chapter and page list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, page, pages.length]);

  if (loading) {
    return <div className="app-loading-screen"><div className="loading-card"><h1>正在打开阅读器</h1><p>正在载入章节页面。</p></div></div>;
  }

  if (error || !series || !chapter || !seriesId || !chapterId) {
    return (
      <div className="page-stack">
        <EmptyState title="无法打开章节" description={error || '章节不存在。'} action={<Link className="button button-primary" to={seriesId ? `/manga/${seriesId}` : '/collections'}>返回详情</Link>} />
      </div>
    );
  }

  const leftPanel: ReaderPanel = {
    id: 'contents',
    label: '目录',
    content: (
      <div className="reader-panel-stack">
        {chapters.map((item) => (
          <Link key={item.id} className={`chapter-button${item.id === chapterId ? ' is-active' : ''}`} to={mangaChapterReadPath(seriesId, item.id)}>
            <span>{item.title || `第 ${item.chapter_number} 章`}</span>
            <span>{item.page_count} 页</span>
          </Link>
        ))}
      </div>
    ),
  };

  const settingsPanel: ReaderPanel = {
    id: 'settings',
    label: '设置',
    content: (
      <div className="reader-panel-stack">
        <p className="reader-panel-copy">阅读模式和主题保存在本机，不会随账号同步。</p>
        <div className="inline-actions">
          <button type="button" className={`button button-secondary button-compact${mode === 'strip' ? ' is-active' : ''}`} onClick={() => setMode('strip')}>条带</button>
          <button type="button" className={`button button-secondary button-compact${mode === 'paged' ? ' is-active' : ''}`} onClick={() => setMode('paged')}>页式</button>
        </div>
      </div>
    ),
  };

  return (
    <ReaderShell
      title={series.title}
      description={chapter.title || `第 ${chapter.chapter_number} 章`}
      backTo={`/manga/${seriesId}`}
      leftPanel={leftPanel}
      rightPanels={[settingsPanel]}
      readerTheme={theme}
      navigation={{
        mode: mode === 'paged' ? 'paged' : 'scroll',
        positionLabel: pages.length ? `第 ${page + 1} / ${pages.length} 页` : '暂无页面',
        progressValue: pages.length <= 1 ? 1 : page / Math.max(pages.length - 1, 1),
        previousLabel: mode === 'paged' ? '上一页' : '向上',
        nextLabel: mode === 'paged' ? '下一页' : '向下',
        canPrevious: mode === 'paged' ? page > 0 || !!previousChapter : true,
        canNext: mode === 'paged' ? page < pages.length - 1 || !!nextChapter : true,
        onPrevious: () => {
          if (mode === 'paged' && page === 0 && previousChapter) {
            navigate(mangaChapterReadPath(seriesId, previousChapter.id));
            return;
          }
          void persist(page - 1);
        },
        onNext: () => {
          if (mode === 'paged' && page >= pages.length - 1 && nextChapter) {
            navigate(mangaChapterReadPath(seriesId, nextChapter.id));
            return;
          }
          void persist(page + 1);
        },
      }}
      readerStatus={saveError ? (
        <span>
          进度保存失败
          <button type="button" className="button button-secondary button-compact" onClick={retrySave}>重试</button>
        </span>
      ) : null}
      readerContent={(
        <div ref={stripRef} className={`manga-reader-stage is-${mode}`}>
          {mode === 'paged' ? (
            pages[page] ? (
              pageErrors[page] ? (
                <button type="button" className="button button-secondary" onClick={() => setPageErrors((current) => ({ ...current, [page]: false }))}>本页加载失败，点击重试</button>
              ) : (
                <img src={pages[page]} alt={`${chapter.title || '章节'}第 ${page + 1} 页`} onError={() => setPageErrors((current) => ({ ...current, [page]: true }))} />
              )
            ) : <p className="muted-copy">这一章没有页面。</p>
          ) : (
            pages.map((src, index) => (
              pageErrors[index] ? (
                <button key={`${src}-retry`} type="button" className="button button-secondary" onClick={() => setPageErrors((current) => ({ ...current, [index]: false }))}>第 {index + 1} 页加载失败，点击重试</button>
              ) : (
                <img
                  key={`${src}-${index}`}
                  src={src}
                  data-page-index={index}
                  alt={`${chapter.title || '章节'}第 ${index + 1} 页`}
                  onError={() => setPageErrors((current) => ({ ...current, [index]: true }))}
                />
              )
            ))
          )}
          <div className="manga-chapter-nav">
            {previousChapter ? <Link className="button button-secondary" to={mangaChapterReadPath(seriesId, previousChapter.id)}>上一章</Link> : <span />}
            {nextChapter ? <Link className="button button-secondary" to={mangaChapterReadPath(seriesId, nextChapter.id)}>下一章</Link> : <span />}
          </div>
        </div>
      )}
    />
  );
}
