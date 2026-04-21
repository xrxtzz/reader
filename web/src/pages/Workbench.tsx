import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, api } from '../api/client';
import type { ImportPolicy, Job, Library, LibraryConflictErrorBody, LibraryDirectoryListing, LibrarySource, QuarantineEntry, ScanMode, User } from '../api/client';
import { JobList, LibrarySourceList, QuarantineList } from '../components/runtime';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';
import { describeLibraryPathConflict, findLibraryPathConflict, findSourceRootForPath } from '../library-paths';
import { useAuthStore } from '../store/auth';

const importPolicies: ImportPolicy[] = ['reference', 'copy', 'move', 'hardlink'];
const scanModes: ScanMode[] = ['auto', 'manual'];
const defaultForm = {
  name: '',
  type: 'book' as Library['type'],
  scanMode: 'auto' as ScanMode,
  writable: false,
  importPolicy: 'reference' as ImportPolicy,
};

function isSupportedImportCandidate(libraryType: Library['type'], path: string, isDirectory: boolean) {
  const lowerPath = path.toLowerCase();

  switch (libraryType) {
    case 'book':
      return !isDirectory && ['.epub', '.pdf', '.mobi', '.txt'].some((ext) => lowerPath.endsWith(ext));
    case 'paper':
      return !isDirectory && lowerPath.endsWith('.pdf');
    case 'manga':
      return isDirectory || lowerPath.endsWith('.zip') || lowerPath.endsWith('.cbz');
    default:
      return false;
  }
}

function uploadAcceptValue(libraryType?: Library['type']) {
  switch (libraryType) {
    case 'book':
      return '.epub,.pdf,.mobi,.txt';
    case 'paper':
      return '.pdf';
    case 'manga':
      return '.zip,.cbz';
    default:
      return '';
  }
}

function formatFileSize(size: number) {
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  if (size < 1024 * 1024 * 1024) {
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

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
  const [quarantineEntries, setQuarantineEntries] = useState<QuarantineEntry[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [directoryListing, setDirectoryListing] = useState<LibraryDirectoryListing | null>(null);
  const [selectedRoot, setSelectedRoot] = useState('');
  const [selectedPath, setSelectedPath] = useState('');
  const [selectedImportLibraryId, setSelectedImportLibraryId] = useState('');
  const [selectedUploadLibraryId, setSelectedUploadLibraryId] = useState('');
  const [editingLibraryId, setEditingLibraryId] = useState<string | null>(null);
  const [importingPath, setImportingPath] = useState('');
  const [selectedUploadFile, setSelectedUploadFile] = useState<File | null>(null);
  const [uploadInputKey, setUploadInputKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState('');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [importError, setImportError] = useState('');
  const [importMessage, setImportMessage] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  const [jobMessage, setJobMessage] = useState('');
  const [form, setForm] = useState({
    ...defaultForm,
  });

  const currentRoot = useMemo(() => sources.find((source) => source.path === selectedRoot) || null, [selectedRoot, sources]);
  const editingLibrary = useMemo(
    () => libraries.find((library) => library.id === editingLibraryId) || null,
    [editingLibraryId, libraries],
  );
  const selectedImportLibrary = useMemo(
    () => libraries.find((library) => library.id === selectedImportLibraryId) || null,
    [libraries, selectedImportLibraryId],
  );
  const uploadEligibleLibraries = useMemo(
    () => libraries.filter((library) => library.writable && library.import_policy !== 'reference'),
    [libraries],
  );
  const selectedUploadLibrary = useMemo(
    () => uploadEligibleLibraries.find((library) => library.id === selectedUploadLibraryId) || null,
    [selectedUploadLibraryId, uploadEligibleLibraries],
  );
  const pathConflict = useMemo(
    () => findLibraryPathConflict(selectedPath, libraries, editingLibraryId),
    [editingLibraryId, libraries, selectedPath],
  );
  const pathConflictMessage = pathConflict ? describeLibraryPathConflict(selectedPath, pathConflict) : '';

  async function loadData() {
    setError('');
    try {
      const [librariesResponse, sourcesResponse, jobsResponse, quarantineResponse, usersResponse] = await Promise.all([
        api.getLibraries(),
        api.getLibrarySources(),
        api.getJobs(),
        api.getQuarantineEntries(),
        api.getUsers(),
      ]);
      setLibraries(librariesResponse);
      setSources(sourcesResponse);
      setJobs(jobsResponse);
      setQuarantineEntries(quarantineResponse);
      setUsers(usersResponse);
      if (!selectedImportLibraryId || !librariesResponse.some((library) => library.id === selectedImportLibraryId)) {
        setSelectedImportLibraryId(librariesResponse[0]?.id || '');
      }
      const uploadTargets = librariesResponse.filter((library) => library.writable && library.import_policy !== 'reference');
      if (!selectedUploadLibraryId || !uploadTargets.some((library) => library.id === selectedUploadLibraryId)) {
        setSelectedUploadLibraryId(uploadTargets[0]?.id || '');
      }

      const fallbackRoot = sourcesResponse[0]?.path || '';
      const nextRoot =
        selectedRoot && sourcesResponse.some((source) => source.path === selectedRoot)
          ? selectedRoot
          : fallbackRoot;
      const nextPath = selectedPath && nextRoot && selectedPath.startsWith(nextRoot) ? selectedPath : nextRoot;

      setSelectedRoot(nextRoot);
      setSelectedPath(nextPath);

      if (nextPath) {
        const listing = await api.getLibraryDirectories(nextPath);
        setDirectoryListing(listing);
      } else {
        setDirectoryListing(null);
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
          scan_mode: form.scanMode,
          writable: form.writable,
          import_policy: form.importPolicy,
        });
      } else {
        await api.createLibrary({
          name: form.name.trim(),
          type: form.type,
          path: selectedPath,
          scan_mode: form.scanMode,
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
      scanMode: library.scan_mode,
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

  async function handleImport(library: Library, sourcePath: string) {
    setImportingPath(sourcePath);
    setImportError('');
    setImportMessage('');
    try {
      const ack = await api.importLibrary(library.id, {
        source_path: sourcePath,
      });
      setImportMessage(`Queued import for ${sourcePath.split('/').pop() || sourcePath} (${ack.job_id || 'job pending'}).`);
      await loadData();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to queue import');
    } finally {
      setImportingPath('');
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUploadLibrary) {
      setUploadError('Select a writable library with copy, move, or hardlink import policy first');
      return;
    }
    if (!selectedUploadFile) {
      setUploadError('Pick a file to upload');
      return;
    }
    if (!isSupportedImportCandidate(selectedUploadLibrary.type, selectedUploadFile.name, false)) {
      setUploadError('Selected file does not match the target library type');
      return;
    }

    setUploading(true);
    setUploadError('');
    setUploadMessage('');
    try {
      const ack = await api.uploadLibrary(selectedUploadLibrary.id, selectedUploadFile);
      setUploadMessage(`Queued upload for ${selectedUploadFile.name} (${ack.job_id || ack.upload_id}).`);
      setSelectedUploadFile(null);
      setUploadInputKey((current) => current + 1);
      await loadData();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to upload file');
    } finally {
      setUploading(false);
    }
  }

  async function handleRetryJob(jobId: string, jobType: string) {
    setRetryingJobId(jobId);
    setJobMessage('');
    setError('');
    try {
      const ack = await api.retryJob(jobId);
      setJobMessage(`Queued retry for ${jobType} (${ack.job_id || 'job pending'}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retry job');
    } finally {
      setRetryingJobId('');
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
  const importDirectoryCandidates = selectedImportLibrary
    ? directoryListing?.directories.filter((entry) => isSupportedImportCandidate(selectedImportLibrary.type, entry.path, true)) || []
    : [];
  const importFileCandidates = selectedImportLibrary
    ? directoryListing?.files.filter((entry) => isSupportedImportCandidate(selectedImportLibrary.type, entry.path, false)) || []
    : [];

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
        <div className="stat-card"><p className="stat-label">Quarantine</p><p className="stat-value">{quarantineEntries.filter((entry) => entry.exists).length}</p><p className="stat-meta">Entries still present under the runtime quarantine root</p></div>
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

            {directoryListing?.files.length ? (
              <div className="stack-list">
                {directoryListing.files.map((file) => (
                  <div key={file.path} className="list-row">
                    <div>
                      <h3>{file.name}</h3>
                      <p>{file.path}</p>
                    </div>
                    <div className="row-meta">
                      <span>{formatFileSize(file.size)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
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
              <span className="field-label">Scan mode</span>
              <select
                className="select-input"
                value={form.scanMode}
                onChange={(event) => setForm((current) => ({ ...current, scanMode: event.target.value as ScanMode }))}
              >
                {scanModes.map((mode) => (
                  <option key={mode} value={mode}>{mode}</option>
                ))}
              </select>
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

            <button type="submit" className="button button-primary" disabled={submitting || !!pathConflict}>
              {submitting ? (editingLibrary ? 'Saving…' : 'Creating…') : (editingLibrary ? 'Save changes' : 'Create library')}
            </button>
            {formError ? <p className="form-error">{formError}</p> : null}
          </form>
        </Panel>
      </div>

      <Panel
        title="Manual import"
        subtitle="Pick a writable library, then import a file or manga series directory from the current mounted path. Use this when the source already exists on the server."
      >
        {libraries.length === 0 ? (
          <EmptyState title="No libraries available" description="Register a target library before importing content." />
        ) : (
          <div className="form-grid">
            <label className="field field-full">
              <span className="field-label">Import target library</span>
              <select
                className="select-input"
                value={selectedImportLibraryId}
                onChange={(event) => {
                  setSelectedImportLibraryId(event.target.value);
                  setImportError('');
                  setImportMessage('');
                }}
              >
                {libraries.map((library) => (
                  <option key={library.id} value={library.id}>
                    {library.name} · {library.type} · {library.import_policy}
                  </option>
                ))}
              </select>
            </label>

            {selectedImportLibrary ? (
              <div className="field field-full">
                <span className="field-label">Current target</span>
                <p className="muted-copy">
                  {selectedImportLibrary.path} · {selectedImportLibrary.writable ? 'writable' : 'read-only'} · {selectedImportLibrary.import_policy}
                </p>
              </div>
            ) : null}

            {selectedImportLibrary && importDirectoryCandidates.length === 0 && importFileCandidates.length === 0 ? (
              <EmptyState
                title="No import candidates here"
                description="Browse to another mounted directory, or pick a different library type if the current files do not match."
              />
            ) : (
              <div className="stack-list">
                {importDirectoryCandidates.map((entry) => (
                  <div key={entry.path} className="list-row">
                    <div>
                      <h3>{entry.name}</h3>
                      <p>{entry.path}</p>
                    </div>
                    <div className="row-meta row-actions">
                      <StatusBadge tone="neutral">directory</StatusBadge>
                      <button
                        type="button"
                        className="button button-secondary button-compact"
                        onClick={() => void selectDirectory(entry.path, selectedRoot)}
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        className="button button-primary button-compact"
                        disabled={importingPath === entry.path}
                        onClick={() => selectedImportLibrary ? void handleImport(selectedImportLibrary, entry.path) : undefined}
                      >
                        {importingPath === entry.path ? 'Importing…' : `Import ${entry.name}`}
                      </button>
                    </div>
                  </div>
                ))}
                {importFileCandidates.map((entry) => (
                  <div key={entry.path} className="list-row">
                    <div>
                      <h3>{entry.name}</h3>
                      <p>{entry.path}</p>
                    </div>
                    <div className="row-meta row-actions">
                      <span>{formatFileSize(entry.size)}</span>
                      <button
                        type="button"
                        className="button button-primary button-compact"
                        disabled={importingPath === entry.path}
                        onClick={() => selectedImportLibrary ? void handleImport(selectedImportLibrary, entry.path) : undefined}
                      >
                        {importingPath === entry.path ? 'Importing…' : `Import ${entry.name}`}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {importMessage ? <p className="muted-copy">{importMessage}</p> : null}
            {importError ? <p className="form-error">{importError}</p> : null}
          </div>
        )}
      </Panel>

      <Panel
        title="Upload"
        subtitle="Upload a single file into staging, then publish it into a writable target library through the shared job flow."
      >
        {uploadEligibleLibraries.length === 0 ? (
          <EmptyState
            title="No upload targets yet"
            description="Create a writable library with copy, move, or hardlink import policy before using upload."
          />
        ) : (
          <form className="form-grid" onSubmit={handleUpload}>
            <label className="field field-full">
              <span className="field-label">Upload target library</span>
              <select
                className="select-input"
                value={selectedUploadLibraryId}
                onChange={(event) => {
                  setSelectedUploadLibraryId(event.target.value);
                  setUploadError('');
                  setUploadMessage('');
                }}
              >
                {uploadEligibleLibraries.map((library) => (
                  <option key={library.id} value={library.id}>
                    {library.name} · {library.type} · {library.import_policy}
                  </option>
                ))}
              </select>
            </label>

            {selectedUploadLibrary ? (
              <div className="field field-full">
                <span className="field-label">Current upload target</span>
                <p className="muted-copy">
                  {selectedUploadLibrary.path} · {selectedUploadLibrary.import_policy} · accepts {uploadAcceptValue(selectedUploadLibrary.type)}
                </p>
              </div>
            ) : null}

            <label className="field field-full">
              <span className="field-label">Upload file</span>
              <input
                key={uploadInputKey}
                className="text-input"
                type="file"
                accept={uploadAcceptValue(selectedUploadLibrary?.type)}
                onChange={(event) => {
                  setSelectedUploadFile(event.target.files?.[0] || null);
                  setUploadError('');
                  setUploadMessage('');
                }}
              />
            </label>

            {selectedUploadFile ? (
              <p className="muted-copy">
                Ready to stage {selectedUploadFile.name} ({formatFileSize(selectedUploadFile.size)}).
              </p>
            ) : null}

            <button type="submit" className="button button-primary" disabled={uploading || !selectedUploadLibrary}>
              {uploading ? 'Uploading…' : 'Upload file'}
            </button>
            {uploadMessage ? <p className="muted-copy">{uploadMessage}</p> : null}
            {uploadError ? <p className="form-error">{uploadError}</p> : null}
          </form>
        )}
      </Panel>

      <div className="two-column-grid two-column-grid-wide">
        <Panel title="Libraries" subtitle="The rebuilt admin baseline now covers registration, scan, and manual import targets.">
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
                    <StatusBadge tone={library.scan_mode === 'auto' ? 'info' : 'neutral'}>{library.scan_mode}</StatusBadge>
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
            onRetry={(job) => {
              void handleRetryJob(job.id, job.type);
            }}
            retryingJobId={retryingJobId}
          />
          {jobMessage ? <p className="muted-copy">{jobMessage}</p> : null}
        </Panel>
      </div>

      <Panel title="Quarantine" subtitle="Failed ingest inputs should stay inspectable even after they leave staging or the target library.">
        <QuarantineList
          entries={quarantineEntries}
          emptyTitle="No quarantined inputs"
          emptyDescription="Failed uploads or imports that need isolation will show up here."
          onRetry={(entry) => {
            void handleRetryJob(entry.job_id, entry.job_type);
          }}
          retryingJobId={retryingJobId}
        />
      </Panel>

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
