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

  it('shows recent additions without verbose dashboard copy', async () => {
    vi.spyOn(api, 'getDashboard').mockResolvedValue({
      continue_reading: [],
      recent_additions: [
        {
          id: 'book-1',
          type: 'book',
          title: 'Recent Fixture',
          subtitle: 'A. Reader',
          library_id: 'library-1',
          library_name: 'Books',
          format: 'epub',
          resume_href: '/books/book-1/read',
          detail_href: '/books/book-1',
          added_at: '2026-04-20T00:00:00Z',
        },
      ],
      recent_opened: [],
      totals: { book: 1, manga: 0, paper: 0 },
      active_count: 0,
      finished_count: 0,
    });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: '欢迎回来' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Recent Fixture/ })).toHaveAttribute('href', '/books/book-1');
    expect(screen.queryByText('阅读应该比管理界面更靠前。')).not.toBeInTheDocument();
  });

  it('shows continue reading entries for EPUB, PDF, and TXT books with saved progress', async () => {
    vi.spyOn(api, 'getDashboard').mockResolvedValue({
      continue_reading: [
        {
          id: 'book-1',
          type: 'book',
          title: 'EPUB Fixture',
          subtitle: 'A. Reader',
          library_id: 'library-1',
          format: 'epub',
          resume_href: '/books/book-1/read',
          detail_href: '/books/book-1',
          progress: {
            content_type: 'book',
            content_id: 'book-1',
            progress: 0.42,
            position: '{"kind":"epub_cfi","cfi":"epubcfi(/6/2[chapter]!/4/2/8)"}',
            is_finished: false,
            updated_at: '2026-04-20T08:00:00Z',
          },
        },
        {
          id: 'book-2',
          type: 'book',
          title: 'PDF Fixture',
          subtitle: 'Another Reader',
          library_id: 'library-1',
          format: 'pdf',
          resume_href: '/books/book-2/read',
          detail_href: '/books/book-2',
          progress: {
            content_type: 'book',
            content_id: 'book-2',
            progress: 0.15,
            position: '{"kind":"pdf_page","page":3}',
            is_finished: false,
            updated_at: '2026-04-20T08:00:00Z',
          },
        },
        {
          id: 'book-3',
          type: 'book',
          title: 'TXT Fixture',
          subtitle: 'Text Reader',
          library_id: 'library-1',
          format: 'txt',
          resume_href: '/books/book-3/read',
          detail_href: '/books/book-3',
          progress: {
            content_type: 'book',
            content_id: 'book-3',
            progress: 0,
            position: '{"kind":"scroll_ratio","scroll_ratio":0.66}',
            is_finished: false,
            updated_at: '2026-04-20T08:00:00Z',
          },
        },
      ],
      recent_additions: [],
      recent_opened: [],
      totals: { book: 3, manga: 0, paper: 0 },
      active_count: 3,
      finished_count: 0,
    });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('link', { name: 'Continue EPUB Fixture' })).toHaveAttribute('href', '/books/book-1/read');
    expect(screen.getByRole('link', { name: 'Continue PDF Fixture' })).toHaveAttribute('href', '/books/book-2/read');
    expect(screen.getByRole('link', { name: 'Continue TXT Fixture' })).toHaveAttribute('href', '/books/book-3/read');
    expect(screen.getAllByText('42%').length).toBeGreaterThan(0);
    expect(screen.getByText('第 3 页')).toBeInTheDocument();
    expect(screen.getAllByText('66%').length).toBeGreaterThan(0);
  });
});
