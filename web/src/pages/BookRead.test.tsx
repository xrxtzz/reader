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
const themeOverrideMock = vi.fn();
const contentHookRegisterMock = vi.fn();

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
let renditionKeydownListener: ((event: KeyboardEvent) => void) | null = null;
let pdfPageCountChangeListener: ((pageCount: number) => void) | null = null;
let resizeObserverCallback: ResizeObserverCallback | null = null;
let registeredContentHook: ((contents: { document: Document; window: Window }) => void) | null = null;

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

function createTouchList(
  target: EventTarget,
  points: Array<{ clientX: number; clientY: number }>,
) {
  const touches = points.map((point) => ({
    clientX: point.clientX,
    clientY: point.clientY,
    target,
  }));

  return {
    ...touches,
    length: touches.length,
    item: (index: number) => touches[index] ?? null,
  } as unknown as TouchList;
}

function dispatchTouchGesture(
  target: HTMLElement,
  gesture: {
    start: { clientX: number; clientY: number };
    move?: { clientX: number; clientY: number };
    end: { clientX: number; clientY: number };
  },
) {
  const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
  Object.defineProperty(touchStart, 'touches', {
    value: createTouchList(target, [gesture.start]),
  });
  Object.defineProperty(touchStart, 'changedTouches', {
    value: createTouchList(target, [gesture.start]),
  });
  target.dispatchEvent(touchStart);

  if (gesture.move) {
    const touchMove = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(touchMove, 'touches', {
      value: createTouchList(target, [gesture.move]),
    });
    Object.defineProperty(touchMove, 'changedTouches', {
      value: createTouchList(target, [gesture.move]),
    });
    target.dispatchEvent(touchMove);
  }

  const touchEnd = new Event('touchend', { bubbles: true, cancelable: true });
  Object.defineProperty(touchEnd, 'touches', {
    value: createTouchList(target, []),
  });
  Object.defineProperty(touchEnd, 'changedTouches', {
    value: createTouchList(target, [gesture.end]),
  });
  target.dispatchEvent(touchEnd);
}

function dispatchPointerGesture(
  target: HTMLElement,
  gesture: {
    start: { clientX: number; clientY: number };
    move?: { clientX: number; clientY: number };
    end: { clientX: number; clientY: number };
  },
) {
  target.dispatchEvent(new PointerEvent('pointerdown', {
    bubbles: true,
    button: 0,
    clientX: gesture.start.clientX,
    clientY: gesture.start.clientY,
    pointerType: 'mouse',
  }));

  if (gesture.move) {
    target.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      button: 0,
      clientX: gesture.move.clientX,
      clientY: gesture.move.clientY,
      pointerType: 'mouse',
    }));
  }

  target.dispatchEvent(new PointerEvent('pointerup', {
    bubbles: true,
    button: 0,
    clientX: gesture.end.clientX,
    clientY: gesture.end.clientY,
    pointerType: 'mouse',
  }));
}

function createMockEpubContents(contentDocument: Document) {
  const frameElement = document.createElement('iframe');
  const contentWindow = Object.assign(new EventTarget(), {
    focus: vi.fn(),
    frameElement,
  }) as unknown as EventTarget & Window;

  return {
    frameElement,
    contentWindow,
    contents: {
      document: contentDocument,
      window: contentWindow,
    },
  };
}

function mockEpubRuntime() {
  displayMock.mockResolvedValue(undefined);
  onMock.mockImplementation((event: string, listener: (location: unknown) => void) => {
    if (event === 'relocated') {
      relocatedListener = listener as (location: MockRelocation) => void;
    }
    if (event === 'keydown') {
      renditionKeydownListener = listener as (event: KeyboardEvent) => void;
    }
  });
  prevMock.mockResolvedValue(undefined);
  nextMock.mockResolvedValue(undefined);
  spreadMock.mockImplementation(() => undefined);
  flowMock.mockImplementation(() => undefined);
  resizeMock.mockImplementation(() => undefined);
  contentHookRegisterMock.mockImplementation((listener: (contents: { document: Document; window: Window }) => void) => {
    registeredContentHook = listener;
  });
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
    hooks: {
      content: {
        register: contentHookRegisterMock,
      },
    },
    themes: {
      register: themeRegisterMock,
      select: themeSelectMock,
      fontSize: themeFontSizeMock,
      override: themeOverrideMock,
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
    renditionKeydownListener = null;
    pdfPageCountChangeListener = null;
    resizeObserverCallback = null;
    registeredContentHook = null;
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
    expect(themeOverrideMock).toHaveBeenCalledWith(
      'font-family',
      '"Source Han Serif SC", "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", "STSong", serif',
      true,
    );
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

  it('turns EPUB pages from horizontal swipes inside rendered contents', async () => {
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
      expect(contentHookRegisterMock).toHaveBeenCalled();
    });

    const contentDocument = document.implementation.createHTMLDocument('epub-content');
    const paragraph = contentDocument.createElement('p');
    paragraph.textContent = 'Swipe target';
    contentDocument.body.appendChild(paragraph);

    registeredContentHook?.(createMockEpubContents(contentDocument).contents);

    prevMock.mockClear();
    nextMock.mockClear();

    act(() => {
      dispatchTouchGesture(paragraph, {
        start: { clientX: 220, clientY: 120 },
        move: { clientX: 160, clientY: 124 },
        end: { clientX: 80, clientY: 126 },
      });
    });

    await waitFor(() => {
      expect(nextMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      dispatchTouchGesture(paragraph, {
        start: { clientX: 90, clientY: 140 },
        move: { clientX: 150, clientY: 138 },
        end: { clientX: 220, clientY: 136 },
      });
    });

    await waitFor(() => {
      expect(prevMock).toHaveBeenCalledTimes(1);
    });
  });

  it('forwards EPUB content document keydowns into shared reader pagination shortcuts', async () => {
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
      expect(contentHookRegisterMock).toHaveBeenCalled();
    });

    const contentDocument = document.implementation.createHTMLDocument('epub-content');
    const paragraph = contentDocument.createElement('p');
    paragraph.textContent = 'Keyboard target';
    contentDocument.body.appendChild(paragraph);

    registeredContentHook?.(createMockEpubContents(contentDocument).contents);

    prevMock.mockClear();
    nextMock.mockClear();

    act(() => {
      paragraph.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Right',
        bubbles: true,
        cancelable: true,
      }));
      paragraph.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Spacebar',
        bubbles: true,
        cancelable: true,
      }));
      paragraph.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Left',
        bubbles: true,
        cancelable: true,
      }));
    });

    await waitFor(() => {
      expect(nextMock).toHaveBeenCalledTimes(2);
      expect(prevMock).toHaveBeenCalledTimes(1);
    });
  });

  it('reclaims shared reader keyboard focus after EPUB contents receive focus', async () => {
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
      expect(contentHookRegisterMock).toHaveBeenCalled();
    });

    const contentDocument = document.implementation.createHTMLDocument('epub-content');
    const paragraph = contentDocument.createElement('p');
    paragraph.textContent = 'Focus target';
    contentDocument.body.appendChild(paragraph);

    registeredContentHook?.(createMockEpubContents(contentDocument).contents);

    const readerShell = document.querySelector('[data-reader-shell="true"]');
    expect(readerShell).toBeInstanceOf(HTMLDivElement);

    act(() => {
      paragraph.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    });

    await waitFor(() => {
      expect(document.activeElement).toBe(readerShell);
    });
  });

  it('reclaims shared reader keyboard focus when EPUB text content is clicked', async () => {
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
      expect(contentHookRegisterMock).toHaveBeenCalled();
    });

    const contentDocument = document.implementation.createHTMLDocument('epub-content');
    const paragraph = contentDocument.createElement('p');
    paragraph.textContent = 'Click target';
    contentDocument.body.appendChild(paragraph);

    registeredContentHook?.(createMockEpubContents(contentDocument).contents);

    const readerShell = document.querySelector('[data-reader-shell="true"]');
    expect(readerShell).toBeInstanceOf(HTMLDivElement);

    act(() => {
      paragraph.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
      }));
    });

    await waitFor(() => {
      expect(document.activeElement).toBe(readerShell);
    });
  });

  it('turns EPUB pages from rendition keydown aliases and space', async () => {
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
      expect(renditionKeydownListener).not.toBeNull();
    });

    prevMock.mockClear();
    nextMock.mockClear();

    act(() => {
      renditionKeydownListener?.(new KeyboardEvent('keydown', {
        key: 'Right',
        bubbles: true,
        cancelable: true,
      }));
      renditionKeydownListener?.(new KeyboardEvent('keydown', {
        key: 'Spacebar',
        bubbles: true,
        cancelable: true,
      }));
      renditionKeydownListener?.(new KeyboardEvent('keydown', {
        key: 'Left',
        bubbles: true,
        cancelable: true,
      }));
    });

    await waitFor(() => {
      expect(nextMock).toHaveBeenCalledTimes(2);
      expect(prevMock).toHaveBeenCalledTimes(1);
    });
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

    fireEvent.click(screen.getByRole('button', { name: '书签备注' }));
    expect(await screen.findByText('当前位置书签备注')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Opening Watch' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const slider = await screen.findByRole('slider');

    themeOverrideMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: '黑体' }));
    await waitFor(() => {
      expect(themeOverrideMock).toHaveBeenLastCalledWith(
        'font-family',
        '"Source Han Sans SC", "Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Hiragino Sans GB", sans-serif',
        true,
      );
    });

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

  it('turns PDF pages from horizontal swipes on the shared reader stage and ignores vertical drags', async () => {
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

    const stage = document.querySelector('.reader-stage');
    expect(stage).toBeInstanceOf(HTMLElement);

    act(() => {
      dispatchTouchGesture(stage as HTMLElement, {
        start: { clientX: 260, clientY: 120 },
        move: { clientX: 190, clientY: 128 },
        end: { clientX: 120, clientY: 132 },
      });
    });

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

    const callCountAfterHorizontalSwipe = updateProgress.mock.calls.length;

    act(() => {
      dispatchTouchGesture(stage as HTMLElement, {
        start: { clientX: 220, clientY: 120 },
        move: { clientX: 208, clientY: 180 },
        end: { clientX: 200, clientY: 250 },
      });
    });

    expect(updateProgress).toHaveBeenCalledTimes(callCountAfterHorizontalSwipe);
  });

  it('turns PDF pages from global reader keyboard shortcut aliases without requiring shell focus', async () => {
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

    fireEvent.keyDown(document, { key: 'Right' });
    fireEvent.keyDown(document, { key: 'Spacebar' });
    fireEvent.keyDown(document, { key: 'Left' });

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
      expect(updateProgress).toHaveBeenCalledWith('book', 'book-1', {
        progress: 0.24,
        position: JSON.stringify({
          kind: 'pdf_page',
          page: 6,
        }),
        is_finished: false,
      });
      expect(updateProgress).toHaveBeenLastCalledWith('book', 'book-1', {
        progress: 0.2,
        position: JSON.stringify({
          kind: 'pdf_page',
          page: 5,
        }),
        is_finished: false,
      });
    });
  });

  it('reclaims shared reader keyboard focus when the PDF reading surface is clicked', async () => {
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

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'PDF Fixture' })).toBeInTheDocument();
    const stage = document.querySelector('.reader-stage');
    const readerShell = document.querySelector('[data-reader-shell="true"]');

    expect(stage).toBeInstanceOf(HTMLElement);
    expect(readerShell).toBeInstanceOf(HTMLDivElement);

    act(() => {
      (stage as HTMLElement).dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
      }));
    });

    await waitFor(() => {
      expect(document.activeElement).toBe(readerShell);
    });
  });

  it('turns PDF pages from pointer drags on the shared reader stage', async () => {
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

    const stage = document.querySelector('.reader-stage');
    expect(stage).toBeInstanceOf(HTMLElement);

    act(() => {
      dispatchPointerGesture(stage as HTMLElement, {
        start: { clientX: 280, clientY: 180 },
        move: { clientX: 190, clientY: 184 },
        end: { clientX: 110, clientY: 188 },
      });
    });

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

  it('applies the selected TXT font family to the shared reader surface', async () => {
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
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('First line\nSecond line\nThird line'));

    renderBookRead();

    expect(await screen.findByRole('heading', { name: 'TXT Fixture' })).toBeInTheDocument();
    expect(await screen.findByText(/First line/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('button', { name: '黑体' }));

    await waitFor(() => {
      expect((document.querySelector('.reader-surface-frame') as HTMLElement).style.getPropertyValue('--reader-text-font-family')).toBe(
        '"Source Han Sans SC", "Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Hiragino Sans GB", sans-serif',
      );
    });
  });
});
