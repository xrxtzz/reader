import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { organizationApi } from '../api/organization';
import { useAuthStore } from '../store/auth';
import BookDetail from './BookDetail';

const initialAuthState = useAuthStore.getState();

const baseBook = {
  id: 'book-1',
  library_id: 'library-1',
  title: 'Test Book',
  author: 'A. Reader',
  format: 'pdf',
  file_size: 1024,
  added_at: '2026-04-20T00:00:00Z',
  metadata_source: 'openlibrary',
};

function renderBookDetail() {
  render(
    <MemoryRouter initialEntries={['/books/book-1']}>
      <Routes>
        <Route path="/books/:bookId" element={<BookDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('BookDetail metadata refresh', () => {
  beforeEach(() => {
    vi.spyOn(organizationApi, 'item').mockResolvedValue({ tags: [], shelves: [] });
    vi.spyOn(organizationApi, 'shelves').mockResolvedValue([]);
    vi.spyOn(organizationApi, 'tags').mockResolvedValue([]);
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

  it('shows metadata source and the latest metadata refresh job for admins', async () => {
    vi.spyOn(api, 'getBook').mockResolvedValue(baseBook);
    vi.spyOn(api, 'getProgress').mockResolvedValue({
      content_type: 'book',
      content_id: 'book-1',
      progress: 0,
      is_finished: false,
    });
    const getJobsSpy = vi.spyOn(api, 'getJobs').mockResolvedValue([
      {
        id: 'job-old',
        type: 'metadata_refresh',
        status: 'running',
        resource_id: 'book-1',
        library_id: 'library-1',
        message: 'Older refresh attempt',
        created_at: '2026-04-20T00:00:00Z',
        updated_at: '2026-04-20T00:01:00Z',
      },
      {
        id: 'job-new',
        type: 'metadata_refresh',
        status: 'failed',
        resource_id: 'book-1',
        library_id: 'library-1',
        message: 'Provider throttled the request',
        created_at: '2026-04-20T00:02:00Z',
        updated_at: '2026-04-20T00:03:00Z',
      },
    ]);

    renderBookDetail();

    expect(await screen.findByRole('heading', { name: 'Test Book' })).toBeInTheDocument();
    expect(screen.getAllByText('openlibrary').length).toBeGreaterThan(0);
    expect(await screen.findByText('Provider throttled the request')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新元数据' })).toBeInTheDocument();
    expect(getJobsSpy).toHaveBeenCalledWith({
      type: 'metadata_refresh',
      resourceId: 'book-1',
    });
  });

  it('queues a metadata refresh and surfaces the refresh ack on the detail page', async () => {
    vi.spyOn(api, 'getBook').mockResolvedValue(baseBook);
    vi.spyOn(api, 'getProgress').mockResolvedValue({
      content_type: 'book',
      content_id: 'book-1',
      progress: 0,
      is_finished: false,
    });
    vi.spyOn(api, 'getJobs').mockResolvedValue([]);
    const refreshSpy = vi.spyOn(api, 'refreshBookMetadata').mockResolvedValue({
      status: 'accepted',
      job_id: 'job-refresh-1',
      resource_id: 'book-1',
    });

    renderBookDetail();

    const button = await screen.findByRole('button', { name: '刷新元数据' });
    fireEvent.click(button);

    await waitFor(() => {
      expect(refreshSpy).toHaveBeenCalledWith('book-1');
    });
    expect(await screen.findByText('已提交 · 任务 job-refresh-1')).toBeInTheDocument();
  });

  it('hides refresh controls from non-admin users', async () => {
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: true,
      isReady: true,
      user: {
        id: 'user-1',
        username: 'reader',
        role: 'user',
        created_at: '2026-04-20T00:00:00Z',
      },
    });

    vi.spyOn(api, 'getBook').mockResolvedValue(baseBook);
    vi.spyOn(api, 'getProgress').mockResolvedValue({
      content_type: 'book',
      content_id: 'book-1',
      progress: 0,
      is_finished: false,
    });
    const getJobsSpy = vi.spyOn(api, 'getJobs').mockResolvedValue([]);

    renderBookDetail();

    expect(await screen.findByRole('heading', { name: 'Test Book' })).toBeInTheDocument();
    expect(screen.getAllByText('openlibrary').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '刷新元数据' })).not.toBeInTheDocument();
    expect(getJobsSpy).not.toHaveBeenCalled();
  });

  it.each([
    'epub',
    'pdf',
    'txt',
  ] as const)('routes %s books into the dedicated reader flow', async (format) => {
    vi.spyOn(api, 'getBook').mockResolvedValue({
      ...baseBook,
      format,
    });
    vi.spyOn(api, 'getProgress').mockResolvedValue({
      content_type: 'book',
      content_id: 'book-1',
      progress: 0,
      is_finished: false,
    });
    vi.spyOn(api, 'getJobs').mockResolvedValue([]);

    renderBookDetail();

    expect(await screen.findByRole('heading', { name: 'Test Book' })).toBeInTheDocument();
    const readLink = screen.getByRole('link', { name: '开始阅读' });
    expect(readLink).toHaveAttribute('href', '/books/book-1/read');
    expect(screen.getByText('未开始')).toBeInTheDocument();
  });

  it.each([
    {
      format: 'epub',
      expectedProgress: '41%',
      progress: {
        content_type: 'book',
        content_id: 'book-1',
        progress: 0.41,
        position: '{"kind":"epub_cfi","cfi":"epubcfi(/6/2[chapter]!/4/2/8)"}',
        is_finished: false,
      },
    },
    {
      format: 'pdf',
      expectedProgress: '第 3 页',
      progress: {
        content_type: 'book',
        content_id: 'book-1',
        progress: 0.15,
        position: '{"kind":"pdf_page","page":3}',
        is_finished: false,
      },
    },
    {
      format: 'txt',
      expectedProgress: '66%',
      progress: {
        content_type: 'book',
        content_id: 'book-1',
        progress: 0,
        position: '{"kind":"scroll_ratio","scroll_ratio":0.66}',
        is_finished: false,
      },
    },
  ] as const)('shows continue reading for %s books with saved state', async ({ format, expectedProgress, progress }) => {
    vi.spyOn(api, 'getBook').mockResolvedValue({
      ...baseBook,
      format,
    });
    vi.spyOn(api, 'getProgress').mockResolvedValue(progress);
    vi.spyOn(api, 'getJobs').mockResolvedValue([]);

    renderBookDetail();

    expect(await screen.findByRole('heading', { name: 'Test Book' })).toBeInTheDocument();
    expect((await screen.findAllByText(expectedProgress)).length).toBeGreaterThan(0);
    const continueLink = screen.getByRole('link', { name: '继续阅读' });
    expect(continueLink).toHaveAttribute('href', '/books/book-1/read');
  });
});
