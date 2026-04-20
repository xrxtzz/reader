import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { useAuthStore } from '../store/auth';
import BookRead from './BookRead';

const initialAuthState = useAuthStore.getState();

const displayMock = vi.fn();
const onMock = vi.fn();
const prevMock = vi.fn();
const nextMock = vi.fn();
const destroyRenditionMock = vi.fn();
const generateLocationsMock = vi.fn();
const destroyBookMock = vi.fn();
const renderToMock = vi.fn();
const epubFactoryMock = vi.fn();

interface MockRelocation {
  start: {
    cfi: string;
    href: string;
    location: number;
    percentage: number;
    displayed: {
      page: number;
      total: number;
    };
    index: number;
  };
  end: {
    cfi: string;
    href: string;
    location: number;
    percentage: number;
    displayed: {
      page: number;
      total: number;
    };
    index: number;
  };
  atStart: boolean;
  atEnd: boolean;
}

let relocatedListener: ((location: MockRelocation) => void) | null = null;

vi.mock('epubjs', () => ({
  default: (...args: unknown[]) => epubFactoryMock(...args),
}));

function mockEpubRuntime() {
  displayMock.mockResolvedValue(undefined);
  onMock.mockImplementation((event: string, listener: (location: unknown) => void) => {
    if (event === 'relocated') {
      relocatedListener = listener as (location: MockRelocation) => void;
    }
  });
  prevMock.mockResolvedValue(undefined);
  nextMock.mockResolvedValue(undefined);
  generateLocationsMock.mockResolvedValue(undefined);
  renderToMock.mockReturnValue({
    display: displayMock,
    on: onMock,
    prev: prevMock,
    next: nextMock,
    destroy: destroyRenditionMock,
  });
  epubFactoryMock.mockReturnValue({
    ready: Promise.resolve(),
    locations: {
      generate: generateLocationsMock,
    },
    renderTo: renderToMock,
    destroy: destroyBookMock,
  });
}

function renderBookRead() {
  render(
    <MemoryRouter initialEntries={['/books/book-1/read']}>
      <Routes>
        <Route path="/books/:bookId/read" element={<BookRead />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('BookRead', () => {
  beforeEach(() => {
    relocatedListener = null;
    vi.clearAllMocks();
    mockEpubRuntime();
    localStorage.setItem('access_token', 'token-123');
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
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useAuthStore.setState(initialAuthState);
  });

  it('renders EPUB online, restores saved progress, and persists relocated progress', async () => {
    vi.spyOn(api, 'getBook').mockResolvedValue({
      id: 'book-1',
      library_id: 'library-1',
      title: 'EPUB Fixture',
      author: 'Reader',
      format: 'epub',
      file_size: 1024,
      added_at: '2026-04-20T00:00:00Z',
      metadata_source: 'openlibrary',
    });
    vi.spyOn(api, 'getProgress').mockResolvedValue({
      content_type: 'book',
      content_id: 'book-1',
      progress: 0.35,
      position: JSON.stringify({
        kind: 'epub_cfi',
        cfi: 'epubcfi(/6/2[chapter]!/4/2/8)',
      }),
      is_finished: false,
    });
    const updateProgress = vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'EPUB Fixture' })).toBeInTheDocument();
    await waitFor(() => {
      expect(epubFactoryMock).toHaveBeenCalledWith('/api/v1/books/book-1/stream?token=token-123');
    });
    await waitFor(() => {
      expect(displayMock).toHaveBeenCalledWith('epubcfi(/6/2[chapter]!/4/2/8)');
    });

    relocatedListener?.({
      start: {
        cfi: 'epubcfi(/6/2[chapter]!/4/2/12)',
        href: 'text/chapter1.xhtml',
        location: 18,
        percentage: 0.55,
        displayed: {
          page: 4,
          total: 10,
        },
        index: 0,
      },
      end: {
        cfi: 'epubcfi(/6/2[chapter]!/4/2/12)',
        href: 'text/chapter1.xhtml',
        location: 18,
        percentage: 0.55,
        displayed: {
          page: 4,
          total: 10,
        },
        index: 0,
      },
      atStart: false,
      atEnd: false,
    });

    await waitFor(() => {
      expect(updateProgress).toHaveBeenCalled();
    });

    const latestProgressCall = updateProgress.mock.calls.at(-1);
    expect(latestProgressCall?.[0]).toBe('book');
    expect(latestProgressCall?.[1]).toBe('book-1');
    expect(latestProgressCall?.[2].progress).toBe(0.55);
    expect(latestProgressCall?.[2].is_finished).toBe(false);
    expect(JSON.parse(latestProgressCall?.[2].position ?? '{}')).toMatchObject({
      kind: 'epub_cfi',
      cfi: 'epubcfi(/6/2[chapter]!/4/2/12)',
      href: 'text/chapter1.xhtml',
      location: 18,
      percentage: 0.55,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(prevMock).toHaveBeenCalledTimes(1);
    expect(nextMock).toHaveBeenCalledTimes(1);
  });

  it('restores a PDF page and persists page-based navigation', async () => {
    vi.spyOn(api, 'getBook').mockResolvedValue({
      id: 'book-1',
      library_id: 'library-1',
      title: 'PDF Fixture',
      author: 'Reader',
      format: 'pdf',
      file_size: 2048,
      page_count: 10,
      added_at: '2026-04-20T00:00:00Z',
      metadata_source: 'openlibrary',
    });
    vi.spyOn(api, 'getProgress').mockResolvedValue({
      content_type: 'book',
      content_id: 'book-1',
      progress: 0.4,
      position: JSON.stringify({
        kind: 'pdf_page',
        page: 4,
      }),
      is_finished: false,
    });
    const updateProgress = vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'PDF Fixture' })).toBeInTheDocument();
    const frame = screen.getByTitle('PDF Fixture');
    await waitFor(() => {
      expect(frame.getAttribute('src')).toBe('/api/v1/books/book-1/stream?token=token-123#page=4');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));

    await waitFor(() => {
      expect(updateProgress).toHaveBeenCalledWith('book', 'book-1', {
        progress: 0.5,
        position: JSON.stringify({
          kind: 'pdf_page',
          page: 5,
        }),
        is_finished: false,
      });
    });

    await waitFor(() => {
      expect(frame.getAttribute('src')).toBe('/api/v1/books/book-1/stream?token=token-123#page=5');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => {
      expect(updateProgress).toHaveBeenLastCalledWith('book', 'book-1', {
        progress: 0.4,
        position: JSON.stringify({
          kind: 'pdf_page',
          page: 4,
        }),
        is_finished: false,
      });
    });
  });

  it('loads TXT content, restores scroll position, and saves scroll_ratio after scrolling', async () => {
    vi.spyOn(api, 'getBook').mockResolvedValue({
      id: 'book-1',
      library_id: 'library-1',
      title: 'TXT Fixture',
      author: 'Reader',
      format: 'txt',
      file_size: 512,
      added_at: '2026-04-20T00:00:00Z',
      metadata_source: 'openlibrary',
    });
    vi.spyOn(api, 'getProgress').mockResolvedValue({
      content_type: 'book',
      content_id: 'book-1',
      progress: 0.25,
      position: JSON.stringify({
        kind: 'scroll_ratio',
        scroll_ratio: 0.25,
      }),
      is_finished: false,
    });
    const updateProgress = vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('First line\nSecond line\nThird line'));

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'TXT Fixture' })).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/v1/books/book-1/stream?token=token-123');
    });

    expect(await screen.findByText(/First line/)).toBeInTheDocument();
    const surface = screen.getByLabelText('TXT reader');
    await waitFor(() => {
      expect(surface.scrollTop).toBe(200);
    });

    surface.scrollTop = 400;
    fireEvent.scroll(surface);

    await waitFor(() => {
      expect(updateProgress).toHaveBeenCalledWith('book', 'book-1', {
        progress: 0.5,
        position: JSON.stringify({
          kind: 'scroll_ratio',
          scroll_ratio: 0.5,
        }),
        is_finished: false,
      });
    });
  });
});
