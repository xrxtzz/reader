import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, Library, MangaSeries, Paper } from '../api/client';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';
import { useAuthStore } from '../store/auth';

type LibraryItems =
  | { kind: 'book'; books: Book[]; total: number }
  | { kind: 'manga'; manga: MangaSeries[] }
  | { kind: 'paper'; papers: Paper[] };

function fileSize(bytes: number) {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export default function LibraryView() {
  const { libraryId } = useParams<{ libraryId: string }>();
  const user = useAuthStore((state) => state.user);
  const [library, setLibrary] = useState<Library | null>(null);
  const [items, setItems] = useState<LibraryItems | null>(null);
  const [draftQuery, setDraftQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  async function load(targetQuery = submittedQuery) {
    if (!libraryId) {
      return;
    }

    setLoading(true);
    setError('');

    try {
      const detail = await api.getLibrary(libraryId);
      setLibrary(detail);

      if (detail.type === 'book') {
        const response = await api.getBooks({ library: detail.id, limit: 36, search: targetQuery });
        setItems({ kind: 'book', books: response.data, total: response.total });
      } else if (detail.type === 'manga') {
        const response = await api.getMangaList({ library: detail.id, search: targetQuery });
        setItems({ kind: 'manga', manga: response });
      } else {
        const response = await api.getPapers({ library: detail.id, search: targetQuery });
        setItems({ kind: 'paper', papers: response });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load library');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedQuery(draftQuery.trim());
    await load(draftQuery.trim());
  }

  async function handleScan() {
    if (!libraryId) {
      return;
    }

    setScanning(true);
    try {
      await api.scanLibrary(libraryId);
      await load(submittedQuery);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start scan');
    } finally {
      setScanning(false);
    }
  }

  const itemCount = useMemo(() => {
    if (!items) return 0;
    if (items.kind === 'book') return items.total;
    if (items.kind === 'manga') return items.manga.length;
    return items.papers.length;
  }, [items]);

  return (
    <div className="page-stack">
      <PageHeader
        title={library?.name || 'Library'}
        description={library ? library.path : 'Loading library metadata…'}
        actions={
          user?.role === 'admin' ? (
            <button type="button" className="button button-secondary" onClick={handleScan} disabled={scanning}>
              {scanning ? 'Starting scan…' : 'Scan library'}
            </button>
          ) : null
        }
      />

      <Panel
        title="Library context"
        subtitle="The new baseline keeps the browse surface stable while richer detail and reading affordances are rebuilt."
        action={
          <form className="toolbar-form" onSubmit={handleSubmit}>
            <input
              className="text-input toolbar-input"
              placeholder={`Search inside this ${library?.type || 'library'}`}
              value={draftQuery}
              onChange={(event) => setDraftQuery(event.target.value)}
            />
            <button type="submit" className="button button-primary">
              Apply
            </button>
          </form>
        }
      >
        <div className="context-grid">
          <div className="context-pill-row">
            {library ? <StatusBadge tone="neutral">{library.type}</StatusBadge> : null}
            {library ? <StatusBadge tone={library.writable ? 'info' : 'neutral'}>{library.writable ? 'writable' : 'read-only'}</StatusBadge> : null}
            {library ? <StatusBadge tone="neutral">{library.import_policy}</StatusBadge> : null}
          </div>
          <p className="muted-copy">{itemCount} items currently visible in this baseline browse surface.</p>
        </div>
      </Panel>

      <Panel title="Contents" subtitle="Browse objects first. Open detail pages for file actions, lightweight previews, and chapter/page views.">
        {loading ? (
          <p className="muted-copy">Loading content…</p>
        ) : !items || itemCount === 0 ? (
          <EmptyState
            title="No items in this view"
            description="Run a scan, adjust the query, or confirm that this mounted path contains supported content."
          />
        ) : items.kind === 'book' ? (
          <div className="book-grid">
            {items.books.map((book) => (
              <Link key={book.id} className="book-card" to={`/books/${book.id}`}>
                <div className="cover-frame">
                  {book.cover_url ? <img src={authUrl(book.cover_url)} alt={book.title} /> : <div className="cover-fallback">{book.format.toUpperCase()}</div>}
                </div>
                <div className="card-copy">
                  <h3>{book.title}</h3>
                  <p>{book.author || 'Unknown author'}</p>
                  <span>{book.format.toUpperCase()} · {fileSize(book.file_size)}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : items.kind === 'manga' ? (
          <div className="book-grid">
            {items.manga.map((series) => (
              <Link key={series.id} className="book-card" to={`/manga/${series.id}`}>
                <div className="cover-frame">
                  {series.cover_url ? <img src={authUrl(series.cover_url)} alt={series.title} /> : <div className="cover-fallback">Manga</div>}
                </div>
                <div className="card-copy">
                  <h3>{series.title}</h3>
                  <p>{series.author || series.artist || 'Unknown creators'}</p>
                  <span>{series.chapter_count} chapters</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="stack-list">
            {items.papers.map((paper) => (
              <Link key={paper.id} className="list-row interactive-row" to={`/papers/${paper.id}`}>
                <div>
                  <h3>{paper.title}</h3>
                  <p>{paper.authors?.map((author) => author.name).join(', ') || 'Unknown authors'}</p>
                </div>
                <div className="row-meta">
                  {paper.year ? <span>{paper.year}</span> : null}
                  {paper.venue ? <StatusBadge tone="neutral">{paper.venue}</StatusBadge> : null}
                </div>
              </Link>
            ))}
          </div>
        )}
      </Panel>

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
