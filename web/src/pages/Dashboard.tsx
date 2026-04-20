import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Job, Library } from '../api/client';
import { EmptyState, PageHeader, Panel, StatCard, StatusBadge } from '../components/ui';
import { useAuthStore } from '../store/auth';

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function Dashboard() {
  const user = useAuthStore((state) => state.user);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const librariesResponse = await api.getLibraries();
        const jobsResponse = user?.role === 'admin' ? await api.getJobs() : [];
        if (!active) {
          return;
        }
        setLibraries(librariesResponse);
        setJobs(jobsResponse.slice(0, 5));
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
          ) : jobs.length === 0 ? (
            <EmptyState title="No jobs yet" description="Scan a library from Workbench to create the first tracked job." />
          ) : (
            <div className="stack-list">
              {jobs.map((job) => (
                <div key={job.id} className="list-row">
                  <div>
                    <h3>{job.type}</h3>
                    <p>{job.library_id || job.resource_id || 'No resource attached'}</p>
                  </div>
                  <div className="row-meta">
                    <StatusBadge tone={job.status === 'succeeded' ? 'success' : job.status === 'failed' ? 'danger' : job.status === 'running' ? 'warning' : 'info'}>
                      {job.status}
                    </StatusBadge>
                    <span>{formatDate(job.updated_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
