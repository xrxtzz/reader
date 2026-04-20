import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import Dashboard from './Dashboard';
import { useAuthStore } from '../store/auth';

const initialAuthState = useAuthStore.getState();

describe('Dashboard', () => {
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

  it('shows job messages for metadata refresh entries', async () => {
    vi.spyOn(api, 'getLibraries').mockResolvedValue([]);
    vi.spyOn(api, 'getJobs').mockResolvedValue([
      {
        id: 'job-1',
        type: 'metadata_refresh',
        status: 'running',
        resource_id: 'paper-1',
        library_id: 'papers',
        message: 'Refreshing Crossref metadata',
        created_at: '2026-04-20T00:00:00Z',
        updated_at: '2026-04-20T00:05:00Z',
      },
    ]);

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'metadata refresh' })).toBeInTheDocument();
    expect(screen.getByText('Refreshing Crossref metadata')).toBeInTheDocument();
  });
});
