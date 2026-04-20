import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, bookReadPath } from '../api/client';
import type { Book, Job, Library, ReadingProgress } from '../api/client';
import { JobList } from '../components/runtime';
import { EmptyState, PageHeader, Panel, StatCard, StatusBadge } from '../components/ui';
import {
  formatContinueReadingMeta,
  hasSavedReadingState,
  isBookFinished,
  isSupportedBookReaderFormat,
} from '../components/readers/book-reader';
import { useAuthStore } from '../store/auth';

interface ContinueReadingEntry {
  book: Book;
  progress: ReadingProgress;
}

export default function Dashboard() {
  const user = useAuthStore((state) => state.user);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [continueReading, setContinueReading] = useState<ContinueReadingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const [librariesResponse, jobsResponse, recentBooksResponse] = await Promise.all([
          api.getLibraries(),
          user?.role === 'admin' ? api.getJobs() : Promise.resolve([]),
          api.getBooks({ limit: 12 }),
        ]);
        const recentBooks = recentBooksResponse.data;
        const progressMap = recentBooks.length > 0 ? await api.getBatchProgress('book', recentBooks.map((book) => book.id)) : {};
        const continueEntries = recentBooks
          .map((book) => ({
            book,
            progress: progressMap[book.id],
          }))
          .filter(
            (entry): entry is ContinueReadingEntry =>
              isSupportedBookReaderFormat(entry.book.format) &&
              !!entry.progress &&
              hasSavedReadingState(entry.progress) &&
              !isBookFinished(entry.progress),
          )
          .slice(0, 4);
        if (!active) {
          return;
        }
        setLibraries(librariesResponse);
        setJobs(jobsResponse.slice(0, 5));
        setContinueReading(continueEntries);
      } catch (err) {
        if (!active) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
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
  }, [user?.role]);

  const books = libraries.filter((library) => library.type === 'book').length;
  const manga = libraries.filter((library) => library.type === 'manga').length;
  const papers = libraries.filter((library) => library.type === 'paper').length;

  return (
    <div className="page-stack">
      <PageHeader
        title="Dashboard"
        description="A quieter baseline for the web client: orient quickly, jump into collections, and keep runtime work visible."
        actions={
          <Link to="/collections" className="button button-primary">
            Browse collections
          </Link>
        }
      />

      <div className="metrics-grid">
        <StatCard label="Libraries" value={libraries.length} meta="Mounted and registered collections" />
        <StatCard label="Book libraries" value={books} meta="EPUB, PDF, TXT, and similar book roots" />
        <StatCard label="Manga libraries" value={manga} meta="Series-based visual collections" />
        <StatCard label="Paper libraries" value={papers} meta="Reference and academic materials" />
      </div>

      <div className="two-column-grid">
        <Panel
          title="Continue reading"
          subtitle="Resume EPUB, PDF, and TXT sessions from the dashboard while the shared reader route is still taking shape."
        >
          {loading ? (
            <p className="muted-copy">Loading reading sessions…</p>
          ) : continueReading.length === 0 ? (
            <EmptyState
              title="No active reading sessions"
              description="Open an EPUB, PDF, or TXT book from its detail page to create the first resumable reading session."
            />
          ) : (
            <div className="stack-list">
              {continueReading.map((entry) => (
                <Link
                  key={entry.book.id}
                  className="list-row interactive-row"
                  to={bookReadPath(entry.book.id)}
                  aria-label={`Continue ${entry.book.title}`}
                >
                  <div>
                    <h3>{entry.book.title}</h3>
                    <p>{entry.book.author || 'Unknown author'}</p>
                  </div>
                  <div className="row-meta">
                    <StatusBadge tone="info">{formatContinueReadingMeta(entry.book, entry.progress)}</StatusBadge>
                    <span>{entry.book.format.toUpperCase()}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          title="Start points"
          subtitle="Keep the top-level product paths obvious while the richer detail and reader flows are rebuilt."
        >
          <div className="action-grid">
            <Link className="feature-link" to="/collections">
              <h3>Collections</h3>
              <p>Browse book, manga, and paper libraries through one shell.</p>
            </Link>
            <Link className="feature-link" to="/search">
              <h3>Search</h3>
              <p>Run cross-library search and jump into the new detail surfaces.</p>
            </Link>
            {user?.role === 'admin' ? (
              <Link className="feature-link" to="/workbench">
                <h3>Workbench</h3>
                <p>Inspect mounts, manage libraries, and observe background jobs.</p>
              </Link>
            ) : null}
          </div>
        </Panel>
      </div>

      <div className="two-column-grid">
        <Panel title="Recent libraries" subtitle="Current collection roots registered on this instance.">
          {loading ? (
            <p className="muted-copy">Loading libraries…</p>
          ) : libraries.length === 0 ? (
            <EmptyState
              title="No libraries yet"
              description="Open Workbench to register a mounted path as a library source."
              action={user?.role === 'admin' ? <Link className="button button-secondary" to="/workbench">Open Workbench</Link> : null}
            />
          ) : (
            <div className="stack-list">
              {libraries.slice(0, 6).map((library) => (
                <Link key={library.id} className="list-row interactive-row" to={`/libraries/${library.id}`}>
                  <div>
                    <h3>{library.name}</h3>
                    <p>{library.path}</p>
                  </div>
                  <StatusBadge tone="neutral">{library.type}</StatusBadge>
                </Link>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {user?.role === 'admin' ? (
        <Panel title="Latest jobs" subtitle="Keep background work visible instead of burying it behind button clicks.">
          {loading ? (
            <p className="muted-copy">Loading jobs…</p>
          ) : (
            <JobList
              jobs={jobs}
              emptyTitle="No jobs yet"
              emptyDescription="Scan a library from Workbench to create the first tracked job."
            />
          )}
        </Panel>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
