import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../api/client';
import type { ImportLibraryAck, Job, Library, LibraryDirectoryListing, LibrarySource, User } from '../api/client';
import { useAuthStore } from '../store/auth';
import Workbench from './Workbench';

const initialAuthState = useAuthStore.getState();

interface BootstrapWorkbenchOptions {
  libraries?: Library[];
  sources?: LibrarySource[];
  jobs?: Job[];
  users?: User[];
  listings?: Record<string, LibraryDirectoryListing>;
}

function bootstrapWorkbench({
  libraries = [],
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
  vi.spyOn(api, 'getLibrarySources').mockResolvedValue(sources);
  vi.spyOn(api, 'getJobs').mockResolvedValue(jobs);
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
          resource_id: 'paper-1',
          library_id: 'papers',
          message: 'Crossref request failed',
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
  });

  it('prevents submit when the selected path conflicts with another library', async () => {
    bootstrapWorkbench({
      libraries: [
        {
          id: 'library-1',
          name: 'Books',
          type: 'book',
          path: '/media/books',
          scan_mode: 'manual',
          writable: false,
          import_policy: 'reference',
          created_at: '2026-04-20T00:00:00Z',
        },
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
      {
        id: 'library-1',
        name: 'Books',
        type: 'book' as const,
        path: '/media/books',
        scan_mode: 'manual',
        writable: false,
        import_policy: 'reference' as const,
        created_at: '2026-04-20T00:00:00Z',
      },
    ];
    const updatedLibraries: Library[] = [
      {
        ...initialLibraries[0],
        name: 'Books Revised',
        scan_mode: 'auto' as const,
        writable: true,
        import_policy: 'copy' as const,
        created_at: '2026-04-20T00:00:00Z',
      },
    ];

    vi.spyOn(api, 'getLibraries')
      .mockResolvedValueOnce(initialLibraries)
      .mockResolvedValueOnce(updatedLibraries);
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
    const row = heading.closest('.list-row');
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
      }),
    );
    expect(await screen.findByRole('button', { name: 'Create library' })).toBeInTheDocument();
  });

  it('surfaces useful conflict details when updateLibrary returns a server-side 409', async () => {
    bootstrapWorkbench({
      libraries: [
        {
          id: 'library-1',
          name: 'Books',
          type: 'book',
          path: '/media/books',
          scan_mode: 'manual',
          writable: false,
          import_policy: 'reference',
          created_at: '2026-04-20T00:00:00Z',
        },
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
    const row = heading.closest('.list-row');
    expect(row).not.toBeNull();
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Edit' }));

    fireEvent.change(await screen.findByLabelText('Library name'), { target: { value: 'Books Revised' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Selected path /media/books conflicts with existing library "Papers" (/media/papers).')).toBeInTheDocument();
  });

  it('queues manual imports for supported files in the current mounted path', async () => {
    bootstrapWorkbench({
      libraries: [
        {
          id: 'library-1',
          name: 'Books',
          type: 'book',
          path: '/media/books-library',
          scan_mode: 'manual',
          writable: true,
          import_policy: 'copy',
          created_at: '2026-04-20T00:00:00Z',
        },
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
});
