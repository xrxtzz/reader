import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { useAuthStore } from '../store/auth';
import BookRead from './BookRead';

const initialAuthState = useAuthStore.getState();
const originalResizeObserver = globalThis.ResizeObserver;

const displayMock = vi.fn();
const onMock = vi.fn();
const prevMock = vi.fn();
const nextMock = vi.fn();
const spreadMock = vi.fn();
const flowMock = vi.fn();
const resizeMock = vi.fn();
const destroyRenditionMock = vi.fn();
const generateLocationsMock = vi.fn();
const locationLengthMock = vi.fn();
const cfiFromLocationMock = vi.fn();
const destroyBookMock = vi.fn();
const renderToMock = vi.fn();
const epubFactoryMock = vi.fn();
const themeRegisterMock = vi.fn();
const themeSelectMock = vi.fn();
const themeFontSizeMock = vi.fn();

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
let pdfPageCountChangeListener: ((pageCount: number) => void) | null = null;
let resizeObserverCallback: ResizeObserverCallback | null = null;

class MockResizeObserver {
  observe = vi.fn();
  disconnect = vi.fn();
  unobserve = vi.fn();

  constructor(callback: ResizeObserverCallback) {
    resizeObserverCallback = callback;
  }
}

vi.mock('epubjs', () => ({
  default: (...args: unknown[]) => epubFactoryMock(...args),
}));

vi.mock('../components/readers/PdfReaderSurface', () => ({
  PdfReaderSurface: ({
    page,
    onPageCountChange,
  }: {
    title: string;
    src: string;
    page: number;
    zoom: number;
    pageCountHint?: number;
    onPageCountChange?: (pageCount: number) => void;
  }) => {
    pdfPageCountChangeListener = onPageCountChange ?? null;
    return (
      <div data-testid="pdf-reader-surface">
        <p>{`Page ${page}`}</p>
      </div>
    );
  },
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
  spreadMock.mockImplementation(() => undefined);
  flowMock.mockImplementation(() => undefined);
  resizeMock.mockImplementation(() => undefined);
  generateLocationsMock.mockResolvedValue(undefined);
  locationLengthMock.mockReturnValue(240);
  cfiFromLocationMock.mockImplementation((location: number) => `epubcfi(/6/2[chapter]!/4/2/${location + 1})`);
  renderToMock.mockReturnValue({
    display: displayMock,
    on: onMock,
    prev: prevMock,
    next: nextMock,
    spread: spreadMock,
    flow: flowMock,
    resize: resizeMock,
    destroy: destroyRenditionMock,
    themes: {
      register: themeRegisterMock,
      select: themeSelectMock,
      fontSize: themeFontSizeMock,
    },
  });
  epubFactoryMock.mockReturnValue({
    ready: Promise.resolve(),
    navigation: {
      toc: [
        {
          id: 'chapter-1',
          href: 'Text/chapter1.xhtml',
          label: 'Opening Watch',
        },
        {
          id: 'chapter-2',
          href: 'Text/chapter2.xhtml',
          label: 'Night Shift',
          subitems: [
            {
              id: 'chapter-2-1',
              href: 'Text/chapter2-1.xhtml',
              label: 'City Gates',
            },
          ],
        },
      ],
    },
    locations: {
      generate: generateLocationsMock,
      length: locationLengthMock,
      percentageFromCfi: vi.fn().mockReturnValue(0.55),
      percentageFromLocation: vi.fn().mockImplementation((location: number) => {
        if (location === 18) {
          return 0.55;
        }
        if (location === 22) {
          return 0.58;
        }
        return location / 240;
      }),
      locationFromCfi: vi.fn().mockImplementation((cfi: string) => {
        if (cfi.endsWith('/12)')) {
          return 18;
        }
        if (cfi.endsWith('/18)')) {
          return 22;
        }
        const match = cfi.match(/\/(\d+)\)?$/);
        return match ? Math.max(0, Number(match[1]) - 1) : 18;
      }),
      cfiFromLocation: cfiFromLocationMock,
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
    pdfPageCountChangeListener = null;
    resizeObserverCallback = null;
    vi.clearAllMocks();
    mockEpubRuntime();
    vi.spyOn(api, 'getBookmarks').mockResolvedValue([]);
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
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
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(720);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.ResizeObserver = originalResizeObserver;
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
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04])),
    );

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'EPUB Fixture' })).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/v1/books/book-1/stream?token=token-123');
    });
    await waitFor(() => {
      expect(epubFactoryMock).toHaveBeenCalledWith(expect.any(ArrayBuffer));
    });
    expect(renderToMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      manager: 'default',
      width: 1280,
      height: 720,
      flow: 'paginated',
      spread: 'auto',
      minSpreadWidth: 1180,
    }));
    await waitFor(() => {
      expect(displayMock).toHaveBeenCalledWith('epubcfi(/6/2[chapter]!/4/2/8)');
    });
    await waitFor(() => {
      expect(locationLengthMock).toHaveBeenCalled();
    });
    expect(themeSelectMock).toHaveBeenCalledWith('reader-paper');
    expect(themeFontSizeMock).toHaveBeenCalledWith('100%');
    expect(resizeMock).not.toHaveBeenCalled();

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
        cfi: 'epubcfi(/6/2[chapter]!/4/2/18)',
        href: 'text/chapter1.xhtml',
        location: 22,
        percentage: 0.55,
        displayed: {
          page: 5,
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
    expect(screen.getAllByText('55%')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: '原文件' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '下载' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '全屏' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '目录' }));
    await waitFor(() => {
      expect(screen.getByText('当前位置 55%')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: '上一页' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: '下一页' })[0]);
    await waitFor(() => {
      expect(prevMock).toHaveBeenCalledTimes(1);
      expect(nextMock).toHaveBeenCalledTimes(1);
    });
  });

  it('turns EPUB pages through rendition next and prev without synthesizing display targets', async () => {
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
    vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04])),
    );

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'EPUB Fixture' })).toBeInTheDocument();
    await waitFor(() => {
      expect(displayMock).toHaveBeenCalledWith('epubcfi(/6/2[chapter]!/4/2/8)');
    });

    displayMock.mockClear();
    prevMock.mockClear();
    nextMock.mockClear();

    fireEvent.click(screen.getAllByRole('button', { name: '下一页' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: '上一页' })[0]);

    await waitFor(() => {
      expect(nextMock).toHaveBeenCalledTimes(1);
      expect(prevMock).toHaveBeenCalledTimes(1);
    });
    expect(displayMock).not.toHaveBeenCalled();
  });

  it('shows EPUB contents in the location drawer and updates typography controls', async () => {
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
      progress: 0.2,
      position: JSON.stringify({
        kind: 'epub_cfi',
        cfi: 'epubcfi(/6/2[chapter]!/4/2/8)',
        href: 'Text/chapter1.xhtml',
      }),
      is_finished: false,
    });
    vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04])),
    );

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'EPUB Fixture' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '目录' }));
    expect(await screen.findByRole('button', { name: 'Opening Watch' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Night Shift' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'City Gates' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '搜索目录' })).toBeInTheDocument();
    expect(screen.getByText('当前位置 20%')).toBeInTheDocument();
    expect(screen.queryByText('章节页码')).not.toBeInTheDocument();
    expect(screen.getAllByText('Opening Watch')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Night Shift' }));
    await waitFor(() => {
      expect(displayMock).toHaveBeenLastCalledWith('Text/chapter2.xhtml');
    });

    fireEvent.click(screen.getByRole('button', { name: '笔记' }));
    expect(await screen.findByText('当前位置笔记')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Opening Watch' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const slider = await screen.findByRole('slider');
    fireEvent.change(slider, { target: { value: '1.15' } });
    await waitFor(() => {
      expect(themeFontSizeMock).toHaveBeenLastCalledWith('115%');
    });

    fireEvent.click(screen.getByRole('button', { name: '双页' }));
    await waitFor(() => {
      expect(spreadMock).toHaveBeenLastCalledWith('always', 0);
    });

    fireEvent.click(screen.getByRole('button', { name: '单页' }));
    await waitFor(() => {
      expect(spreadMock).toHaveBeenLastCalledWith('none', 1180);
    });
  });

  it('reflows EPUB against the live stage size after a resize observer update', async () => {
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
      progress: 0.2,
      position: JSON.stringify({
        kind: 'epub_cfi',
        cfi: 'epubcfi(/6/2[chapter]!/4/2/8)',
      }),
      is_finished: false,
    });
    vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04])),
    );

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'EPUB Fixture' })).toBeInTheDocument();
    await waitFor(() => {
      expect(displayMock).toHaveBeenCalledWith('epubcfi(/6/2[chapter]!/4/2/8)');
    });
    expect(resizeMock).not.toHaveBeenCalled();

    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1120);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(680);

    await act(async () => {
      resizeObserverCallback?.([], {} as ResizeObserver);
    });

    await waitFor(() => {
      expect(resizeMock).toHaveBeenCalledWith(1120, 680, 'epubcfi(/6/2[chapter]!/4/2/8)');
    });
  });

  it('reflows EPUB against the latest relocated CFI after pagination has advanced', async () => {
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
      progress: 0.2,
      position: JSON.stringify({
        kind: 'epub_cfi',
        cfi: 'epubcfi(/6/2[chapter]!/4/2/8)',
      }),
      is_finished: false,
    });
    const updateProgress = vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04])),
    );

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'EPUB Fixture' })).toBeInTheDocument();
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
          page: 1,
          total: 2,
        },
        index: 0,
      },
      end: {
        cfi: 'epubcfi(/6/2[chapter]!/4/2/18)',
        href: 'text/chapter1.xhtml',
        location: 22,
        percentage: 0.58,
        displayed: {
          page: 2,
          total: 2,
        },
        index: 0,
      },
      atStart: false,
      atEnd: false,
    });

    await waitFor(() => {
      expect(updateProgress).toHaveBeenCalledWith('book', 'book-1', expect.objectContaining({
        position: expect.stringContaining('epubcfi(/6/2[chapter]!/4/2/12)'),
      }));
    });

    resizeMock.mockClear();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1120);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(680);

    await act(async () => {
      resizeObserverCallback?.([], {} as ResizeObserver);
    });

    await waitFor(() => {
      expect(resizeMock).toHaveBeenCalledWith(1120, 680, 'epubcfi(/6/2[chapter]!/4/2/12)');
    });
  });

  it('waits for a measured EPUB viewport before mounting the rendition', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(0);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(0);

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
      progress: 0.2,
      position: JSON.stringify({
        kind: 'epub_cfi',
        cfi: 'epubcfi(/6/2[chapter]!/4/2/8)',
      }),
      is_finished: false,
    });
    vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04])),
    );

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'EPUB Fixture' })).toBeInTheDocument();
    expect(renderToMock).not.toHaveBeenCalled();

    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1180);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(760);

    await act(async () => {
      resizeObserverCallback?.([], {} as ResizeObserver);
    });

    await waitFor(() => {
      expect(renderToMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        width: 1180,
        height: 760,
      }));
    });
  });

  it('restores a PDF page and persists page-based navigation', async () => {
    vi.spyOn(api, 'getBook').mockResolvedValue({
      id: 'book-1',
      library_id: 'library-1',
      title: 'PDF Fixture',
      author: 'Reader',
      format: 'pdf',
      file_size: 2048,
      page_count: 0,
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
    await waitFor(() => {
      expect(pdfPageCountChangeListener).not.toBeNull();
    });
    act(() => {
      pdfPageCountChangeListener?.(25);
    });
    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: '阅读进度' })).toHaveAttribute('aria-valuenow', '16');
      expect(screen.getByText('16%')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: '下一页' })[0]);

    await waitFor(() => {
      expect(updateProgress).toHaveBeenCalledWith('book', 'book-1', {
        progress: 0.2,
        position: JSON.stringify({
          kind: 'pdf_page',
          page: 5,
        }),
        is_finished: false,
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: '阅读进度' })).toHaveAttribute('aria-valuenow', '20');
      expect(screen.getByText('20%')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: '上一页' })[0]);
    await waitFor(() => {
      expect(updateProgress).toHaveBeenLastCalledWith('book', 'book-1', {
        progress: 0.16,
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
    const surface = screen.getByLabelText('TXT 阅读器');
    await waitFor(() => {
      expect(surface.scrollTop).toBe(70);
    });

    surface.scrollTop = 140;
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
