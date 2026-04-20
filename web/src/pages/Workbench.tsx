import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, api } from '../api/client';
import type { ImportPolicy, Job, Library, LibraryConflictErrorBody, LibraryDirectoryListing, LibrarySource, User } from '../api/client';
import { JobList, LibrarySourceList } from '../components/runtime';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';
import { describeLibraryPathConflict, findLibraryPathConflict, findSourceRootForPath } from '../library-paths';
import { useAuthStore } from '../store/auth';

const importPolicies: ImportPolicy[] = ['reference', 'copy', 'move', 'hardlink'];
const defaultForm = {
  name: '',
  type: 'book' as Library['type'],
  writable: false,
  importPolicy: 'reference' as ImportPolicy,
};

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
  const [editingLibraryId, setEditingLibraryId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState({
    ...defaultForm,
  });

  const currentRoot = useMemo(() => sources.find((source) => source.path === selectedRoot) || null, [selectedRoot, sources]);
  const editingLibrary = useMemo(
    () => libraries.find((library) => library.id === editingLibraryId) || null,
    [editingLibraryId, libraries],
  );
  const pathConflict = useMemo(
    () => findLibraryPathConflict(selectedPath, libraries, editingLibraryId),
    [editingLibraryId, libraries, selectedPath],
  );
  const pathConflictMessage = pathConflict ? describeLibraryPathConflict(selectedPath, pathConflict) : '';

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
    setFormError('');
    try {
      const listing = await api.getLibraryDirectories(path);
      setDirectoryListing(listing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to list directories');
    }
  }

  function handleMutationError(err: unknown, fallback: string): string {
    if (err instanceof ApiError && err.status === 409 && isLibraryConflictBody(err.body)) {
      return describeLibraryPathConflict(selectedPath, err.body.conflict);
    }

    return err instanceof Error ? err.message : fallback;
  }

  async function handleSubmitLibrary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPath) {
      setFormError('Select a mounted directory first');
      return;
    }
    if (pathConflict) {
      setFormError(pathConflictMessage);
      return;
    }

    setSubmitting(true);
    setError('');
    setFormError('');
    try {
      if (editingLibrary) {
        await api.updateLibrary(editingLibrary.id, {
          name: form.name.trim(),
          path: selectedPath,
          writable: form.writable,
          import_policy: form.importPolicy,
        });
      } else {
        await api.createLibrary({
          name: form.name.trim(),
          type: form.type,
          path: selectedPath,
          writable: form.writable,
          import_policy: form.importPolicy,
        });
      }
      setEditingLibraryId(null);
      setForm({ ...defaultForm });
      await loadData();
    } catch (err) {
      setFormError(handleMutationError(err, editingLibrary ? 'Failed to update library' : 'Failed to create library'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEditLibrary(library: Library) {
    setEditingLibraryId(library.id);
    setForm({
      name: library.name,
      type: library.type,
      writable: library.writable,
      importPolicy: library.import_policy,
    });
    setFormError('');
    setError('');

    const nextRoot = findSourceRootForPath(library.path, sources);
    setSelectedRoot(nextRoot);
    setSelectedPath(library.path);

    try {
      const listing = await api.getLibraryDirectories(library.path);
      setDirectoryListing(listing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to list directories');
    }
  }

  function handleCancelEdit() {
    setEditingLibraryId(null);
    setForm({ ...defaultForm });
    setFormError('');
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
          <LibrarySourceList
            sources={sources}
            selectedRoot={selectedRoot}
            onSelect={(path) => {
              void selectDirectory(path, path);
            }}
          />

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

        <Panel
          title={editingLibrary ? 'Edit library' : 'Register library'}
          subtitle={
            editingLibrary
              ? 'Update basic library config. Pick another mounted directory if you need to move the source path.'
              : 'Create a library from the currently selected mounted directory.'
          }
          action={editingLibrary ? <button type="button" className="button button-secondary button-compact" onClick={handleCancelEdit}>Cancel edit</button> : null}
        >
          <form className="form-grid" onSubmit={handleSubmitLibrary}>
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
                disabled={!!editingLibrary}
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
            {pathConflictMessage ? <p className="form-error">{pathConflictMessage}</p> : null}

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

            <button type="submit" className="button button-primary" disabled={submitting || !!pathConflict}>
              {submitting ? (editingLibrary ? 'Saving…' : 'Creating…') : (editingLibrary ? 'Save changes' : 'Create library')}
            </button>
            {formError ? <p className="form-error">{formError}</p> : null}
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
                    <StatusBadge tone={library.writable ? 'info' : 'neutral'}>{library.writable ? 'writable' : 'read-only'}</StatusBadge>
                    <StatusBadge tone="neutral">{library.import_policy}</StatusBadge>
                    <button type="button" className="button button-secondary button-compact" onClick={() => void handleEditLibrary(library)}>
                      Edit
                    </button>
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
          <JobList
            jobs={jobs}
            emptyTitle="No jobs yet"
            emptyDescription="Scan a library to create the first tracked job."
          />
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

function isLibraryConflictBody(body: unknown): body is LibraryConflictErrorBody {
  return !!body && typeof body === 'object' && 'conflict' in body && typeof body.conflict === 'object' && body.conflict !== null;
}
