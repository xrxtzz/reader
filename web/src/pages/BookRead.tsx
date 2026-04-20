import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, ReadingProgress } from '../api/client';
import { EmptyState } from '../components/ui';
import { ReaderShell } from '../components/readers/ReaderShell';
import {
  buildSessionRows,
  clampPdfPage,
  isSupportedBookReaderFormat,
  parseEpubPosition,
  parsePdfPosition,
  parseTxtPosition,
  pdfProgress,
  readerBadges,
  serializeEpubPosition,
  serializePdfPosition,
  serializeTxtPosition,
} from '../components/readers/book-reader';
import type { Book as EpubBook, Location, Rendition } from 'epubjs';

function nextProgressState(bookId: string, previous: ReadingProgress | null, data: {
  progress: number;
  position?: string;
  is_finished: boolean;
}): ReadingProgress {
  return {
    id: previous?.id,
    user_id: previous?.user_id,
    content_type: 'book',
    content_id: bookId,
    started_at: previous?.started_at,
    finished_at: data.is_finished ? previous?.finished_at ?? new Date().toISOString() : undefined,
    updated_at: new Date().toISOString(),
    progress: data.progress,
    position: data.position,
    is_finished: data.is_finished,
  };
}

export default function BookRead() {
  const { bookId } = useParams<{ bookId: string }>();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const txtStageRef = useRef<HTMLDivElement | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const txtRestoredRef = useRef(false);

  const [book, setBook] = useState<Book | null>(null);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [initialEpubCfi, setInitialEpubCfi] = useState<string | undefined>();
  const [pdfPage, setPdfPage] = useState(1);
  const [txtContent, setTxtContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [readerLoading, setReaderLoading] = useState(false);
  const [error, setError] = useState('');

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
        setProgress(progressResponse);
        setInitialEpubCfi(parseEpubPosition(progressResponse.position)?.cfi);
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
  }, [bookId]);

  useEffect(() => {
    if (!book || book.format !== 'pdf') {
      setPdfPage(1);
      return;
    }

    const restoredPage = parsePdfPosition(progress?.position)?.page ?? 1;
    setPdfPage(clampPdfPage(restoredPage, book.page_count));
  }, [book, progress?.position]);

  useEffect(() => {
    txtRestoredRef.current = false;
    setTxtContent('');
  }, [book?.id, book?.format]);

  useEffect(() => {
    let active = true;
    let epubBook: EpubBook | null = null;
    let rendition: Rendition | null = null;

    async function mountEpubReader() {
      if (!bookId || !book || book.format !== 'epub' || !stageRef.current) {
        return;
      }

      setReaderLoading(true);
      setError('');

      try {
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

          const position = serializeEpubPosition(location);
          const payload = {
            progress: location.start.percentage || 0,
            position,
            is_finished: (location.start.percentage || 0) >= 0.99,
          };
          setProgress((previous) => nextProgressState(bookId, previous, payload));
          void api.updateProgress('book', bookId, {
            progress: payload.progress,
            position,
            is_finished: payload.is_finished,
          });
        });

        await epubBook.ready;
        await epubBook.locations.generate(1200);
        await rendition.display(initialEpubCfi);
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

    void mountEpubReader();

    return () => {
      active = false;
      rendition?.destroy();
      epubBook?.destroy();
      renditionRef.current = null;
    };
  }, [book, bookId, initialEpubCfi]);

  useEffect(() => {
    let active = true;

    async function loadTxtContent() {
      if (!bookId || !book || book.format !== 'txt') {
        return;
      }

      setReaderLoading(true);
      setError('');

      try {
        const response = await fetch(authUrl(`/api/v1/books/${bookId}/stream`));
        if (!response.ok) {
          throw new Error(`Failed to load TXT stream (${response.status})`);
        }
        const text = await response.text();
        if (!active) {
          return;
        }
        setTxtContent(text);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load TXT reader');
        }
      } finally {
        if (active) {
          setReaderLoading(false);
        }
      }
    }

    void loadTxtContent();
    return () => {
      active = false;
    };
  }, [book, bookId]);

  useEffect(() => {
    if (!book || book.format !== 'txt' || !txtContent || !txtStageRef.current || txtRestoredRef.current) {
      return;
    }

    const scrollRatio = parseTxtPosition(progress?.position)?.scroll_ratio ?? 0;
    const stage = txtStageRef.current;
    const maxScroll = Math.max(stage.scrollHeight - stage.clientHeight, 0);
    stage.scrollTop = maxScroll * scrollRatio;
    txtRestoredRef.current = true;
  }, [book, progress?.position, txtContent]);

  async function persistProgress(data: { progress: number; position?: string; is_finished: boolean }) {
    if (!bookId) {
      return;
    }

    setProgress((previous) => nextProgressState(bookId, previous, data));
    await api.updateProgress('book', bookId, data);
  }

  async function goPreviousEpub() {
    await renditionRef.current?.prev();
  }

  async function goNextEpub() {
    await renditionRef.current?.next();
  }

  async function goToPdfPage(nextPage: number) {
    if (!bookId || !book || book.format !== 'pdf') {
      return;
    }

    const page = clampPdfPage(nextPage, book.page_count);
    const next = {
      progress: pdfProgress(page, book.page_count),
      position: serializePdfPosition(page),
      is_finished: !!book.page_count && page >= book.page_count,
    };
    setPdfPage(page);
    await persistProgress(next);
  }

  function handleTxtScroll() {
    if (!bookId || !book || book.format !== 'txt' || !txtStageRef.current) {
      return;
    }

    const stage = txtStageRef.current;
    const maxScroll = Math.max(stage.scrollHeight - stage.clientHeight, 0);
    const scrollRatio = maxScroll > 0 ? stage.scrollTop / maxScroll : 0;
    const next = {
      progress: scrollRatio,
      position: serializeTxtPosition(scrollRatio),
      is_finished: scrollRatio >= 0.99,
    };

    setProgress((previous) => nextProgressState(bookId, previous, next));
    void api.updateProgress('book', bookId, next);
  }

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">Loading reader…</p></div>;
  }

  if (!book || !bookId) {
    return (
      <div className="page-stack">
        <EmptyState title="Book not found" description="The reader needs a valid book record before it can open a stream." />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  if (!isSupportedBookReaderFormat(book.format)) {
    return (
      <div className="page-stack">
        <EmptyState
          title="Reader not available"
          description="This route currently supports EPUB, PDF, and TXT books only. Return to the detail page to use the format-specific fallback."
        />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  const backTo = `/books/${bookId}`;
  const badges = readerBadges(book, progress);
  const sessionRows = buildSessionRows(book, progress);
  const streamUrl = authUrl(`/api/v1/books/${bookId}/stream`);

  if (book.format === 'epub') {
    return (
      <div className="page-stack">
        <ReaderShell
          title={book.title}
          description={book.author || 'Unknown author'}
          backTo={backTo}
          badges={badges}
          sessionRows={sessionRows}
          readerSubtitle="EPUB opens online through the server stream and keeps a CFI-based resume position."
          readerLoadingCopy={readerLoading ? 'Opening EPUB…' : undefined}
          readerContent={<div ref={stageRef} className="epub-stage" />}
          previousAction={{ label: 'Previous page', onTrigger: goPreviousEpub }}
          nextAction={{ label: 'Next page', onTrigger: goNextEpub }}
        />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  if (book.format === 'pdf') {
    return (
      <div className="page-stack">
        <ReaderShell
          title={book.title}
          description={book.author || 'Unknown author'}
          backTo={backTo}
          badges={badges}
          sessionRows={sessionRows}
          readerSubtitle="PDF uses the shared reader route and keeps a page-based resume position."
          readerContent={
            <iframe
              className="document-frame pdf-stage"
              src={`${streamUrl}#page=${pdfPage}`}
              title={book.title}
              data-testid="pdf-reader-frame"
            />
          }
          previousAction={{
            label: 'Previous page',
            onTrigger: () => goToPdfPage(pdfPage - 1),
            disabled: pdfPage <= 1,
          }}
          nextAction={{
            label: 'Next page',
            onTrigger: () => goToPdfPage(pdfPage + 1),
            disabled: !!book.page_count && pdfPage >= book.page_count,
          }}
        />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="page-stack">
      <ReaderShell
        title={book.title}
        description={book.author || 'Unknown author'}
        backTo={backTo}
        badges={badges}
        sessionRows={sessionRows}
        readerSubtitle="TXT uses the shared reader route and persists a scroll-ratio-based resume position."
        readerLoadingCopy={readerLoading ? 'Loading text stream…' : undefined}
        readerContent={
          <div
            ref={txtStageRef}
            className="txt-stage"
            onScroll={handleTxtScroll}
            aria-label="TXT reader"
            data-testid="txt-reader-surface"
          >
            <pre className="txt-stage-content">{txtContent || 'No text content found.'}</pre>
          </div>
        }
      />
      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
