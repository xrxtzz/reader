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

function withLibraryDefaults(library: Omit<Library, 'metadata_auto_fetch' | 'metadata_provider_order' | 'image_provider_order'> & Partial<Pick<Library, 'metadata_auto_fetch' | 'metadata_provider_order' | 'image_provider_order'>>): Library {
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
    metadata_auto_fetch: true,
    metadata_provider_order: metadataProviders,
    image_provider_order: imageProviders,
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

    expect(await screen.findByText('Mounted, recognized as a directory, and readable by the server runtime.')).toBeInTheDocument();
    expect(screen.getByText('The path exists, but it is not a directory and cannot host a library.')).toBeInTheDocument();
    expect(screen.getByText('path is not a directory')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'metadata refresh' })).toBeInTheDocument();
    expect(screen.getByText('Crossref request failed')).toBeInTheDocument();
    expect(screen.getByText('applying metadata · 80% · error metadata_refresh_failed')).toBeInTheDocument();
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
      scan_mode: 'manual',
      writable: false,
      import_policy: 'reference',
      metadata_auto_fetch: true,
      metadata_provider_order: ['google_books', 'open_library'],
      image_provider_order: ['google_books', 'open_library'],
      created_at: '2026-04-20T00:00:00Z',
    });

    render(<Workbench />);

    expect(await screen.findByDisplayValue('/media/books')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Library name'), { target: { value: 'Duplicate' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create library' }));

    expect(createLibrary).not.toHaveBeenCalled();
    expect(await screen.findByText('Selected path /media/books conflicts with existing library "Books" (/media/books).')).toBeInTheDocument();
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
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Edit' }));

    const nameInput = await screen.findByLabelText('Library name');
    fireEvent.change(nameInput, { target: { value: 'Books Revised' } });
    fireEvent.change(screen.getByLabelText('Scan mode'), { target: { value: 'auto' } });
    fireEvent.click(screen.getByLabelText('Library path is writable for server-side file operations.'));
    fireEvent.change(screen.getByLabelText('Import policy'), { target: { value: 'copy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updateLibrary).toHaveBeenCalledWith('library-1', {
        name: 'Books Revised',
        path: '/media/books',
        scan_mode: 'auto',
        writable: true,
        import_policy: 'copy',
        metadata_auto_fetch: true,
        metadata_provider_order: ['google_books', 'open_library'],
        image_provider_order: ['google_books', 'open_library'],
      }),
    );
    expect(await screen.findByRole('button', { name: 'Create library' })).toBeInTheDocument();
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
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Edit' }));

    fireEvent.change(await screen.findByLabelText('Library name'), { target: { value: 'Books Revised' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Selected path /media/books conflicts with existing library "Papers" (/media/papers).')).toBeInTheDocument();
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

    const importButton = await screen.findByRole('button', { name: 'Import guard.epub' });
    fireEvent.click(importButton);

    await waitFor(() =>
      expect(importLibrary).toHaveBeenCalledWith('library-1', {
        source_path: '/media/books/guard.epub',
      }),
    );
    expect(await screen.findByText('Queued import for guard.epub (job-import-1).')).toBeInTheDocument();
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
    fireEvent.change(await screen.findByLabelText('Upload file'), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Upload file' }));

    await waitFor(() => expect(uploadLibrary).toHaveBeenCalledWith('library-1', file));
    expect(await screen.findByText('Queued upload for guard.epub (job-upload-1).')).toBeInTheDocument();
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

    fireEvent.change(await screen.findByLabelText('Library name'), { target: { value: 'Books' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Auto-fetch metadata after scans and imports/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Configure providers' }));

    const metadataEditor = screen.getByText('Metadata downloaders').closest('.provider-editor');
    expect(metadataEditor).not.toBeNull();
    fireEvent.click(within(metadataEditor as HTMLElement).getByRole('checkbox', { name: 'Google Books' }));

    fireEvent.click(screen.getByRole('button', { name: 'Create library' }));

    await waitFor(() =>
      expect(createLibrary).toHaveBeenCalledWith({
        name: 'Books',
        type: 'book',
        path: '/media/books',
        scan_mode: 'auto',
        writable: false,
        import_policy: 'reference',
        metadata_auto_fetch: false,
        metadata_provider_order: ['open_library'],
        image_provider_order: ['google_books', 'open_library'],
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

    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(retryJob).toHaveBeenCalledWith('job-1'));
    expect(await screen.findByText('Queued retry for upload (job-2).')).toBeInTheDocument();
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
    expect(screen.getByText('Quarantine /data/quarantine/library-1/job-1/retry.epub')).toBeInTheDocument();
    expect(screen.getByText('library Books · manual import · attempt 1 · error import_scan_failed')).toBeInTheDocument();
    expect(screen.getByText('file · 128 B')).toBeInTheDocument();
  });
});
