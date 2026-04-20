import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { useAuthStore } from '../store/auth';
import Workbench from './Workbench';

const initialAuthState = useAuthStore.getState();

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
    vi.spyOn(api, 'getLibraries').mockResolvedValue([]);
    vi.spyOn(api, 'getLibrarySources').mockResolvedValue([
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
    ]);
    vi.spyOn(api, 'getJobs').mockResolvedValue([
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
    ]);
    vi.spyOn(api, 'getUsers').mockResolvedValue([]);
    vi.spyOn(api, 'getLibraryDirectories').mockResolvedValue({
      path: '/media/books',
      directories: [],
    });

    render(<Workbench />);

    expect(await screen.findByText('Mounted, recognized as a directory, and readable by the server runtime.')).toBeInTheDocument();
    expect(screen.getByText('The path exists, but it is not a directory and cannot host a library.')).toBeInTheDocument();
    expect(screen.getByText('path is not a directory')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'metadata refresh' })).toBeInTheDocument();
    expect(screen.getByText('Crossref request failed')).toBeInTheDocument();
  });
});
