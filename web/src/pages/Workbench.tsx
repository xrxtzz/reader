import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api/client';
import type { ImportPolicy, Job, Library, LibraryDirectoryListing, LibrarySource, User } from '../api/client';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';
import { useAuthStore } from '../store/auth';

const importPolicies: ImportPolicy[] = ['reference', 'copy', 'move', 'hardlink'];

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function Workbench() {
  const user = useAuthStore((state) => state.user);

  const [libraries, setLibraries] = useState<Library[]>([]);
  const [sources, setSources] = useState<LibrarySource[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [directoryListing, setDirectoryListing] = useState<LibraryDirectoryListing | null>(null);
  const [selectedRoot, setSelectedRoot] = useState('');
  const [selectedPath, setSelectedPath] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    type: 'book' as Library['type'],
    writable: false,
    importPolicy: 'reference' as ImportPolicy,
  });

  const currentRoot = useMemo(() => sources.find((source) => source.path === selectedRoot) || null, [selectedRoot, sources]);

  async function loadData() {
    setError('');
    try {
      const [librariesResponse, sourcesResponse, jobsResponse, usersResponse] = await Promise.all([
        api.getLibraries(),
        api.getLibrarySources(),
        api.getJobs(),
        api.getUsers(),
      ]);
      setLibraries(librariesResponse);
      setSources(sourcesResponse);
      setJobs(jobsResponse);
      setUsers(usersResponse);

      if (!selectedRoot && sourcesResponse.length > 0) {
        const firstRoot = sourcesResponse[0].path;
        setSelectedRoot(firstRoot);
        setSelectedPath(firstRoot);
        const listing = await api.getLibraryDirectories(firstRoot);
        setDirectoryListing(listing);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workbench');
    }
  }

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role]);

  async function selectDirectory(path: string, root = selectedRoot) {
    setSelectedRoot(root);
    setSelectedPath(path);
    try {
      const listing = await api.getLibraryDirectories(path);
      setDirectoryListing(listing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to list directories');
    }
  }

  async function handleCreateLibrary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPath) {
      setError('Select a mounted directory first');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await api.createLibrary({
        name: form.name.trim(),
        type: form.type,
        path: selectedPath,
        writable: form.writable,
        import_policy: form.importPolicy,
      });
      setForm({
        name: '',
        type: 'book',
        writable: false,
        importPolicy: 'reference',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create library');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteLibrary(library: Library) {
    if (!window.confirm(`Delete library "${library.name}"?`)) {
      return;
    }

    try {
      await api.deleteLibrary(library.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete library');
    }
  }

  async function handleScan(library: Library) {
    try {
      await api.scanLibrary(library.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start scan');
    }
  }

  if (user?.role !== 'admin') {
    return (
      <div className="page-stack">
        <EmptyState title="Admin only" description="Workbench is reserved for administrators because it surfaces mounted paths, jobs, and runtime controls." />
      </div>
    );
  }

  const canGoUp =
    !!directoryListing &&
    !!currentRoot &&
    directoryListing.path !== currentRoot.path &&
    directoryListing.path.startsWith(currentRoot.path);

  const parentDirectory =
    canGoUp && directoryListing
      ? directoryListing.path.slice(0, directoryListing.path.lastIndexOf('/')) || currentRoot?.path || ''
      : '';

  return (
    <div className="page-stack">
      <PageHeader
        title="Workbench"
        description="Mounted roots, library registration, users, and jobs live here while the old admin UI is retired."
      />

      <div className="metrics-grid">
        <div className="stat-card"><p className="stat-label">Mounted roots</p><p className="stat-value">{sources.length}</p><p className="stat-meta">Container-visible roots configured at runtime</p></div>
        <div className="stat-card"><p className="stat-label">Libraries</p><p className="stat-value">{libraries.length}</p><p className="stat-meta">Registered content libraries</p></div>
        <div className="stat-card"><p className="stat-label">Jobs</p><p className="stat-value">{jobs.length}</p><p className="stat-meta">Tracked background tasks</p></div>
        <div className="stat-card"><p className="stat-label">Users</p><p className="stat-value">{users.length}</p><p className="stat-meta">Accounts on this instance</p></div>
      </div>

      <div className="two-column-grid two-column-grid-wide">
        <Panel title="Mounted sources" subtitle="The app only accepts library paths that live under configured media roots.">
          <div className="source-grid">
            {sources.map((source) => (
              <button
                type="button"
                key={source.path}
                className={`source-card${selectedRoot === source.path ? ' is-active' : ''}`}
                onClick={() => void selectDirectory(source.path, source.path)}
              >
                <div>
                  <h3>{source.path}</h3>
                  <p>{source.exists ? 'Available inside container/runtime' : 'Configured but not currently reachable'}</p>
                </div>
                <StatusBadge tone={source.exists ? 'success' : 'danger'}>
                  {source.exists ? 'mounted' : 'missing'}
                </StatusBadge>
              </button>
            ))}
          </div>

          <div className="directory-toolbar">
            <button
              type="button"
              className="button button-secondary button-compact"
              disabled={!canGoUp || !parentDirectory}
              onClick={() => parentDirectory ? void selectDirectory(parentDirectory, selectedRoot) : undefined}
            >
              Up one level
            </button>
            <button
              type="button"
              className="button button-primary button-compact"
              disabled={!directoryListing}
              onClick={() => directoryListing ? setSelectedPath(directoryListing.path) : undefined}
            >
              Use current directory
            </button>
          </div>

          <div className="directory-browser">
            <div className="directory-current">
              <span>Current</span>
              <strong>{directoryListing?.path || 'Select a mounted root'}</strong>
            </div>
            {directoryListing?.directories.length ? (
              <div className="stack-list">
                {directoryListing.directories.map((directory) => (
                  <button
                    key={directory.path}
                    type="button"
                    className={`list-row interactive-row directory-row${selectedPath === directory.path ? ' is-selected' : ''}`}
                    onClick={() => void selectDirectory(directory.path, selectedRoot)}
                  >
                    <div>
                      <h3>{directory.name}</h3>
                      <p>{directory.path}</p>
                    </div>
                    {selectedPath === directory.path ? <StatusBadge tone="info">selected</StatusBadge> : null}
                  </button>
                ))}
              </div>
            ) : (
              <div className="mini-empty">No child directories at this level.</div>
            )}
          </div>
        </Panel>

        <Panel title="Register library" subtitle="Create a library from the currently selected mounted directory.">
          <form className="form-grid" onSubmit={handleCreateLibrary}>
            <label className="field">
              <span className="field-label">Library name</span>
              <input
                className="text-input"
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                placeholder="Books / Manga / Papers"
                required
              />
            </label>

            <label className="field">
              <span className="field-label">Content type</span>
              <select
                className="select-input"
                value={form.type}
                onChange={(event) => setForm((current) => ({ ...current, type: event.target.value as Library['type'] }))}
              >
                <option value="book">Books</option>
                <option value="manga">Manga</option>
                <option value="paper">Papers</option>
              </select>
            </label>

            <label className="field field-full">
              <span className="field-label">Selected path</span>
              <input className="text-input" value={selectedPath} readOnly />
            </label>

            <label className="field">
              <span className="field-label">Import policy</span>
              <select
                className="select-input"
                value={form.importPolicy}
                onChange={(event) => setForm((current) => ({ ...current, importPolicy: event.target.value as ImportPolicy }))}
              >
                {importPolicies.map((policy) => (
                  <option key={policy} value={policy}>{policy}</option>
                ))}
              </select>
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.writable}
                onChange={(event) => setForm((current) => ({ ...current, writable: event.target.checked }))}
              />
              <span>Library path is writable for server-side file operations.</span>
            </label>

            <button type="submit" className="button button-primary" disabled={submitting}>
              {submitting ? 'Creating…' : 'Create library'}
            </button>
          </form>
        </Panel>
      </div>

      <div className="two-column-grid two-column-grid-wide">
        <Panel title="Libraries" subtitle="The rebuilt admin baseline focuses on scan, delete, and source context first.">
          {libraries.length === 0 ? (
            <EmptyState title="No libraries yet" description="Pick a mounted directory and register your first library." />
          ) : (
            <div className="stack-list">
              {libraries.map((library) => (
                <div key={library.id} className="list-row">
                  <div>
                    <h3>{library.name}</h3>
                    <p>{library.path}</p>
                  </div>
                  <div className="row-meta row-actions">
                    <StatusBadge tone="neutral">{library.type}</StatusBadge>
                    <button type="button" className="button button-secondary button-compact" onClick={() => void handleScan(library)}>
                      Scan
                    </button>
                    <button type="button" className="button button-danger button-compact" onClick={() => void handleDeleteLibrary(library)}>
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Jobs" subtitle="Background work should stay visible even in the minimal web rebuild.">
          {jobs.length === 0 ? (
            <EmptyState title="No jobs yet" description="Scan a library to create the first tracked job." />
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
      </div>

      <Panel title="Users" subtitle="User management actions will be rebuilt later; this baseline keeps account visibility in the workbench.">
        {users.length === 0 ? (
          <EmptyState title="No users found" description="User records are empty on this instance." />
        ) : (
          <div className="stack-list">
            {users.map((entry) => (
              <div key={entry.id} className="list-row">
                <div>
                  <h3>{entry.username}</h3>
                  <p>{entry.email || 'No email set'}</p>
                </div>
                <div className="row-meta">
                  <StatusBadge tone={entry.role === 'admin' ? 'info' : 'neutral'}>{entry.role}</StatusBadge>
                  <span>{formatDate(entry.created_at)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
