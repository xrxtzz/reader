import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../api/client';
import type {
  ImportLibraryAck,
  Job,
  Library,
  LibraryDirectoryListing,
  LibrarySource,
  MetadataProviderCatalog,
  QuarantineEntry,
  UploadLibraryAck,
  User,
} from '../api/client';
import { useAuthStore } from '../store/auth';
import Workbench from './Workbench';

const initialAuthState = useAuthStore.getState();

interface BootstrapWorkbenchOptions {
  libraries?: Library[];
  metadataCatalog?: MetadataProviderCatalog;
  sources?: LibrarySource[];
  jobs?: Job[];
  quarantineEntries?: QuarantineEntry[];
  users?: User[];
  listings?: Record<string, LibraryDirectoryListing>;
}

const defaultMetadataCatalog: MetadataProviderCatalog = {
  auto_fetch_default: true,
  libraries: [
    {
      type: 'book',
      metadata_downloaders: [
        { name: 'google_books', label: 'Google Books' },
        { name: 'open_library', label: 'Open Library' },
      ],
      image_fetchers: [
        { name: 'google_books', label: 'Google Books' },
        { name: 'open_library', label: 'Open Library' },
      ],
    },
    {
      type: 'manga',
      metadata_downloaders: [
        { name: 'bangumi', label: 'Bangumi' },
        { name: 'mangadex', label: 'MangaDex' },
      ],
      image_fetchers: [
        { name: 'bangumi', label: 'Bangumi' },
        { name: 'mangadex', label: 'MangaDex' },
      ],
    },
    {
      type: 'paper',
      metadata_downloaders: [
        { name: 'crossref', label: 'Crossref' },
      ],
      image_fetchers: [],
    },
  ],
};

function withLibraryDefaults(
  library: Omit<Library, 'visibility' | 'metadata_auto_fetch' | 'metadata_provider_order' | 'image_provider_order' | 'metadata_apply_policy'> &
    Partial<Pick<Library, 'visibility' | 'metadata_auto_fetch' | 'metadata_provider_order' | 'image_provider_order' | 'metadata_apply_policy'>>,
): Library {
  const metadataProviders =
    library.type === 'paper'
      ? ['crossref']
      : library.type === 'manga'
        ? ['bangumi', 'mangadex']
        : ['google_books', 'open_library'];
  const imageProviders =
    library.type === 'paper'
      ? []
      : library.type === 'manga'
        ? ['bangumi', 'mangadex']
        : ['google_books', 'open_library'];

  return {
    visibility: 'public',
    metadata_auto_fetch: true,
    metadata_provider_order: metadataProviders,
    image_provider_order: imageProviders,
    metadata_apply_policy: 'overwrite_unlocked',
    ...library,
  };
}

function bootstrapWorkbench({
  libraries = [],
  metadataCatalog = defaultMetadataCatalog,
  sources = [
    {
      path: '/media/books',
      exists: true,
      is_directory: true,
      accessible: true,
      status: 'available' as const,
    },
  ],
  jobs = [],
  quarantineEntries = [],
  users = [],
  listings = {
    '/media/books': {
      path: '/media/books',
      directories: [],
      files: [],
    },
  },
}: BootstrapWorkbenchOptions = {}) {
  vi.spyOn(api, 'getLibraries').mockResolvedValue(libraries);
  vi.spyOn(api, 'getMetadataProviders').mockResolvedValue(metadataCatalog);
  vi.spyOn(api, 'getLibrarySources').mockResolvedValue(sources);
  vi.spyOn(api, 'getJobs').mockResolvedValue(jobs);
  vi.spyOn(api, 'getQuarantineEntries').mockResolvedValue(quarantineEntries);
  vi.spyOn(api, 'getUsers').mockResolvedValue(users);
  vi.spyOn(api, 'getLibraryDirectories').mockImplementation(async (path: string) => {
    return listings[path] || { path, directories: [], files: [] };
  });
}

describe('Workbench', () => {
  beforeEach(() => {
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: true,
      isReady: true,
      user: {
        id: 'admin-1',
        username: 'admin',
        role: 'admin',
        created_at: '2026-04-20T00:00:00Z',
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState(initialAuthState);
  });

  it('renders detailed library source health and job messages', async () => {
    bootstrapWorkbench({
      sources: [
        {
          path: '/media/books',
          exists: true,
          is_directory: true,
          accessible: true,
          status: 'available',
        },
        {
          path: '/media/drop',
          exists: true,
          is_directory: false,
          accessible: false,
          status: 'invalid',
          error: 'path is not a directory',
        },
      ],
      jobs: [
        {
          id: 'job-1',
          type: 'metadata_refresh',
          status: 'failed',
          stage: 'applying_metadata',
          progress: 0.8,
          resource_id: 'paper-1',
          library_id: 'papers',
          message: 'Crossref request failed',
          source_type: 'metadata_refresh_request',
          error_code: 'metadata_refresh_failed',
          created_at: '2026-04-20T00:00:00Z',
          updated_at: '2026-04-20T00:05:00Z',
        },
      ],
    });

    render(<Workbench />);

    expect(await screen.findByText('已挂载、是目录，且服务端可读取。')).toBeInTheDocument();
    expect(screen.getByText('路径存在，但不是目录，不能承载馆藏。')).toBeInTheDocument();
    expect(screen.getByText('path is not a directory')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: '元数据刷新' })).toBeInTheDocument();
    expect(screen.getByText('Crossref request failed')).toBeInTheDocument();
    expect(screen.getByText('写入元数据 · 80% · 错误 metadata_refresh_failed')).toBeInTheDocument();
  });

  it('prevents submit when the selected path conflicts with another library', async () => {
    bootstrapWorkbench({
      libraries: [
        withLibraryDefaults({
          id: 'library-1',
          name: 'Books',
          type: 'book',
          path: '/media/books',
          scan_mode: 'manual',
          writable: false,
          import_policy: 'reference',
          created_at: '2026-04-20T00:00:00Z',
        }),
      ],
    });
    const createLibrary = vi.spyOn(api, 'createLibrary').mockResolvedValue({
      id: 'library-2',
      name: 'Duplicate',
      type: 'book',
      path: '/media/books',
      visibility: 'public',
      scan_mode: 'manual',
      writable: false,
      import_policy: 'reference',
      metadata_auto_fetch: true,
      metadata_provider_order: ['google_books', 'open_library'],
      image_provider_order: ['google_books', 'open_library'],
      metadata_apply_policy: 'overwrite_unlocked',
      created_at: '2026-04-20T00:00:00Z',
    });

    render(<Workbench />);

    expect(await screen.findByDisplayValue('/media/books')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('馆藏名称'), { target: { value: 'Duplicate' } });
    fireEvent.click(screen.getByRole('button', { name: '创建馆藏' }));

    expect(createLibrary).not.toHaveBeenCalled();
    expect(await screen.findByText('所选路径 /media/books 与已有馆藏「Books」（/media/books）冲突。')).toBeInTheDocument();
  });

  it('adds the current mounted directory as an extra library source', async () => {
    const initialLibraries: Library[] = [
      withLibraryDefaults({
        id: 'library-1',
        name: 'Books',
        type: 'book',
        path: '/media/books',
        scan_mode: 'auto',
        writable: false,
        import_policy: 'reference',
        created_at: '2026-04-20T00:00:00Z',
        sources: [
          {
            id: 'source-1',
            library_id: 'library-1',
            path: '/media/books',
            mode: 'watch_folder',
            writable: false,
            import_policy: 'reference',
            watch_enabled: true,
            is_primary: true,
            created_at: '2026-04-20T00:00:00Z',
            updated_at: '2026-04-20T00:00:00Z',
          },
        ],
      }),
    ];
    const extraSource = {
      id: 'source-2',
      library_id: 'library-1',
      path: '/media/extra-books',
      mode: 'watch_folder' as const,
      writable: false,
      import_policy: 'reference' as const,
      watch_enabled: true,
      is_primary: false,
      created_at: '2026-04-20T00:00:00Z',
      updated_at: '2026-04-20T00:00:00Z',
    };
    const updatedLibraries: Library[] = [
      withLibraryDefaults({
        ...initialLibraries[0],
        sources: [
          ...(initialLibraries[0].sources || []),
          extraSource,
        ],
      }),
    ];

    vi.spyOn(api, 'getLibraries')
      .mockResolvedValueOnce(initialLibraries)
      .mockResolvedValueOnce(updatedLibraries);
    vi.spyOn(api, 'getMetadataProviders').mockResolvedValue(defaultMetadataCatalog);
    vi.spyOn(api, 'getLibrarySources').mockResolvedValue([
      {
        path: '/media/extra-books',
        exists: true,
        is_directory: true,
        accessible: true,
        status: 'available',
      },
    ]);
    vi.spyOn(api, 'getJobs').mockResolvedValue([]);
    vi.spyOn(api, 'getQuarantineEntries').mockResolvedValue([]);
    vi.spyOn(api, 'getUsers').mockResolvedValue([]);
    vi.spyOn(api, 'getLibraryDirectories').mockResolvedValue({
      path: '/media/extra-books',
      directories: [],
      files: [],
    });
    const createSource = vi.spyOn(api, 'createLibraryIngestionSource').mockResolvedValue(extraSource);

    render(<Workbench />);

    fireEvent.click(await screen.findByRole('button', { name: '添加当前目录' }));

    await waitFor(() =>
      expect(createSource).toHaveBeenCalledWith('library-1', {
        path: '/media/extra-books',
        writable: false,
        import_policy: 'reference',
        watch_enabled: true,
      }),
    );
    expect(await screen.findByText('已把 /media/extra-books 加入「Books」来源。')).toBeInTheDocument();
  });

  it('lets admins edit an existing library and calls updateLibrary', async () => {
    const initialLibraries: Library[] = [
      withLibraryDefaults({
        id: 'library-1',
        name: 'Books',
        type: 'book' as const,
        path: '/media/books',
        scan_mode: 'manual',
        writable: false,
        import_policy: 'reference' as const,
        created_at: '2026-04-20T00:00:00Z',
      }),
    ];
    const updatedLibraries: Library[] = [
      withLibraryDefaults({
        ...initialLibraries[0],
        name: 'Books Revised',
        scan_mode: 'auto' as const,
        writable: true,
        import_policy: 'copy' as const,
        created_at: '2026-04-20T00:00:00Z',
      }),
    ];

    vi.spyOn(api, 'getLibraries')
      .mockResolvedValueOnce(initialLibraries)
      .mockResolvedValueOnce(updatedLibraries);
    vi.spyOn(api, 'getMetadataProviders').mockResolvedValue(defaultMetadataCatalog);
    vi.spyOn(api, 'getLibrarySources').mockResolvedValue([
      {
        path: '/media',
        exists: true,
        is_directory: true,
        accessible: true,
        status: 'available',
      },
    ]);
    vi.spyOn(api, 'getJobs').mockResolvedValue([]);
    vi.spyOn(api, 'getQuarantineEntries').mockResolvedValue([]);
    vi.spyOn(api, 'getUsers').mockResolvedValue([]);
    vi.spyOn(api, 'getLibraryDirectories').mockImplementation(async (path: string) => {
      if (path === '/media') {
        return {
          path,
          directories: [{ name: 'books', path: '/media/books' }],
          files: [],
        };
      }
      return { path, directories: [], files: [] };
    });
    const updateLibrary = vi.spyOn(api, 'updateLibrary').mockResolvedValue(updatedLibraries[0]);

    render(<Workbench />);

    const heading = await screen.findByRole('heading', { name: 'Books' });
    const row = heading.closest('.workbench-library-card');
    expect(row).not.toBeNull();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: '编辑' }));

    const nameInput = await screen.findByLabelText('馆藏名称');
    fireEvent.change(nameInput, { target: { value: 'Books Revised' } });
    fireEvent.change(screen.getByLabelText('扫描模式'), { target: { value: 'auto' } });
    fireEvent.click(screen.getByLabelText('允许服务端写入此馆藏路径。'));
    fireEvent.change(screen.getByLabelText('导入策略'), { target: { value: 'copy' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

    await waitFor(() =>
      expect(updateLibrary).toHaveBeenCalledWith('library-1', {
        name: 'Books Revised',
        type: 'book',
        path: '/media/books',
        scan_mode: 'auto',
        writable: true,
        import_policy: 'copy',
        metadata_auto_fetch: true,
        metadata_provider_order: ['google_books', 'open_library'],
        image_provider_order: ['google_books', 'open_library'],
        metadata_apply_policy: 'overwrite_unlocked',
      }),
    );
    expect(await screen.findByRole('button', { name: '创建馆藏' })).toBeInTheDocument();
  });

  it('only saves library access when the admin changes it', async () => {
    const readers: User[] = [
      { id: 'reader-1', username: 'alice', role: 'user', created_at: '2026-04-20T00:00:00Z' },
      { id: 'reader-2', username: 'bob', role: 'user', created_at: '2026-04-20T00:00:00Z' },
    ];
    const base = withLibraryDefaults({
      id: 'library-1',
      name: 'Books',
      type: 'book',
      path: '/media/books',
      scan_mode: 'auto',
      writable: false,
      import_policy: 'reference',
      access_user_ids: ['reader-1', 'reader-2'],
      created_at: '2026-04-20T00:00:00Z',
    });
    const privateLibrary: Library = { ...base, id: 'library-2', name: 'Secret', path: '/media/secret', visibility: 'private', access_user_ids: ['reader-1'] };
    bootstrapWorkbench({
      libraries: [base, privateLibrary],
      users: readers,
      sources: [{ path: '/media', exists: true, is_directory: true, accessible: true, status: 'available' }],
    });
    const updateLibrary = vi.spyOn(api, 'updateLibrary').mockResolvedValue(base);
    const edit = async (name: string) => {
      const heading = await screen.findByRole('heading', { name });
      fireEvent.click(within(heading.closest('.workbench-library-card') as HTMLElement).getByRole('button', { name: '编辑' }));
      return screen.findByRole('button', { name: '保存修改' });
    };
    const save = async (button: HTMLElement, calls: number) => {
      fireEvent.click(button);
      await waitFor(() => expect(updateLibrary).toHaveBeenCalledTimes(calls));
      await screen.findByRole('button', { name: '创建馆藏' });
      return updateLibrary.mock.calls[calls - 1][1];
    };

    render(<Workbench />);

    let button = await edit('Books');
    expect(screen.queryByText('可访问账号')).not.toBeInTheDocument();
    let payload = await save(button, 1);
    expect(payload).not.toHaveProperty('visibility');
    expect(payload).not.toHaveProperty('access_user_ids');

    button = await edit('Books');
    fireEvent.change(screen.getByLabelText('可见性'), { target: { value: 'private' } });
    expect(screen.getByRole('checkbox', { name: 'alice · 读者' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'bob · 读者' }));
    payload = await save(button, 2);
    expect(payload).toMatchObject({ visibility: 'private', access_user_ids: ['reader-2'] });

    button = await edit('Secret');
    payload = await save(button, 3);
    expect(payload).not.toHaveProperty('access_user_ids');

    button = await edit('Secret');
    fireEvent.click(screen.getByRole('checkbox', { name: 'bob · 读者' }));
    payload = await save(button, 4);
    expect(payload).not.toHaveProperty('visibility');
    expect(payload).toMatchObject({ access_user_ids: ['reader-1', 'reader-2'] });

    button = await edit('Secret');
    fireEvent.change(screen.getByLabelText('可见性'), { target: { value: 'public' } });
    payload = await save(button, 5);
    expect(payload).toMatchObject({ visibility: 'public', access_user_ids: [] });
  });

  it('toggles watching for a library source', async () => {
    const source = {
      id: 'source-1',
      library_id: 'library-1',
      path: '/media/books',
      mode: 'watch_folder' as const,
      writable: false,
      import_policy: 'reference' as const,
      watch_enabled: true,
      is_primary: true,
      created_at: '2026-04-20T00:00:00Z',
      updated_at: '2026-04-20T00:00:00Z',
    };
    bootstrapWorkbench({
      libraries: [withLibraryDefaults({
        id: 'library-1',
        name: 'Books',
        type: 'book',
        path: '/media/books',
        scan_mode: 'auto',
        writable: false,
        import_policy: 'reference',
        sources: [source],
        created_at: '2026-04-20T00:00:00Z',
      })],
    });
    const updateSource = vi.spyOn(api, 'updateLibraryIngestionSource').mockResolvedValue({ ...source, watch_enabled: false });

    render(<Workbench />);
    fireEvent.click(await screen.findByRole('button', { name: '停止监听' }));
    await waitFor(() => expect(updateSource).toHaveBeenCalledWith('library-1', 'source-1', { watch_enabled: false }));
  });

  it('surfaces useful conflict details when updateLibrary returns a server-side 409', async () => {
    bootstrapWorkbench({
      libraries: [
        withLibraryDefaults({
          id: 'library-1',
          name: 'Books',
          type: 'book',
          path: '/media/books',
          scan_mode: 'manual',
          writable: false,
          import_policy: 'reference',
          created_at: '2026-04-20T00:00:00Z',
        }),
      ],
      sources: [
        {
          path: '/media',
          exists: true,
          is_directory: true,
          accessible: true,
          status: 'available',
        },
      ],
      listings: {
        '/media': {
          path: '/media',
          directories: [{ name: 'books', path: '/media/books' }],
          files: [],
        },
        '/media/books': {
          path: '/media/books',
          directories: [],
          files: [],
        },
      },
    });
    vi.spyOn(api, 'updateLibrary').mockRejectedValue(
      new ApiError('path conflicts with an existing library', 409, {
        error: 'path conflicts with an existing library',
        conflict: {
          id: 'library-2',
          name: 'Papers',
          type: 'paper',
          path: '/media/papers',
        },
      }),
    );

    render(<Workbench />);

    const heading = await screen.findByRole('heading', { name: 'Books' });
    const row = heading.closest('.workbench-library-card');
    expect(row).not.toBeNull();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: '编辑' }));

    fireEvent.change(await screen.findByLabelText('馆藏名称'), { target: { value: 'Books Revised' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

    expect(await screen.findByText('所选路径 /media/books 与已有馆藏「Papers」（/media/papers）冲突。')).toBeInTheDocument();
  });

  it('queues manual imports for supported files in the current mounted path', async () => {
    bootstrapWorkbench({
      libraries: [
        withLibraryDefaults({
          id: 'library-1',
          name: 'Books',
          type: 'book',
          path: '/media/books-library',
          scan_mode: 'manual',
          writable: true,
          import_policy: 'copy',
          created_at: '2026-04-20T00:00:00Z',
        }),
      ],
      listings: {
        '/media/books': {
          path: '/media/books',
          directories: [],
          files: [
            {
              name: 'guard.epub',
              path: '/media/books/guard.epub',
              size: 128,
            },
          ],
        },
      },
    });
    const importAck: ImportLibraryAck = {
      status: 'queued',
      job_id: 'job-import-1',
      resource_id: 'library-1',
    };
    const importLibrary = vi.spyOn(api, 'importLibrary').mockResolvedValue(importAck);

    render(<Workbench />);

    const importButton = await screen.findByRole('button', { name: '导入 guard.epub' });
    fireEvent.click(importButton);

    await waitFor(() =>
      expect(importLibrary).toHaveBeenCalledWith('library-1', {
        source_path: '/media/books/guard.epub',
      }),
    );
    expect(await screen.findByText('已提交导入：guard.epub（job-import-1）。')).toBeInTheDocument();
  });

  it('queues uploads for writable non-reference libraries', async () => {
    bootstrapWorkbench({
      libraries: [
        withLibraryDefaults({
          id: 'library-1',
          name: 'Books',
          type: 'book',
          path: '/media/books-library',
          scan_mode: 'manual',
          writable: true,
          import_policy: 'copy',
          created_at: '2026-04-20T00:00:00Z',
        }),
      ],
    });
    const uploadAck: UploadLibraryAck = {
      status: 'queued',
      job_id: 'job-upload-1',
      resource_id: 'library-1',
      upload_id: 'upload-1',
    };
    const uploadLibrary = vi.spyOn(api, 'uploadLibrary').mockResolvedValue(uploadAck);

    render(<Workbench />);

    const file = new File(['epub-data'], 'guard.epub', { type: 'application/epub+zip' });
    fireEvent.change(await screen.findByLabelText('上传文件'), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole('button', { name: '上传文件' }));

    await waitFor(() => expect(uploadLibrary).toHaveBeenCalledWith('library-1', file));
    expect(await screen.findByText('已提交上传：guard.epub（job-upload-1）。')).toBeInTheDocument();
  });

  it('submits Jellyfin-style metadata downloader preferences with library create requests', async () => {
    bootstrapWorkbench();
    const createLibrary = vi.spyOn(api, 'createLibrary').mockResolvedValue(withLibraryDefaults({
      id: 'library-1',
      name: 'Books',
      type: 'book',
      path: '/media/books',
      scan_mode: 'auto',
      writable: false,
      import_policy: 'reference',
      metadata_auto_fetch: false,
      metadata_provider_order: ['open_library'],
      image_provider_order: ['google_books', 'open_library'],
      created_at: '2026-04-20T00:00:00Z',
    }));

    render(<Workbench />);

    fireEvent.change(await screen.findByLabelText('馆藏名称'), { target: { value: 'Books' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '扫描和导入后自动抓取元数据。' }));
    fireEvent.click(screen.getByRole('button', { name: '配置来源' }));

    const metadataEditor = screen.getByText('Metadata downloaders').closest('.provider-editor');
    expect(metadataEditor).not.toBeNull();
    fireEvent.click(within(metadataEditor as HTMLElement).getByRole('checkbox', { name: 'Google Books' }));

    fireEvent.click(screen.getByRole('button', { name: '创建馆藏' }));

    await waitFor(() =>
      expect(createLibrary).toHaveBeenCalledWith({
        name: 'Books',
        type: 'book',
        path: '/media/books',
        visibility: 'public',
        access_user_ids: [],
        scan_mode: 'auto',
        writable: false,
        import_policy: 'reference',
        metadata_auto_fetch: false,
        metadata_provider_order: ['open_library'],
        image_provider_order: ['google_books', 'open_library'],
        metadata_apply_policy: 'overwrite_unlocked',
      }),
    );
  });

  it('retries failed retryable jobs from the jobs panel', async () => {
    bootstrapWorkbench({
      jobs: [
        {
          id: 'job-1',
          type: 'upload',
          status: 'failed',
          stage: 'failed',
          progress: 0.2,
          library_id: 'library-1',
          source_type: 'upload',
          source_path: '/data/staging/uploads/library-1/upload-1/guard.epub',
          quarantine_path: '/data/quarantine/library-1/job-1/guard.epub',
          message: 'content fingerprint already exists',
          error_code: 'fingerprint_conflict',
          retryable: true,
          attempt: 1,
          created_at: '2026-04-20T00:00:00Z',
          updated_at: '2026-04-20T00:05:00Z',
        },
      ],
    });
    const retryJob = vi.spyOn(api, 'retryJob').mockResolvedValue({
      status: 'queued',
      job_id: 'job-2',
      resource_id: 'library-1',
    });

    render(<Workbench />);

    fireEvent.click(await screen.findByRole('button', { name: '重试' }));

    await waitFor(() => expect(retryJob).toHaveBeenCalledWith('job-1'));
    expect(await screen.findByText('已提交重试：upload（job-2）。')).toBeInTheDocument();
  });

  it('renders dedicated quarantine entries with filesystem state', async () => {
    bootstrapWorkbench({
      quarantineEntries: [
        {
          job_id: 'job-1',
          job_type: 'manual_import',
          library_id: 'library-1',
          library_name: 'Books',
          source_path: '/media/drop/retry.epub',
          target_path: '/media/books/retry.epub',
          quarantine_path: '/data/quarantine/library-1/job-1/retry.epub',
          message: 'scan failed',
          error_code: 'import_scan_failed',
          retryable: true,
          attempt: 1,
          exists: true,
          is_directory: false,
          size_bytes: 128,
          file_count: 1,
          created_at: '2026-04-20T00:00:00Z',
          updated_at: '2026-04-20T00:05:00Z',
        },
      ],
    });

    render(<Workbench />);

    expect(await screen.findByRole('heading', { name: 'retry.epub' })).toBeInTheDocument();
    expect(screen.getByText('隔离 /data/quarantine/library-1/job-1/retry.epub')).toBeInTheDocument();
    expect(screen.getByText('馆藏 Books · 手动导入 · 第 1 次 · 错误 import_scan_failed')).toBeInTheDocument();
    expect(screen.getByText('文件 · 128 B')).toBeInTheDocument();
  });
});
