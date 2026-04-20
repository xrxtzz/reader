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
    vi.spyOn(api, 'getBooks').mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      limit: 12,
    });
    vi.spyOn(api, 'getBatchProgress').mockResolvedValue({});

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'metadata refresh' })).toBeInTheDocument();
    expect(screen.getByText('Refreshing Crossref metadata')).toBeInTheDocument();
  });

  it('shows continue reading entries for EPUB, PDF, and TXT books with saved progress', async () => {
    vi.spyOn(api, 'getLibraries').mockResolvedValue([]);
    vi.spyOn(api, 'getJobs').mockResolvedValue([]);
    vi.spyOn(api, 'getBooks').mockResolvedValue({
      data: [
        {
          id: 'book-1',
          library_id: 'library-1',
          title: 'EPUB Fixture',
          author: 'A. Reader',
          format: 'epub',
          file_size: 1024,
          added_at: '2026-04-20T00:00:00Z',
        },
        {
          id: 'book-2',
          library_id: 'library-1',
          title: 'PDF Fixture',
          author: 'Another Reader',
          format: 'pdf',
          file_size: 2048,
          added_at: '2026-04-20T00:00:00Z',
        },
        {
          id: 'book-3',
          library_id: 'library-1',
          title: 'TXT Fixture',
          author: 'Text Reader',
          format: 'txt',
          file_size: 4096,
          added_at: '2026-04-20T00:00:00Z',
        },
      ],
      total: 3,
      page: 1,
      limit: 12,
    });
    vi.spyOn(api, 'getBatchProgress').mockResolvedValue({
      'book-1': {
        content_type: 'book',
        content_id: 'book-1',
        progress: 0.42,
        position: '{"kind":"epub_cfi","cfi":"epubcfi(/6/2[chapter]!/4/2/8)"}',
        is_finished: false,
      },
      'book-2': {
        content_type: 'book',
        content_id: 'book-2',
        progress: 0.15,
        position: '{"kind":"pdf_page","page":3}',
        is_finished: false,
      },
      'book-3': {
        content_type: 'book',
        content_id: 'book-3',
        progress: 0,
        position: '{"kind":"scroll_ratio","scroll_ratio":0.66}',
        is_finished: false,
      },
    });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Continue reading' })).toBeInTheDocument();
    expect(screen.getByText('EPUB Fixture')).toBeInTheDocument();
    expect(screen.getByText('PDF Fixture')).toBeInTheDocument();
    expect(screen.getByText('TXT Fixture')).toBeInTheDocument();
    expect(screen.getByText('42% complete')).toBeInTheDocument();
    expect(screen.getByText('Page 3')).toBeInTheDocument();
    expect(screen.getByText('66% complete')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue EPUB Fixture' })).toHaveAttribute('href', '/books/book-1/read');
    expect(screen.getByRole('link', { name: 'Continue PDF Fixture' })).toHaveAttribute('href', '/books/book-2/read');
    expect(screen.getByRole('link', { name: 'Continue TXT Fixture' })).toHaveAttribute('href', '/books/book-3/read');
  });
});
