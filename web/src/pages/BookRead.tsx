import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book } from '../api/client';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';
import type { Book as EpubBook, Location, Rendition } from 'epubjs';

interface EpubPosition {
  kind?: 'epub_cfi';
  cfi: string;
  href?: string;
  location?: number;
  percentage?: number;
  displayed?: {
    page: number;
    total: number;
  };
}

function parseEpubPosition(raw?: string): EpubPosition | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<EpubPosition>;
    if (typeof parsed.cfi === 'string' && parsed.cfi) {
      return {
        kind: parsed.kind ?? 'epub_cfi',
        cfi: parsed.cfi,
        href: parsed.href,
        location: parsed.location,
        percentage: parsed.percentage,
        displayed: parsed.displayed,
      };
    }
  } catch {
    if (raw.startsWith('epubcfi(')) {
      return {
        kind: 'epub_cfi',
        cfi: raw,
      };
    }
  }

  return null;
}

function serializeEpubPosition(location: Location): string {
  return JSON.stringify({
    kind: 'epub_cfi',
    cfi: location.start.cfi,
    href: location.start.href,
    location: location.start.location,
    percentage: location.start.percentage,
    displayed: location.start.displayed,
  } satisfies EpubPosition);
}

function progressLabel(progress: number) {
  return `${Math.round(progress * 100)}%`;
}

export default function BookRead() {
  const { bookId } = useParams<{ bookId: string }>();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const [book, setBook] = useState<Book | null>(null);
  const [loading, setLoading] = useState(true);
  const [readerLoading, setReaderLoading] = useState(false);
  const [error, setError] = useState('');
  const [currentProgress, setCurrentProgress] = useState(0);
  const [initialPosition, setInitialPosition] = useState<EpubPosition | null>(null);
  const [currentPosition, setCurrentPosition] = useState<EpubPosition | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!bookId) {
        return;
      }

      setLoading(true);
      setError('');
      try {
        const [bookResponse, progressResponse] = await Promise.all([
          api.getBook(bookId),
          api.getProgress('book', bookId),
        ]);
        if (!active) {
          return;
        }
        setBook(bookResponse);
        setCurrentProgress(progressResponse.progress || 0);
        const restoredPosition = parseEpubPosition(progressResponse.position);
        setInitialPosition(restoredPosition);
        setCurrentPosition(restoredPosition);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load EPUB reader');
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
  }, [bookId]);

  useEffect(() => {
    let active = true;
    let epubBook: EpubBook | null = null;
    let rendition: Rendition | null = null;

    async function mountReader() {
      if (!bookId || !book || book.format !== 'epub' || !stageRef.current) {
        return;
      }

      setReaderLoading(true);
      setError('');

      const { default: openEpub } = await import('epubjs');
      epubBook = openEpub(authUrl(`/api/v1/books/${bookId}/stream`));
      rendition = epubBook.renderTo(stageRef.current, {
        width: '100%',
        height: '100%',
        flow: 'paginated',
        spread: 'auto',
      });
      renditionRef.current = rendition;

      rendition.on('relocated', (location: Location) => {
        if (!active) {
          return;
        }

        const nextPosition = parseEpubPosition(serializeEpubPosition(location));
        const nextProgress = location.start.percentage || 0;
        setCurrentPosition(nextPosition);
        setCurrentProgress(nextProgress);

        void api.updateProgress('book', bookId, {
          progress: nextProgress,
          position: serializeEpubPosition(location),
          is_finished: nextProgress >= 0.99,
        });
      });

      try {
        await epubBook.ready;
        await epubBook.locations.generate(1200);
        await rendition.display(initialPosition?.cfi);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to open EPUB');
        }
      } finally {
        if (active) {
          setReaderLoading(false);
        }
      }
    }

    void mountReader();

    return () => {
      active = false;
      rendition?.destroy();
      epubBook?.destroy();
      renditionRef.current = null;
    };
  }, [book, bookId, initialPosition?.cfi]);

  async function goPrevious() {
    await renditionRef.current?.prev();
  }

  async function goNext() {
    await renditionRef.current?.next();
  }

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">Loading EPUB reader…</p></div>;
  }

  if (!book || !bookId) {
    return (
      <div className="page-stack">
        <EmptyState title="Book not found" description="The EPUB reader needs a valid book record before it can open a stream." />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  if (book.format !== 'epub') {
    return (
      <div className="page-stack">
        <EmptyState
          title="Reader not available"
          description="This MVP route currently supports EPUB only. Return to the detail page to use the format-specific fallback."
          action={<Link className="button button-primary" to={`/books/${bookId}`}>Back to detail</Link>}
        />
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title={book.title}
        description={book.author || 'Unknown author'}
        actions={
          <div className="inline-actions">
            <Link className="button button-secondary" to={`/books/${bookId}`}>
              Back to detail
            </Link>
            <button type="button" className="button button-secondary" onClick={() => void goPrevious()} aria-label="Previous page">
              Previous page
            </button>
            <button type="button" className="button button-primary" onClick={() => void goNext()} aria-label="Next page">
              Next page
            </button>
          </div>
        }
      />

      <div className="reader-layout">
        <Panel
          title="Reader"
          subtitle="This MVP EPUB flow opens the server stream online and persists a minimal CFI-based reading position."
          className="reader-panel"
        >
          <div className="reader-stage-shell">
            {readerLoading ? <p className="muted-copy">Opening EPUB…</p> : null}
            <div ref={stageRef} className="epub-stage" />
          </div>
        </Panel>

        <Panel title="Session" subtitle="Resume and navigation state stay visible while the richer reader shell is still pending.">
          <div className="detail-copy standalone-copy">
            <div className="context-pill-row">
              <StatusBadge tone="neutral">EPUB</StatusBadge>
              <StatusBadge tone="info">{progressLabel(currentProgress)}</StatusBadge>
            </div>
            <dl className="detail-list">
              <div>
                <dt>Restored CFI</dt>
                <dd>{currentPosition?.cfi || 'Start of book'}</dd>
              </div>
              <div>
                <dt>Section</dt>
                <dd>{currentPosition?.href || 'Unknown section'}</dd>
              </div>
              <div>
                <dt>Displayed page</dt>
                <dd>{currentPosition?.displayed ? `${currentPosition.displayed.page} / ${currentPosition.displayed.total}` : 'Unknown'}</dd>
              </div>
            </dl>
          </div>
        </Panel>
      </div>

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
