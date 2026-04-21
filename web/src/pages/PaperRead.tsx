import type { CSSProperties, KeyboardEvent } from 'react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Paper, ReadingProgress } from '../api/client';
import { ReaderShell, type ReaderTheme } from '../components/readers/ReaderShell';
import { PdfReaderSurface } from '../components/readers/PdfReaderSurface';
import { EmptyState, StatusBadge } from '../components/ui';
import {
  clampPdfPage,
  parsePdfPosition,
  pdfProgress,
  serializePdfPosition,
} from '../components/readers/book-reader';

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
      {(['paper', 'sepia', 'night'] as const).map((theme) => (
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
          {theme}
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
  const [zoom, setZoom] = useState(1);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>('paper');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
          setError(err instanceof Error ? err.message : 'Failed to load reader');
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
    await api.updateProgress('paper', paperId, payload);
  }

  function handleReaderKeyDown(event: KeyboardEvent<HTMLDivElement>) {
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
    return <div className="reader-loading-screen"><p className="muted-copy">Loading paper reader…</p></div>;
  }

  if (!paper || !paperId) {
    return (
      <div className="reader-loading-screen">
        <EmptyState title="Paper not found" description="The reader needs a valid paper record before it can open the PDF." />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  const streamUrl = authUrl(`/api/v1/papers/${paperId}/stream`);
  const fileUrl = authUrl(`/api/v1/papers/${paperId}/file`);
  const effectivePageCount = pageCount || 0;
  const effectiveProgress = effectivePageCount
    ? pdfProgress(page, effectivePageCount)
    : (progress?.progress ?? 0);
  const surfaceStyle = {
    '--reader-content-max': '82rem',
  } as CSSProperties;

  return (
    <ReaderShell
      title={paper.title}
      description={paper.authors?.map((author) => author.name).join(', ') || 'Unknown authors'}
      backTo={`/papers/${paperId}`}
      badges={[
        'PDF',
        paper.year ? String(paper.year) : '',
        effectiveProgress ? `${Math.round(effectiveProgress * 100)}% complete` : '',
      ].filter(Boolean)}
      panels={[
        {
          id: 'location',
          label: 'Location',
          content: (
            <div className="reader-panel-stack">
              <section className="reader-panel-section">
                <form
                  className="reader-inline-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void persistPage(Number(pageInput));
                  }}
                >
                  <label className="reader-field">
                    <span>Jump to page</span>
                    <input
                      value={pageInput}
                      onChange={(event) => setPageInput(event.target.value)}
                      inputMode="numeric"
                      aria-label="Jump to paper page"
                    />
                  </label>
                  <button type="submit" className="button button-primary button-compact">
                    Go
                  </button>
                </form>
              </section>
              <section className="reader-panel-section">
                <dl className="reader-stat-list">
                  <div>
                    <dt>Current page</dt>
                    <dd>{effectivePageCount ? `Page ${page} / ${effectivePageCount}` : `Page ${page}`}</dd>
                  </div>
                  <div>
                    <dt>Progress</dt>
                    <dd>{`${Math.round(effectiveProgress * 100)}% complete`}</dd>
                  </div>
                  <div>
                    <dt>DOI</dt>
                    <dd>{paper.doi || 'Not set'}</dd>
                  </div>
                </dl>
              </section>
            </div>
          ),
        },
        {
          id: 'settings',
          label: 'Settings',
          content: (
            <div className="reader-panel-stack">
              <section className="reader-panel-section">
                <h3 className="reader-section-title">Theme</h3>
                <ThemeButtons value={readerTheme} onChange={setReaderTheme} />
              </section>
              <section className="reader-panel-section">
                <h3 className="reader-section-title">Zoom</h3>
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
                    Zoom out
                  </button>
                  <button type="button" className="button button-secondary button-compact" onClick={() => setZoom((currentZoom) => clampZoom(currentZoom + 0.1))}>
                    Zoom in
                  </button>
                </div>
              </section>
            </div>
          ),
        },
        {
          id: 'info',
          label: 'Info',
          content: (
            <div className="reader-panel-stack">
              <section className="reader-panel-section">
                <div className="context-pill-row">
                  {paper.venue ? <StatusBadge tone="neutral">{paper.venue}</StatusBadge> : null}
                  {paper.metadata_source ? <StatusBadge tone="info">{paper.metadata_source}</StatusBadge> : null}
                </div>
              </section>
              <section className="reader-panel-section">
                <p className="reader-panel-copy">{paper.abstract || 'No abstract captured yet for this paper.'}</p>
              </section>
            </div>
          ),
        },
      ]}
      readerTheme={readerTheme}
      navigation={{
        mode: 'paged',
        positionLabel: effectivePageCount ? `Page ${page} / ${effectivePageCount}` : `Page ${page}`,
        helperLabel: 'Use page edges, ←/→, Page Up/Down, or Space to navigate. Press + / - to change zoom.',
        previousLabel: 'Previous page',
        nextLabel: 'Next page',
        canPrevious: page > 1,
        canNext: !effectivePageCount || page < effectivePageCount,
        onPrevious: () => persistPage(page - 1),
        onNext: () => persistPage(page + 1),
      }}
      headerActions={(
        <>
          <a className="button button-secondary button-compact" href={streamUrl} target="_blank" rel="noreferrer">
            Open original
          </a>
          <a className="button button-secondary button-compact" href={fileUrl}>
            Download
          </a>
        </>
      )}
      readerContent={(
        <PdfReaderSurface
          title={paper.title}
          src={streamUrl}
          page={page}
          zoom={zoom}
          onPageCountChange={setPageCount}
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
