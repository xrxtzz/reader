import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl, bookReadPath } from '../api/client';
import type { Book, ReadingProgress } from '../api/client';
import { ContentMetadataPanel } from '../components/ContentMetadataPanel';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';
import {
  formatContinueReadingMeta,
  formatReaderActionLabel,
  hasSavedReadingState,
  isSupportedBookReaderFormat,
} from '../components/readers/book-reader';

function fileSize(bytes: number) {
  if (!bytes) return 'Unknown size';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export default function BookDetail() {
  const { bookId } = useParams<{ bookId: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [loading, setLoading] = useState(true);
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
        const response = await api.getBook(bookId);
        if (active) {
          setBook(response);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load book');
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

    async function loadProgress() {
      if (!bookId || !book || !isSupportedBookReaderFormat(book.format)) {
        if (active) {
          setProgress(null);
        }
        return;
      }

      try {
        const response = await api.getProgress('book', bookId);
        if (active) {
          setProgress(response);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load reading progress');
        }
      }
    }

    void loadProgress();
    return () => {
      active = false;
    };
  }, [book, bookId]);

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">Loading book…</p></div>;
  }

  if (!book || !bookId) {
    return (
      <div className="page-stack">
        <EmptyState title="Book not found" description="The requested item may have been removed or the library may need a new scan." />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  const streamUrl = authUrl(`/api/v1/books/${bookId}/stream`);
  const fileUrl = authUrl(`/api/v1/books/${bookId}/file`);
  const supportsReader = isSupportedBookReaderFormat(book.format);
  const canEmbed = book.format === 'pdf' || book.format === 'txt';
  const readerActionLabel = formatReaderActionLabel(book, progress);
  const resumeLabel = progress && hasSavedReadingState(progress) ? formatContinueReadingMeta(book, progress) : '';
  const previewSubtitle = canEmbed
    ? 'Supported books open through the shared reader route, and PDF or TXT files can still be previewed inline.'
    : 'Open EPUB, PDF, or TXT from the shared reader route so resume state stays consistent across formats.';

  return (
    <div className="page-stack">
      <PageHeader
        title={book.title}
        description={book.author || 'Unknown author'}
        actions={
          <div className="inline-actions">
            {supportsReader ? (
              <Link className="button button-primary" to={bookReadPath(bookId)}>
                {readerActionLabel}
              </Link>
            ) : (
              <a className="button button-primary" href={streamUrl} target="_blank" rel="noreferrer">
                Open stream
              </a>
            )}
            <a className="button button-secondary" href={fileUrl}>
              Download file
            </a>
          </div>
        }
      />

      <div className="detail-grid">
        <Panel title="Summary" subtitle="A lightweight detail surface now routes supported books through the shared reader entrypoint.">
          <div className="detail-hero">
            <div className="detail-cover">
              {book.cover_url ? <img src={authUrl(book.cover_url)} alt={book.title} /> : <div className="cover-fallback">{book.format.toUpperCase()}</div>}
            </div>
            <div className="detail-copy">
              <div className="context-pill-row">
                <StatusBadge tone="neutral">{book.format.toUpperCase()}</StatusBadge>
                {book.publisher ? <StatusBadge tone="neutral">{book.publisher}</StatusBadge> : null}
                {resumeLabel ? <StatusBadge tone="info">{resumeLabel}</StatusBadge> : null}
              </div>
              <p className="detail-text">{book.description || 'No description captured yet for this title.'}</p>
              <dl className="detail-list">
                <div><dt>Size</dt><dd>{fileSize(book.file_size)}</dd></div>
                <div><dt>Pages</dt><dd>{book.page_count || 'Unknown'}</dd></div>
                <div><dt>ISBN</dt><dd>{book.isbn || 'Not set'}</dd></div>
                <div><dt>Library</dt><dd><Link to={`/libraries/${book.library_id}`}>Open library</Link></dd></div>
                {supportsReader ? (
                  <div>
                    <dt>Resume</dt>
                    <dd>
                      <Link to={bookReadPath(bookId)}>{readerActionLabel}</Link>
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </div>
        </Panel>

        <Panel title="Preview" subtitle={previewSubtitle}>
          {canEmbed ? (
            <iframe className="document-frame" src={streamUrl} title={book.title} />
          ) : (
            <EmptyState
              title="Shared reader route"
              description="Open EPUB, PDF, or TXT in the dedicated reader route to continue reading and keep resume state aligned across formats."
              action={
                <Link className="button button-primary" to={bookReadPath(bookId)}>
                  {readerActionLabel}
                </Link>
              }
            />
          )}
        </Panel>
      </div>

      <ContentMetadataPanel
        metadataSource={book.metadata_source}
        resourceId={bookId}
        onRefresh={() => api.refreshBookMetadata(bookId)}
      />

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
