import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, api } from '../api/client';
import type {
  ImportPolicy,
  Job,
  Library,
  LibraryConflictErrorBody,
  LibraryDirectoryListing,
  LibrarySource,
  MetadataProviderCatalog,
  MetadataProviderOption,
  QuarantineEntry,
  ScanMode,
  User,
} from '../api/client';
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
  metadataAutoFetch: false,
  metadataProviderOrder: [] as string[],
  imageProviderOrder: [] as string[],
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

function metadataCatalogForType(catalog: MetadataProviderCatalog | null, type: Library['type']) {
  return catalog?.libraries.find((entry) => entry.type === type) || null;
}

function metadataDefaultsForType(catalog: MetadataProviderCatalog | null, type: Library['type']) {
  const entry = metadataCatalogForType(catalog, type);
  return {
    metadataAutoFetch: catalog?.auto_fetch_default ?? false,
    metadataProviderOrder: entry?.metadata_downloaders.map((provider) => provider.name) || [],
    imageProviderOrder: entry?.image_fetchers.map((provider) => provider.name) || [],
  };
}

function providerSelectionSummary(available: MetadataProviderOption[] | undefined, selected: string[]) {
  if (selected.length === 0) {
    return 'Disabled';
  }
  const labelByName = new Map((available || []).map((provider) => [provider.name, provider.label]));
  return selected.map((name) => labelByName.get(name) || name).join(' -> ');
}

function reorderSelection(order: string[], index: number, direction: -1 | 1) {
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= order.length) {
    return order;
  }
  const next = [...order];
  const [provider] = next.splice(index, 1);
  next.splice(nextIndex, 0, provider);
  return next;
}

export default function Workbench() {
  const user = useAuthStore((state) => state.user);

  const [libraries, setLibraries] = useState<Library[]>([]);
  const [metadataCatalog, setMetadataCatalog] = useState<MetadataProviderCatalog | null>(null);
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
  const [providerConfigOpen, setProviderConfigOpen] = useState(false);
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
  const processingJobs = useMemo(
    () => jobs.filter((job) => job.type === 'thumbnail' || job.type === 'text_extract'),
    [jobs],
  );
  const ingestJobs = useMemo(
    () => jobs.filter((job) => job.type !== 'thumbnail' && job.type !== 'text_extract'),
    [jobs],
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
      const [librariesResponse, metadataCatalogResponse, sourcesResponse, jobsResponse, quarantineResponse, usersResponse] = await Promise.all([
        api.getLibraries(),
        api.getMetadataProviders(),
        api.getLibrarySources(),
        api.getJobs(),
        api.getQuarantineEntries(),
        api.getUsers(),
      ]);
      setLibraries(librariesResponse);
      setMetadataCatalog(metadataCatalogResponse);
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

  useEffect(() => {
    if (editingLibraryId || !metadataCatalog) {
      return;
    }
    setForm((current) => {
      if (current.metadataProviderOrder.length > 0 || current.imageProviderOrder.length > 0) {
        return current;
      }
      return {
        ...current,
        ...metadataDefaultsForType(metadataCatalog, current.type),
      };
    });
  }, [editingLibraryId, metadataCatalog]);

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
          metadata_auto_fetch: form.metadataAutoFetch,
          metadata_provider_order: form.metadataProviderOrder,
          image_provider_order: form.imageProviderOrder,
        });
      } else {
        await api.createLibrary({
          name: form.name.trim(),
          type: form.type,
          path: selectedPath,
          scan_mode: form.scanMode,
          writable: form.writable,
          import_policy: form.importPolicy,
          metadata_auto_fetch: form.metadataAutoFetch,
          metadata_provider_order: form.metadataProviderOrder,
          image_provider_order: form.imageProviderOrder,
        });
      }
      setEditingLibraryId(null);
      setProviderConfigOpen(false);
      setForm({ ...defaultForm, ...metadataDefaultsForType(metadataCatalog, defaultForm.type) });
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
      metadataAutoFetch: library.metadata_auto_fetch,
      metadataProviderOrder: [...library.metadata_provider_order],
      imageProviderOrder: [...library.image_provider_order],
    });
    setProviderConfigOpen(true);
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
    setProviderConfigOpen(false);
    setForm({ ...defaultForm, ...metadataDefaultsForType(metadataCatalog, defaultForm.type) });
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
  const currentProviderCatalog = metadataCatalogForType(metadataCatalog, form.type);
  const selectedMetadataSummary = providerSelectionSummary(
    currentProviderCatalog?.metadata_downloaders,
    form.metadataProviderOrder,
  );
  const selectedImageSummary = providerSelectionSummary(currentProviderCatalog?.image_fetchers, form.imageProviderOrder);
  const activeQuarantineCount = quarantineEntries.filter((entry) => entry.exists).length;

  return (
    <div className="page-stack workbench-shell">
      <PageHeader
        title="Runtime overview"
        description="Keep runtime inputs, library configuration, and background work readable in one place instead of scattering them across admin one-offs."
      />

      <div className="metrics-grid workbench-stats-grid">
        <div className="stat-card"><p className="stat-label">Mounted roots</p><p className="stat-value">{sources.length}</p><p className="stat-meta">Container-visible roots configured at runtime</p></div>
        <div className="stat-card"><p className="stat-label">Libraries</p><p className="stat-value">{libraries.length}</p><p className="stat-meta">Registered content libraries</p></div>
        <div className="stat-card"><p className="stat-label">Jobs</p><p className="stat-value">{jobs.length}</p><p className="stat-meta">Tracked background tasks</p></div>
        <div className="stat-card"><p className="stat-label">Processing</p><p className="stat-value">{processingJobs.length}</p><p className="stat-meta">Derived thumbnail and text jobs recorded in runtime</p></div>
        <div className="stat-card"><p className="stat-label">Quarantine</p><p className="stat-value">{activeQuarantineCount}</p><p className="stat-meta">Entries still present under the runtime quarantine root</p></div>
        <div className="stat-card"><p className="stat-label">Users</p><p className="stat-value">{users.length}</p><p className="stat-meta">Accounts on this instance</p></div>
      </div>

      <div className="workbench-primary-grid">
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
              <div className="directory-browser-section">
                <p className="eyebrow">Directories</p>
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
              </div>
            ) : (
              <div className="mini-empty">No child directories at this level.</div>
            )}

            {directoryListing?.files.length ? (
              <div className="directory-browser-section">
                <p className="eyebrow">Files</p>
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
                onChange={(event) => {
                  const nextType = event.target.value as Library['type'];
                  setForm((current) => ({
                    ...current,
                    type: nextType,
                    ...metadataDefaultsForType(metadataCatalog, nextType),
                  }));
                }}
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

            <label className="checkbox-row field-full">
              <input
                type="checkbox"
                checked={form.metadataAutoFetch}
                onChange={(event) => setForm((current) => ({ ...current, metadataAutoFetch: event.target.checked }))}
              />
              <span>Auto-fetch metadata after scans and imports. Manual refresh stays available even when this is off.</span>
            </label>

            <div className="field field-full provider-summary-card">
              <div className="provider-summary-copy">
                <span className="field-label">Provider priority</span>
                <p className="provider-summary-title">Metadata {selectedMetadataSummary}</p>
                <p className="provider-summary-line">Covers {selectedImageSummary}</p>
              </div>
              <button
                type="button"
                className="button button-secondary button-compact"
                onClick={() => setProviderConfigOpen((current) => !current)}
              >
                {providerConfigOpen ? 'Hide provider priorities' : 'Configure providers'}
              </button>
            </div>
            {providerConfigOpen ? (
              <div className="field field-full provider-config-grid">
                <ProviderOrderEditor
                  title="Metadata downloaders"
                  subtitle="Jellyfin-style priority order. The first enabled provider that resolves a match wins the metadata fields."
                  available={currentProviderCatalog?.metadata_downloaders || []}
                  selected={form.metadataProviderOrder}
                  onToggle={(providerName, enabled) => {
                    setForm((current) => ({
                      ...current,
                      metadataProviderOrder: enabled
                        ? [...current.metadataProviderOrder, providerName]
                        : current.metadataProviderOrder.filter((entry) => entry !== providerName),
                    }));
                  }}
                  onMove={(providerName, direction) => {
                    setForm((current) => {
                      const index = current.metadataProviderOrder.indexOf(providerName);
                      return {
                        ...current,
                        metadataProviderOrder: reorderSelection(current.metadataProviderOrder, index, direction),
                      };
                    });
                  }}
                  emptyMessage="No metadata downloaders are available for this library type on the current instance."
                />

                <ProviderOrderEditor
                  title="Image fetchers"
                  subtitle="Cover art is fetched separately so you can keep metadata from one source and thumbnails from another."
                  available={currentProviderCatalog?.image_fetchers || []}
                  selected={form.imageProviderOrder}
                  onToggle={(providerName, enabled) => {
                    setForm((current) => ({
                      ...current,
                      imageProviderOrder: enabled
                        ? [...current.imageProviderOrder, providerName]
                        : current.imageProviderOrder.filter((entry) => entry !== providerName),
                    }));
                  }}
                  onMove={(providerName, direction) => {
                    setForm((current) => {
                      const index = current.imageProviderOrder.indexOf(providerName);
                      return {
                        ...current,
                        imageProviderOrder: reorderSelection(current.imageProviderOrder, index, direction),
                      };
                    });
                  }}
                  emptyMessage="This library type does not currently expose remote image fetchers."
                />
              </div>
            ) : null}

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

      <div className="workbench-secondary-grid">
        <Panel
          title="Libraries"
          subtitle="Registered libraries stay readable here, with provider priorities and runtime actions visible at a glance."
        >
          {libraries.length === 0 ? (
            <EmptyState title="No libraries yet" description="Pick a mounted directory and register your first library." />
          ) : (
            <div className="workbench-library-list">
              {libraries.map((library) => {
                const providerCatalog = metadataCatalogForType(metadataCatalog, library.type);
                return (
                  <div key={library.id} className="workbench-library-card">
                    <div className="workbench-library-head">
                      <div className="workbench-library-copy">
                        <h3>{library.name}</h3>
                        <p className="workbench-library-path">{library.path}</p>
                      </div>
                      <div className="workbench-library-actions">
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

                    <div className="workbench-library-meta">
                      <StatusBadge tone="neutral">{library.type}</StatusBadge>
                      <StatusBadge tone={library.scan_mode === 'auto' ? 'info' : 'neutral'}>{library.scan_mode}</StatusBadge>
                      <StatusBadge tone={library.writable ? 'info' : 'neutral'}>{library.writable ? 'writable' : 'read-only'}</StatusBadge>
                      <StatusBadge tone="neutral">{library.import_policy}</StatusBadge>
                      <StatusBadge tone={library.metadata_auto_fetch ? 'info' : 'neutral'}>
                        {library.metadata_auto_fetch ? 'auto metadata' : 'manual metadata'}
                      </StatusBadge>
                    </div>

                    <div className="workbench-library-provider-summary">
                      <p><strong>Metadata</strong><span>{providerSelectionSummary(providerCatalog?.metadata_downloaders, library.metadata_provider_order)}</span></p>
                      <p><strong>Covers</strong><span>{providerSelectionSummary(providerCatalog?.image_fetchers, library.image_provider_order)}</span></p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel title="Ingest jobs" subtitle="Uploads, imports, scans, and metadata refreshes stay visible instead of disappearing behind one-shot buttons.">
          <JobList
            jobs={ingestJobs}
            emptyTitle="No ingest jobs yet"
            emptyDescription="Scan or upload into a library to create the first tracked ingest job."
            onRetry={(job) => {
              void handleRetryJob(job.id, job.type);
            }}
            retryingJobId={retryingJobId}
          />
          {jobMessage ? <p className="muted-copy">{jobMessage}</p> : null}
        </Panel>
      </div>

      <div className="workbench-secondary-grid">
        <Panel title="Processing" subtitle="Derived thumbnails and text extracts now run as first-class background work under the runtime root.">
          <JobList
            jobs={processingJobs}
            emptyTitle="No processing jobs yet"
            emptyDescription="A successful scan will queue thumbnail and text extraction work when derived assets are missing or stale."
            onRetry={(job) => {
              void handleRetryJob(job.id, job.type);
            }}
            retryingJobId={retryingJobId}
          />
        </Panel>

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

function ProviderOrderEditor({
  title,
  subtitle,
  available,
  selected,
  onToggle,
  onMove,
  emptyMessage,
}: {
  title: string;
  subtitle: string;
  available: MetadataProviderOption[];
  selected: string[];
  onToggle: (providerName: string, enabled: boolean) => void;
  onMove: (providerName: string, direction: -1 | 1) => void;
  emptyMessage: string;
}) {
  return (
    <div className="provider-editor">
      <div className="provider-editor-header">
        <h4>{title}</h4>
        <p>{subtitle}</p>
      </div>

      {available.length === 0 ? (
        <p className="mini-empty">{emptyMessage}</p>
      ) : (
        <div className="stack-list">
          {available.map((provider) => {
            const selectedIndex = selected.indexOf(provider.name);
            const enabled = selectedIndex >= 0;
            return (
              <div key={provider.name} className={`provider-row${enabled ? ' is-enabled' : ''}`}>
                <label className="checkbox-row provider-toggle">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(event) => onToggle(provider.name, event.target.checked)}
                  />
                  <span>{provider.label}</span>
                </label>
                <div className="row-meta row-actions">
                  {enabled ? <StatusBadge tone="info">priority {selectedIndex + 1}</StatusBadge> : <StatusBadge tone="neutral">disabled</StatusBadge>}
                  <button
                    type="button"
                    className="button button-secondary button-compact"
                    disabled={!enabled || selectedIndex === 0}
                    onClick={() => onMove(provider.name, -1)}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    className="button button-secondary button-compact"
                    disabled={!enabled || selectedIndex === selected.length - 1}
                    onClick={() => onMove(provider.name, 1)}
                  >
                    Down
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function isLibraryConflictBody(body: unknown): body is LibraryConflictErrorBody {
  return !!body && typeof body === 'object' && 'conflict' in body && typeof body.conflict === 'object' && body.conflict !== null;
}
