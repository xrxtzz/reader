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
import { EmptyState, ErrorState, PageHeader, Panel, StatusBadge } from '../components/ui';
import { describeLibraryPathConflict, findLibraryPathConflict, findSourceRootForPath } from '../library-paths';
import { asStringArray } from '../lib/copy';
import { useAuthStore } from '../store/auth';

const importPolicies: ImportPolicy[] = ['reference', 'copy', 'move', 'hardlink'];
const scanModes: ScanMode[] = ['auto', 'manual'];
const libraryTypeLabels: Record<Library['type'], string> = {
  book: '书籍',
  manga: '漫画',
  paper: '论文',
};
const scanModeLabels: Record<ScanMode, string> = {
  auto: '自动扫描',
  manual: '手动扫描',
};
const importPolicyLabels: Record<ImportPolicy, string> = {
  reference: '引用',
  copy: '复制',
  move: '移动',
  hardlink: '硬链接',
};
const userRoleLabels: Record<User['role'], string> = {
  admin: '管理员',
  user: '读者',
};
const workbenchSections = [
  { id: 'overview', label: '总览' },
  { id: 'collections', label: '馆藏与来源' },
  { id: 'intake', label: '接入' },
  { id: 'processing', label: '处理' },
  { id: 'quarantine', label: '隔离区' },
  { id: 'users', label: '用户' },
] as const;
type WorkbenchSection = (typeof workbenchSections)[number]['id'];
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

function providerSelectionSummary(available: MetadataProviderOption[] | undefined, selected: unknown) {
  const order = asStringArray(selected);
  if (order.length === 0) {
    return '已关闭';
  }
  const labelByName = new Map((available || []).map((provider) => [provider.name, provider.label]));
  return order.map((name) => labelByName.get(name) || name).join(' -> ');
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
  const [section, setSection] = useState<WorkbenchSection>('overview');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<User['role']>('user');
  const [userMessage, setUserMessage] = useState('');
  const [userError, setUserError] = useState('');
  const [resetUserId, setResetUserId] = useState('');
  const [resetPassword, setResetPassword] = useState('');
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
  const failedJobs = useMemo(
    () => jobs.filter((job) => job.status === 'failed'),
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
      setError(err instanceof Error ? err.message : '读取工作台失败');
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
      setError(err instanceof Error ? err.message : '读取目录失败');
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
      setFormError('请先选择一个已挂载目录');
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
      setFormError(handleMutationError(err, editingLibrary ? '更新馆藏失败' : '创建馆藏失败'));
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
      metadataProviderOrder: asStringArray(library.metadata_provider_order),
      imageProviderOrder: asStringArray(library.image_provider_order),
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
      setError(err instanceof Error ? err.message : '读取目录失败');
    }
  }

  function handleCancelEdit() {
    setEditingLibraryId(null);
    setProviderConfigOpen(false);
    setForm({ ...defaultForm, ...metadataDefaultsForType(metadataCatalog, defaultForm.type) });
    setFormError('');
  }

  async function handleDeleteLibrary(library: Library) {
    if (!window.confirm(`删除馆藏「${library.name}」？`)) {
      return;
    }

    try {
      await api.deleteLibrary(library.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除馆藏失败');
    }
  }

  async function handleScan(library: Library) {
    try {
      await api.scanLibrary(library.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : '启动扫描失败');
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
      setImportMessage(`已提交导入：${sourcePath.split('/').pop() || sourcePath}（${ack.job_id || '等待任务'}）。`);
      await loadData();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '提交导入失败');
    } finally {
      setImportingPath('');
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUploadLibrary) {
      setUploadError('请先选择使用复制、移动或硬链接策略的可写馆藏');
      return;
    }
    if (!selectedUploadFile) {
      setUploadError('请选择要上传的文件');
      return;
    }
    if (!isSupportedImportCandidate(selectedUploadLibrary.type, selectedUploadFile.name, false)) {
      setUploadError('所选文件不符合目标馆藏类型');
      return;
    }

    setUploading(true);
    setUploadError('');
    setUploadMessage('');
    try {
      const ack = await api.uploadLibrary(selectedUploadLibrary.id, selectedUploadFile);
      setUploadMessage(`已提交上传：${selectedUploadFile.name}（${ack.job_id || ack.upload_id}）。`);
      setSelectedUploadFile(null);
      setUploadInputKey((current) => current + 1);
      await loadData();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '上传文件失败');
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUserError('');
    setUserMessage('');
    try {
      await api.createUser({ username: newUsername.trim(), password: newPassword, role: newRole });
      setNewUsername('');
      setNewPassword('');
      setNewRole('user');
      setUserMessage('已创建账号。');
      await loadData();
    } catch (err) {
      setUserError(err instanceof Error ? err.message : '创建用户失败');
    }
  }

  async function handleResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetUserId || !resetPassword) {
      setUserError('请选择账号并填写新密码');
      return;
    }
    setUserError('');
    setUserMessage('');
    try {
      await api.updateUser(resetUserId, { password: resetPassword });
      setResetPassword('');
      setUserMessage('已重置密码。');
    } catch (err) {
      setUserError(err instanceof Error ? err.message : '重置密码失败');
    }
  }

  async function handleRetryJob(jobId: string, jobType: string) {
    setRetryingJobId(jobId);
    setJobMessage('');
    setError('');
    try {
      const ack = await api.retryJob(jobId);
      setJobMessage(`已提交重试：${jobType}（${ack.job_id || '等待任务'}）。`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : '重试任务失败');
    } finally {
      setRetryingJobId('');
    }
  }

  if (user?.role !== 'admin') {
    return (
      <div className="page-stack">
        <EmptyState title="仅管理员可用" description="工作台包含挂载路径、任务和运行时控制。" />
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
        title="工作台"
        description="集中管理挂载源、馆藏配置、导入任务和运行状态。"
      />

      <div className="workbench-section-nav" role="tablist" aria-label="工作台分区">
        {workbenchSections.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={section === item.id}
            className={`button button-secondary button-compact${section === item.id ? ' is-active' : ''}`}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorState
          title="工作台读取失败"
          description={error}
          action={<button type="button" className="button button-primary" onClick={() => void loadData()}>重试</button>}
        />
      ) : null}

      <div className="metrics-grid workbench-stats-grid">
        <div className="stat-card"><p className="stat-label">挂载源</p><p className="stat-value">{sources.length}</p><p className="stat-meta">运行时允许访问的媒体根</p></div>
        <div className="stat-card"><p className="stat-label">馆藏</p><p className="stat-value">{libraries.length}</p><p className="stat-meta">已注册内容库</p></div>
        <div className="stat-card"><p className="stat-label">任务</p><p className="stat-value">{jobs.length}</p><p className="stat-meta">后台任务记录</p></div>
        <div className="stat-card"><p className="stat-label">处理</p><p className="stat-value">{processingJobs.length}</p><p className="stat-meta">缩略图与全文提取</p></div>
        <div className="stat-card"><p className="stat-label">隔离区</p><p className="stat-value">{activeQuarantineCount}</p><p className="stat-meta">待检查输入</p></div>
        <div className="stat-card"><p className="stat-label">用户</p><p className="stat-value">{users.length}</p><p className="stat-meta">当前实例账号</p></div>
      </div>

      {section === 'overview' ? (
        <Panel title="需要处理" subtitle="失败任务会留在这里，便于直接重试。">
          {failedJobs.length === 0 ? (
            <EmptyState title="没有失败任务" description="当前没有需要立刻恢复的后台任务。" />
          ) : (
            <JobList
              jobs={failedJobs}
              emptyTitle="没有失败任务"
              emptyDescription="当前没有需要立刻恢复的后台任务。"
              onRetry={(job) => {
                void handleRetryJob(job.id, job.type);
              }}
              retryingJobId={retryingJobId}
            />
          )}
          {jobMessage ? <p className="muted-copy">{jobMessage}</p> : null}
        </Panel>
      ) : null}

      {section === 'collections' ? (
      <div className="workbench-primary-grid">
        <Panel title="挂载源" subtitle="馆藏路径必须位于允许的媒体根目录下。">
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
              上一级
            </button>
            <button
              type="button"
              className="button button-primary button-compact"
              disabled={!directoryListing}
              onClick={() => directoryListing ? setSelectedPath(directoryListing.path) : undefined}
            >
              使用当前目录
            </button>
          </div>

          <div className="directory-browser">
            <div className="directory-current">
              <span>当前目录</span>
              <strong>{directoryListing?.path || '选择挂载源'}</strong>
            </div>
            {directoryListing?.directories.length ? (
              <div className="directory-browser-section">
                <p className="eyebrow">目录</p>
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
                      {selectedPath === directory.path ? <StatusBadge tone="info">已选择</StatusBadge> : null}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mini-empty">当前层级没有子目录。</div>
            )}

            {directoryListing?.files.length ? (
              <div className="directory-browser-section">
                <p className="eyebrow">文件</p>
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
          title={editingLibrary ? '编辑馆藏' : '注册馆藏'}
          subtitle={
            editingLibrary
              ? '更新馆藏基础配置。'
              : '从当前选择的目录创建馆藏。'
          }
          action={editingLibrary ? <button type="button" className="button button-secondary button-compact" onClick={handleCancelEdit}>取消编辑</button> : null}
        >
          <form className="form-grid" onSubmit={handleSubmitLibrary}>
            <label className="field">
              <span className="field-label">馆藏名称</span>
              <input
                className="text-input"
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                placeholder="书籍 / 漫画 / 论文"
                required
              />
            </label>

            <label className="field">
              <span className="field-label">内容类型</span>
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
                <option value="book">书籍</option>
                <option value="manga">漫画</option>
                <option value="paper">论文</option>
              </select>
            </label>

            <label className="field field-full">
              <span className="field-label">目录路径</span>
              <input className="text-input" value={selectedPath} readOnly />
            </label>
            {pathConflictMessage ? <p className="form-error">{pathConflictMessage}</p> : null}

            <label className="field">
              <span className="field-label">扫描模式</span>
              <select
                className="select-input"
                value={form.scanMode}
                onChange={(event) => setForm((current) => ({ ...current, scanMode: event.target.value as ScanMode }))}
              >
                {scanModes.map((mode) => (
                  <option key={mode} value={mode}>{scanModeLabels[mode]}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field-label">导入策略</span>
              <select
                className="select-input"
                value={form.importPolicy}
                onChange={(event) => setForm((current) => ({ ...current, importPolicy: event.target.value as ImportPolicy }))}
              >
                {importPolicies.map((policy) => (
                  <option key={policy} value={policy}>{importPolicyLabels[policy]}</option>
                ))}
              </select>
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.writable}
                onChange={(event) => setForm((current) => ({ ...current, writable: event.target.checked }))}
              />
              <span>允许服务端写入此馆藏路径。</span>
            </label>

            <label className="checkbox-row field-full">
              <input
                type="checkbox"
                checked={form.metadataAutoFetch}
                onChange={(event) => setForm((current) => ({ ...current, metadataAutoFetch: event.target.checked }))}
              />
              <span>扫描和导入后自动抓取元数据。</span>
            </label>

            <div className="field field-full provider-summary-card">
              <div className="provider-summary-copy">
                <span className="field-label">默认 source</span>
                <p className="provider-summary-title">Metadata {selectedMetadataSummary}</p>
                <p className="provider-summary-line">Images {selectedImageSummary}</p>
              </div>
              <button
                type="button"
                className="button button-secondary button-compact"
                onClick={() => setProviderConfigOpen((current) => !current)}
              >
                {providerConfigOpen ? '收起配置' : '配置来源'}
              </button>
            </div>
            {providerConfigOpen ? (
              <div className="field field-full provider-config-grid">
                <ProviderOrderEditor
                  title="Metadata downloaders"
                  subtitle="第一项作为默认 source，后续作为 fallback。"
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
                  emptyMessage="当前实例没有可用的 metadata downloader。"
                />

                <ProviderOrderEditor
                  title="Image fetchers"
                  subtitle="第一项作为默认封面 source。"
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
                  emptyMessage="当前类型没有远端封面来源。"
                />
              </div>
            ) : null}

            <button type="submit" className="button button-primary" disabled={submitting || !!pathConflict}>
              {submitting ? (editingLibrary ? '保存中…' : '创建中…') : (editingLibrary ? '保存修改' : '创建馆藏')}
            </button>
            {formError ? <p className="form-error">{formError}</p> : null}
          </form>
        </Panel>
      </div>
      ) : null}

      {section === 'intake' ? (
      <>
      <Panel
        title="手动导入"
        subtitle="从当前挂载目录导入服务器上已经存在的文件或漫画目录。"
      >
        {libraries.length === 0 ? (
          <EmptyState title="还没有可导入的馆藏" description="先注册一个目标馆藏。" />
        ) : (
          <div className="form-grid">
            <label className="field field-full">
              <span className="field-label">目标馆藏</span>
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
                    {library.name} · {libraryTypeLabels[library.type]} · {importPolicyLabels[library.import_policy]}
                  </option>
                ))}
              </select>
            </label>

            {selectedImportLibrary ? (
              <div className="field field-full">
                <span className="field-label">当前目标</span>
                <p className="muted-copy">
                  {selectedImportLibrary.path} · {selectedImportLibrary.writable ? '可写' : '只读'} · {importPolicyLabels[selectedImportLibrary.import_policy]}
                </p>
              </div>
            ) : null}

            {selectedImportLibrary && importDirectoryCandidates.length === 0 && importFileCandidates.length === 0 ? (
              <EmptyState
                title="当前目录没有可导入项"
                description="切换挂载目录，或选择匹配当前文件类型的馆藏。"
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
                      <StatusBadge tone="neutral">目录</StatusBadge>
                      <button
                        type="button"
                        className="button button-secondary button-compact"
                        onClick={() => void selectDirectory(entry.path, selectedRoot)}
                      >
                        打开
                      </button>
                      <button
                        type="button"
                        className="button button-primary button-compact"
                        disabled={importingPath === entry.path}
                        onClick={() => selectedImportLibrary ? void handleImport(selectedImportLibrary, entry.path) : undefined}
                      >
                        {importingPath === entry.path ? '导入中…' : `导入 ${entry.name}`}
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
                        {importingPath === entry.path ? '导入中…' : `导入 ${entry.name}`}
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
        title="上传"
        subtitle="上传单个文件到暂存区，再通过统一任务流写入可写馆藏。"
      >
        {uploadEligibleLibraries.length === 0 ? (
          <EmptyState
            title="还没有上传目标"
            description="先创建一个使用复制、移动或硬链接策略的可写馆藏。"
          />
        ) : (
          <form className="form-grid" onSubmit={handleUpload}>
            <label className="field field-full">
              <span className="field-label">上传目标</span>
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
                    {library.name} · {libraryTypeLabels[library.type]} · {importPolicyLabels[library.import_policy]}
                  </option>
                ))}
              </select>
            </label>

            {selectedUploadLibrary ? (
              <div className="field field-full">
                <span className="field-label">当前上传目标</span>
                <p className="muted-copy">
                  {selectedUploadLibrary.path} · {importPolicyLabels[selectedUploadLibrary.import_policy]} · 接受 {uploadAcceptValue(selectedUploadLibrary.type)}
                </p>
              </div>
            ) : null}

            <label className="field field-full">
              <span className="field-label">上传文件</span>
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
                已选择 {selectedUploadFile.name}（{formatFileSize(selectedUploadFile.size)}）。
              </p>
            ) : null}

            <button type="submit" className="button button-primary" disabled={uploading || !selectedUploadLibrary}>
              {uploading ? '上传中…' : '上传文件'}
            </button>
            {uploadMessage ? <p className="muted-copy">{uploadMessage}</p> : null}
            {uploadError ? <p className="form-error">{uploadError}</p> : null}
          </form>
        )}
      </Panel>
      </>
      ) : null}

      {section === 'collections' ? (
        <Panel
          title="馆藏"
          subtitle="已注册馆藏、来源优先级和运行时动作集中显示。"
        >
          {libraries.length === 0 ? (
            <EmptyState title="还没有馆藏" description="选择一个挂载目录并注册第一个馆藏。" />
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
                          编辑
                        </button>
                        <button type="button" className="button button-secondary button-compact" onClick={() => void handleScan(library)}>
                          扫描
                        </button>
                        <button type="button" className="button button-danger button-compact" onClick={() => void handleDeleteLibrary(library)}>
                          删除
                        </button>
                      </div>
                    </div>

                    <div className="workbench-library-meta">
                      <StatusBadge tone="neutral">{libraryTypeLabels[library.type]}</StatusBadge>
                      <StatusBadge tone={library.scan_mode === 'auto' ? 'info' : 'neutral'}>{scanModeLabels[library.scan_mode]}</StatusBadge>
                      <StatusBadge tone={library.writable ? 'info' : 'neutral'}>{library.writable ? '可写' : '只读'}</StatusBadge>
                      <StatusBadge tone="neutral">{importPolicyLabels[library.import_policy]}</StatusBadge>
                      <StatusBadge tone={library.metadata_auto_fetch ? 'info' : 'neutral'}>
                        {library.metadata_auto_fetch ? '自动元数据' : '手动元数据'}
                      </StatusBadge>
                    </div>

                    <div className="workbench-library-provider-summary">
                      <p><strong>元数据</strong><span>{providerSelectionSummary(providerCatalog?.metadata_downloaders, library.metadata_provider_order)}</span></p>
                      <p><strong>封面</strong><span>{providerSelectionSummary(providerCatalog?.image_fetchers, library.image_provider_order)}</span></p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      ) : null}

      {section === 'intake' ? (
        <Panel title="导入任务" subtitle="上传、导入、扫描和元数据刷新都保留可见状态。">
          <JobList
            jobs={ingestJobs}
            emptyTitle="还没有导入任务"
            emptyDescription="扫描或上传内容后，任务会显示在这里。"
            onRetry={(job) => {
              void handleRetryJob(job.id, job.type);
            }}
            retryingJobId={retryingJobId}
          />
          {jobMessage ? <p className="muted-copy">{jobMessage}</p> : null}
        </Panel>
      ) : null}

      {section === 'processing' ? (
        <Panel title="处理任务" subtitle="缩略图和全文提取作为后台任务运行。">
          <JobList
            jobs={processingJobs}
            emptyTitle="还没有处理任务"
            emptyDescription="扫描成功后，缺失或过期的派生资源会进入处理队列。"
            onRetry={(job) => {
              void handleRetryJob(job.id, job.type);
            }}
            retryingJobId={retryingJobId}
          />
        </Panel>
      ) : null}

      {section === 'quarantine' ? (
        <Panel title="隔离区" subtitle="失败输入会保留在可检查的位置，便于重试和排查。">
          <QuarantineList
            entries={quarantineEntries}
            emptyTitle="没有隔离输入"
            emptyDescription="需要隔离的失败上传或导入会显示在这里。"
            onRetry={(entry) => {
              void handleRetryJob(entry.job_id, entry.job_type);
            }}
            retryingJobId={retryingJobId}
          />
        </Panel>
      ) : null}

      {section === 'users' ? (
      <Panel title="用户" subtitle="创建读者账号，或重置已有账号的密码。">
        <form className="form-grid" onSubmit={(event) => void handleCreateUser(event)}>
          <label className="field">
            <span className="field-label">用户名</span>
            <input className="text-input" value={newUsername} onChange={(event) => setNewUsername(event.target.value)} required />
          </label>
          <label className="field">
            <span className="field-label">初始密码</span>
            <input className="text-input" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required />
          </label>
          <label className="field">
            <span className="field-label">角色</span>
            <select className="select-input" value={newRole} onChange={(event) => setNewRole(event.target.value as User['role'])}>
              <option value="user">读者</option>
              <option value="admin">管理员</option>
            </select>
          </label>
          <div className="field field-full">
            <button type="submit" className="button button-primary">创建账号</button>
          </div>
        </form>

        <form className="form-grid" onSubmit={(event) => void handleResetPassword(event)}>
          <label className="field">
            <span className="field-label">重置账号</span>
            <select className="select-input" value={resetUserId} onChange={(event) => setResetUserId(event.target.value)}>
              <option value="">选择账号</option>
              {users.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.username}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">新密码</span>
            <input className="text-input" type="password" value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} />
          </label>
          <div className="field field-full">
            <button type="submit" className="button button-secondary">重置密码</button>
          </div>
        </form>
        {userMessage ? <p className="muted-copy">{userMessage}</p> : null}
        {userError ? <p className="form-error">{userError}</p> : null}

        {users.length === 0 ? (
          <EmptyState title="没有用户记录" description="当前实例还没有可显示的账号。" />
        ) : (
          <div className="stack-list">
            {users.map((entry) => (
              <div key={entry.id} className="list-row">
                <div>
                  <h3>{entry.username}</h3>
                  <p>{entry.email || '未设置邮箱'}</p>
                </div>
                <div className="row-meta">
                  <StatusBadge tone={entry.role === 'admin' ? 'info' : 'neutral'}>{userRoleLabels[entry.role] || entry.role}</StatusBadge>
                  <span>{formatDate(entry.created_at)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
      ) : null}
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
                  {enabled ? <StatusBadge tone="info">优先级 {selectedIndex + 1}</StatusBadge> : <StatusBadge tone="neutral">已关闭</StatusBadge>}
                  <button
                    type="button"
                    className="button button-secondary button-compact"
                    disabled={!enabled || selectedIndex === 0}
                    onClick={() => onMove(provider.name, -1)}
                  >
                    上移
                  </button>
                  <button
                    type="button"
                    className="button button-secondary button-compact"
                    disabled={!enabled || selectedIndex === selected.length - 1}
                    onClick={() => onMove(provider.name, 1)}
                  >
                    下移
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
