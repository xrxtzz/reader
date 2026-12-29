import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Paper, ReadingProgress } from '../api/client';
import { PdfReaderSurface, type PdfOutlineItem } from '../components/readers/PdfReaderSurface';
import {
  ReaderShell,
  type ReaderKeyboardEvent,
  type ReaderTheme,
} from '../components/readers/ReaderShell';
import {
  formatReaderBookmarkTime,
  useReaderBookmarks,
} from '../components/readers/useReaderBookmarks';
import { EmptyState, StatusBadge } from '../components/ui';
import {
  clampPdfPage,
  parsePdfPosition,
  pdfProgress,
  serializePdfPosition,
} from '../components/readers/book-reader';
import { loadReaderPreferences, saveReaderPreferences } from '../lib/reader-prefs';
import { useProgressSave } from '../lib/progress-save';

function clampZoom(value: number) {
  return Math.min(Math.max(Number(value.toFixed(2)), 0.75), 1.85);
}

function nextProgressState(paperId: string, previous: ReadingProgress | null, data: {
  progress: number;
  position?: string;
  is_finished: boolean;
}): ReadingProgress {
  return {
    id: previous?.id,
    user_id: previous?.user_id,
    content_type: 'paper',
    content_id: paperId,
    started_at: previous?.started_at,
    finished_at: data.is_finished ? previous?.finished_at ?? new Date().toISOString() : undefined,
    updated_at: new Date().toISOString(),
    progress: data.progress,
    position: data.position,
    is_finished: data.is_finished,
  };
}

function ThemeButtons({
  value,
  onChange,
}: {
  value: ReaderTheme;
  onChange: (theme: ReaderTheme) => void;
}) {
  return (
    <div className="reader-segmented-control">
      {([
        ['paper', '纸面'],
        ['sepia', '暖棕'],
        ['night', '夜间'],
      ] as const).map(([theme, label]) => (
        <button
          key={theme}
          type="button"
          className={[
            'button',
            'button-secondary',
            'button-compact',
            'reader-segmented-button',
            value === theme ? 'is-active' : '',
          ].filter(Boolean).join(' ')}
          onClick={() => onChange(theme)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function PaperRead() {
  const { paperId } = useParams<{ paperId: string }>();
  const [paper, setPaper] = useState<Paper | null>(null);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [pageInput, setPageInput] = useState('1');
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const initialPrefs = loadReaderPreferences();
  const [zoom, setZoom] = useState(initialPrefs.pdfZoom);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>(initialPrefs.theme);
  const { saveError, saveProgress, retrySave } = useProgressSave('paper', paperId);

  useEffect(() => {
    saveReaderPreferences({ ...loadReaderPreferences(), theme: readerTheme, pdfZoom: zoom });
  }, [readerTheme, zoom]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [bookmarkNote, setBookmarkNote] = useState('');

  const {
    bookmarks,
    loading: bookmarksLoading,
    saving: bookmarksSaving,
    error: bookmarksError,
    addBookmark,
    removeBookmark,
  } = useReaderBookmarks('paper', paperId);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!paperId) {
        return;
      }

      setLoading(true);
      setError('');
      try {
        const [paperResponse, progressResponse] = await Promise.all([
          api.getPaper(paperId),
          api.getProgress('paper', paperId),
        ]);
        if (!active) {
          return;
        }

        const restoredPage = Math.max(parsePdfPosition(progressResponse.position)?.page ?? 1, 1);
        setPaper(paperResponse);
        setProgress(progressResponse);
        setPage(restoredPage);
        setPageInput(String(restoredPage));
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '加载阅读器失败');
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
  }, [paperId]);

  useEffect(() => {
    if (pageCount > 0) {
      setPage((currentPage) => clampPdfPage(currentPage, pageCount));
    }
  }, [pageCount]);

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  async function persistPage(nextPage: number) {
    if (!paperId) {
      return;
    }

    const effectivePageCount = pageCount || undefined;
    const clampedPage = clampPdfPage(nextPage, effectivePageCount);
    const payload = {
      progress: pdfProgress(clampedPage, effectivePageCount),
      position: serializePdfPosition(clampedPage),
      is_finished: !!effectivePageCount && clampedPage >= effectivePageCount,
    };

    setPage(clampedPage);
    setProgress((previous) => nextProgressState(paperId, previous, payload));
    await saveProgress(payload);
  }

  function handleReaderKeyDown(event: ReaderKeyboardEvent) {
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setZoom((currentZoom) => clampZoom(currentZoom + 0.1));
      return true;
    }

    if (event.key === '-') {
      event.preventDefault();
      setZoom((currentZoom) => clampZoom(currentZoom - 0.1));
      return true;
    }

    return false;
  }

  if (loading) {
    return <div className="reader-loading-screen"><p className="muted-copy">正在打开论文阅读器…</p></div>;
  }

  if (!paper || !paperId) {
    return (
      <div className="reader-loading-screen">
        <EmptyState title="未找到论文" description="当前论文记录不可用，暂时无法进入阅读。" />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  const streamUrl = authUrl(`/api/v1/papers/${paperId}/stream`);
  const authorsLabel = paper.authors?.map((author) => author.name).join(', ') || '作者未知';
  const effectivePageCount = pageCount || 0;
  const effectiveProgress = effectivePageCount
    ? pdfProgress(page, effectivePageCount)
    : (progress?.progress ?? 0);
  const surfaceStyle = {
    '--reader-content-max': '82rem',
  } as CSSProperties;
  const currentProgressLabel = effectivePageCount
    ? `第 ${page} / ${effectivePageCount} 页`
    : `第 ${page} 页`;
  const notedBookmarks = bookmarks.filter((bookmark) => bookmark.note?.trim());

  async function goToStoredBookmark(position: string) {
    await persistPage(parsePdfPosition(position)?.page ?? 1);
  }

  async function handleCreateBookmark(note = '') {
    const created = await addBookmark(serializePdfPosition(page), note);
    if (created) {
      setBookmarkNote('');
    }
  }

  const leftPanel = {
    id: 'location',
    label: '目录',
    content: (
      <div className="reader-panel-stack">
        <section className="reader-panel-section reader-panel-section-fill">
          {outline.length > 0 ? (
            <div className="reader-outline-list" role="list">
              {outline.map((item, index) => {
                const nextItem = outline[index + 1];
                const isActive = page >= item.page && (!nextItem || page < nextItem.page);

                return (
                  <button
                    key={item.id}
                    type="button"
                    className={[
                      'reader-outline-button',
                      `reader-outline-depth-${item.depth}`,
                      isActive ? 'is-active' : '',
                    ].filter(Boolean).join(' ')}
                    onClick={() => void persistPage(item.page)}
                  >
                    <span className="reader-outline-label">{item.title}</span>
                    <span className="reader-outline-page">{`第 ${item.page} 页`}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="reader-panel-empty">这个 PDF 没有可读取的目录。</p>
          )}
        </section>
        <section className="reader-panel-section">
          <form
            className="reader-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void persistPage(Number(pageInput));
            }}
          >
            <label className="reader-field">
              <span>跳转页码</span>
              <input
                value={pageInput}
                onChange={(event) => setPageInput(event.target.value)}
                inputMode="numeric"
                aria-label="跳转论文页码"
              />
            </label>
            <button type="submit" className="button button-primary button-compact">
              跳转
            </button>
          </form>
        </section>
        <section className="reader-panel-section">
          <dl className="reader-stat-list">
            <div>
              <dt>当前页</dt>
              <dd>{currentProgressLabel}</dd>
            </div>
            <div>
              <dt>进度</dt>
              <dd>{`${Math.round(effectiveProgress * 100)}%`}</dd>
            </div>
            <div>
              <dt>DOI</dt>
              <dd>{paper.doi || '未记录'}</dd>
            </div>
          </dl>
        </section>
      </div>
    ),
  };

  const settingsPanelContent = (
    <div className="reader-panel-stack">
      <section className="reader-panel-section">
          <p className="reader-panel-copy">这些设置保存在本机，不会随账号同步。</p>
          <h3 className="reader-section-title">主题</h3>
        <ThemeButtons value={readerTheme} onChange={setReaderTheme} />
      </section>
      <section className="reader-panel-section">
        <h3 className="reader-section-title">缩放</h3>
        <label className="reader-range-field">
          <span>{`${Math.round(zoom * 100)}%`}</span>
          <input
            type="range"
            min="0.75"
            max="1.85"
            step="0.05"
            value={zoom}
            onChange={(event) => setZoom(clampZoom(Number(event.target.value)))}
          />
        </label>
        <div className="inline-actions">
          <button type="button" className="button button-secondary button-compact" onClick={() => setZoom((currentZoom) => clampZoom(currentZoom - 0.1))}>
            缩小
          </button>
          <button type="button" className="button button-secondary button-compact" onClick={() => setZoom((currentZoom) => clampZoom(currentZoom + 0.1))}>
            放大
          </button>
        </div>
      </section>
    </div>
  );

  const notesPanelContent = (
    <div className="reader-panel-stack">
      <section className="reader-panel-section">
        <label className="reader-note-field">
          <span>当前位置书签备注</span>
          <textarea
            value={bookmarkNote}
            onChange={(event) => setBookmarkNote(event.target.value)}
            placeholder="记下一句关键结论"
          />
        </label>
        <div className="inline-actions">
          <button
            type="button"
            className="button button-primary button-compact"
            onClick={() => void handleCreateBookmark(bookmarkNote.trim())}
            disabled={!bookmarkNote.trim() || bookmarksSaving}
          >
            {bookmarksSaving ? '保存中…' : '保存书签备注'}
          </button>
        </div>
      </section>
      <section className="reader-panel-section">
        {bookmarksLoading ? (
          <p className="reader-panel-copy">正在读取书签备注…</p>
        ) : notedBookmarks.length === 0 ? (
          <p className="reader-panel-empty">还没有书签备注。</p>
        ) : (
          <div className="reader-bookmark-list">
            {notedBookmarks.map((bookmark) => (
              <div key={bookmark.id} className="reader-bookmark-row">
                <button
                  type="button"
                  className="reader-bookmark-main"
                  onClick={() => void goToStoredBookmark(bookmark.position)}
                >
                  <div className="reader-bookmark-copy">
                    <strong>{`第 ${parsePdfPosition(bookmark.position)?.page ?? 1} 页`}</strong>
                    <p>{bookmark.note}</p>
                    <span>{formatReaderBookmarkTime(bookmark.created_at)}</span>
                  </div>
                </button>
                <button
                  type="button"
                  className="button button-secondary button-compact"
                  onClick={() => void removeBookmark(bookmark.id)}
                >
                  删除
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      {bookmarksError ? <p className="form-error">{bookmarksError}</p> : null}
    </div>
  );

  const bookmarksPanelContent = (
    <div className="reader-panel-stack">
      <section className="reader-panel-section">
        <div className="inline-actions">
          <button
            type="button"
            className="button button-primary button-compact"
            onClick={() => void handleCreateBookmark()}
            disabled={bookmarksSaving}
          >
            {bookmarksSaving ? '保存中…' : '添加当前位置书签'}
          </button>
        </div>
      </section>
      <section className="reader-panel-section">
        {bookmarksLoading ? (
          <p className="reader-panel-copy">正在读取书签…</p>
        ) : bookmarks.length === 0 ? (
          <p className="reader-panel-empty">还没有书签。</p>
        ) : (
          <div className="reader-bookmark-list">
            {bookmarks.map((bookmark) => (
              <div key={bookmark.id} className="reader-bookmark-row">
                <button
                  type="button"
                  className="reader-bookmark-main"
                  onClick={() => void goToStoredBookmark(bookmark.position)}
                >
                  <div className="reader-bookmark-copy">
                    <strong>{`第 ${parsePdfPosition(bookmark.position)?.page ?? 1} 页`}</strong>
                    <p>{bookmark.note?.trim() || '无备注'}</p>
                    <span>{formatReaderBookmarkTime(bookmark.created_at)}</span>
                  </div>
                </button>
                <button
                  type="button"
                  className="button button-secondary button-compact"
                  onClick={() => void removeBookmark(bookmark.id)}
                >
                  删除
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      {bookmarksError ? <p className="form-error">{bookmarksError}</p> : null}
    </div>
  );

  const readerSummary = (
    <div className="reader-summary-card">
      <div className="reader-summary-head">
        <div className="reader-summary-cover">
          {paper.cover_url ? <img src={authUrl(paper.cover_url)} alt={paper.title} /> : <div className="reader-summary-cover-fallback">PDF</div>}
        </div>
        <div className="reader-summary-copy">
          <h3>{paper.title}</h3>
          <p>{authorsLabel}</p>
        </div>
      </div>
      <dl className="reader-summary-list">
        <div><dt>进度</dt><dd>{currentProgressLabel}</dd></div>
        {paper.venue ? <div><dt>会议 / 期刊</dt><dd>{paper.venue}</dd></div> : null}
        {paper.year ? <div><dt>年份</dt><dd>{paper.year}</dd></div> : null}
        {paper.doi ? <div><dt>DOI</dt><dd>{paper.doi}</dd></div> : null}
      </dl>
      {(paper.venue || paper.metadata_source) ? (
        <div className="context-pill-row">
          {paper.venue ? <StatusBadge tone="neutral">{paper.venue}</StatusBadge> : null}
          {paper.metadata_source ? <StatusBadge tone="info">{paper.metadata_source}</StatusBadge> : null}
        </div>
      ) : null}
      {paper.abstract ? <p className="reader-panel-copy">{paper.abstract}</p> : null}
    </div>
  );

  const rightPanels = [
    { id: 'bookmark-notes', label: '书签备注', content: notesPanelContent },
    { id: 'bookmarks', label: '书签', content: bookmarksPanelContent },
    { id: 'settings', label: '设置', content: settingsPanelContent },
  ];

  return (
    <ReaderShell
      title={paper.title}
      description={authorsLabel}
      backTo={`/papers/${paperId}`}
      leftPanel={leftPanel}
      rightSummary={readerSummary}
      rightPanels={rightPanels}
      readerTheme={readerTheme}
      navigation={{
        mode: 'paged',
        positionLabel: currentProgressLabel,
        progressValue: effectiveProgress,
        progressLabel: `${Math.round(effectiveProgress * 100)}%`,
        helperLabel: '方向键 / Space 翻页，L 目录，B/N/S 右栏',
        previousLabel: '上一页',
        nextLabel: '下一页',
        canPrevious: page > 1,
        canNext: !effectivePageCount || page < effectivePageCount,
        onPrevious: () => persistPage(page - 1),
        onNext: () => persistPage(page + 1),
      }}
      readerLoadingCopy={loading ? '正在准备论文…' : undefined}
      readerStatus={saveError ? (
        <span>
          进度保存失败
          <button type="button" className="button button-secondary button-compact" onClick={retrySave}>重试</button>
        </span>
      ) : null}
      readerContent={(
        <PdfReaderSurface
          title={paper.title}
          src={streamUrl}
          page={page}
          zoom={zoom}
          onPageCountChange={setPageCount}
          onOutlineChange={setOutline}
        />
      )}
      surfaceStyle={surfaceStyle}
      surfaceClassName="reader-surface-document"
      onReaderKeyDown={handleReaderKeyDown}
    >
      {error ? <p className="form-error">{error}</p> : null}
    </ReaderShell>
  );
}
