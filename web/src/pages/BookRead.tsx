import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, ReadingProgress } from '../api/client';
import { EmptyState } from '../components/ui';
import { PdfReaderSurface } from '../components/readers/PdfReaderSurface';
import {
  formatReaderBookmarkTime,
  useReaderBookmarks,
} from '../components/readers/useReaderBookmarks';
import {
  ReaderShell,
  type ReaderKeyboardEvent,
  type ReaderNavigation,
  type ReaderPanel,
  type ReaderTheme,
} from '../components/readers/ReaderShell';
import {
  clampPdfPage,
  isSupportedBookReaderFormat,
  parseEpubPosition,
  parsePdfPosition,
  parseTxtPosition,
  pdfProgress,
  serializeEpubPosition,
  serializePdfPosition,
  serializeTxtPosition,
} from '../components/readers/book-reader';
import { loadReaderPreferences, saveReaderPreferences } from '../lib/reader-prefs';
import { useProgressSave } from '../lib/progress-save';
import { installTouchSwipe } from '../components/readers/swipe';
import type { Book as EpubBook, Location, NavItem, Rendition } from 'epubjs';

interface FlattenedEpubTocItem {
  href: string;
  label: string;
  depth: number;
}

type EpubSpreadPreference = 'auto' | 'single' | 'double';

interface EpubViewport {
  width: number;
  height: number;
}

interface EpubContentsSurface {
  document: Document;
  window: Window;
}

type ReaderFontFamily = 'serif' | 'sans';

const READER_FONT_FAMILIES: Record<ReaderFontFamily, {
  label: string;
  stack: string;
}> = {
  serif: {
    label: '衬线',
    stack: '"Source Han Serif SC", "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", "STSong", serif',
  },
  sans: {
    label: '黑体',
    stack: '"Source Han Sans SC", "Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Hiragino Sans GB", sans-serif',
  },
};

const DEFAULT_READER_FONT_FAMILY: ReaderFontFamily = 'serif';
const EPUB_AUTO_SPREAD_MIN_WIDTH = 1180;
const EPUB_AUTO_SPREAD_MIN_ASPECT_RATIO = 1.35;
const EPUB_AUTO_SPREAD_MIN_COLUMN_WIDTH = 540;
const EPUB_AUTO_SPREAD_MAX_FONT_SCALE = 1.1;

const EPUB_THEME_RULES: Record<ReaderTheme, Record<string, Record<string, string>>> = {
  paper: {
    body: {
      color: '#233044',
      'background-color': '#f7f1e7',
      'line-height': '1.78',
      'padding-inline': '4vw',
    },
    'h1, h2, h3, h4, h5, h6': {
      color: '#192232',
    },
    a: {
      color: '#8a481a',
    },
    img: {
      'max-width': '100%',
      height: 'auto',
    },
  },
  sepia: {
    body: {
      color: '#4a2d1e',
      'background-color': '#f4e7d2',
      'line-height': '1.8',
      'padding-inline': '4vw',
    },
    'h1, h2, h3, h4, h5, h6': {
      color: '#3c2415',
    },
    a: {
      color: '#8d4f24',
    },
    img: {
      'max-width': '100%',
      height: 'auto',
    },
  },
  night: {
    body: {
      color: '#e6edf7',
      'background-color': '#0f1724',
      'line-height': '1.82',
      'padding-inline': '4vw',
    },
    'h1, h2, h3, h4, h5, h6': {
      color: '#f7fbff',
    },
    a: {
      color: '#9bd1ff',
    },
    img: {
      'max-width': '100%',
      height: 'auto',
    },
  },
};

function clampZoom(value: number) {
  return Math.min(Math.max(Number(value.toFixed(2)), 0.75), 1.85);
}

function clampTextScale(value: number) {
  return Math.min(Math.max(Number(value.toFixed(2)), 0.9), 1.45);
}

function clampLineHeight(value: number) {
  return Math.min(Math.max(Number(value.toFixed(2)), 1.45), 2.2);
}

function clampColumnWidth(value: number) {
  return Math.min(Math.max(Math.round(value), 34), 58);
}

function clampProgress(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.min(Math.max(Number(value.toFixed(4)), 0), 1);
}

function normalizeEpubHref(href?: string) {
  if (!href) {
    return '';
  }

  return href.split('#')[0].replace(/^\.\//, '').replace(/^\/+/, '');
}

function isActiveEpubHref(currentHref?: string, targetHref?: string) {
  const current = normalizeEpubHref(currentHref);
  const target = normalizeEpubHref(targetHref);

  if (!current || !target) {
    return false;
  }

  return current === target || current.endsWith(target) || target.endsWith(current);
}

function flattenEpubToc(items: NavItem[], depth = 0): FlattenedEpubTocItem[] {
  return items.flatMap((item) => {
    const entry = item.href
      ? [{
        href: item.href,
        label: item.label || item.href,
        depth,
      }]
      : [];

    return entry.concat(flattenEpubToc(item.subitems ?? [], depth + 1));
  });
}

function resolveEpubSectionLabel(items: FlattenedEpubTocItem[], href?: string) {
  return items.find((item) => isActiveEpubHref(href, item.href))?.label;
}

function registerEpubThemes(rendition: Rendition) {
  for (const [theme, rules] of Object.entries(EPUB_THEME_RULES)) {
    rendition.themes.register(`reader-${theme}`, rules);
  }
}

function applyEpubTheme(rendition: Rendition, theme: ReaderTheme) {
  rendition.themes.select(`reader-${theme}`);
}

function applyEpubFontScale(rendition: Rendition, fontScale: number) {
  rendition.themes.fontSize(`${Math.round(fontScale * 100)}%`);
}

function resolveReaderFontStack(fontFamily: ReaderFontFamily) {
  return READER_FONT_FAMILIES[fontFamily].stack;
}

function applyEpubFontFamily(rendition: Rendition, fontFamily: ReaderFontFamily) {
  const stack = resolveReaderFontStack(fontFamily);
  const themes = rendition.themes as typeof rendition.themes & {
    override?: (name: string, value: string, priority?: boolean) => void;
    font?: (value: string) => void;
  };

  if (typeof themes.override === 'function') {
    themes.override('font-family', stack, true);
    return;
  }

  themes.font?.(stack);
}

function resizeEpubRendition(rendition: Rendition, width: number, height: number, target?: string) {
  (rendition as Rendition & {
    resize: (nextWidth?: number, nextHeight?: number, epubCfi?: string) => void;
  }).resize(width, height, target);
}

function readEpubViewport(stage: HTMLDivElement | null): EpubViewport {
  return {
    width: stage?.clientWidth ?? 0,
    height: stage?.clientHeight ?? 0,
  };
}

function sameEpubViewport(previous: EpubViewport, next: EpubViewport) {
  return previous.width === next.width && previous.height === next.height;
}

function resolveEpubSpreadLayout(
  viewport: EpubViewport,
  fontScale: number,
  preference: EpubSpreadPreference,
) {
  const width = Math.max(Math.round(viewport.width), 0);
  const height = Math.max(Math.round(viewport.height), 1);
  const estimatedGap = Math.max(36, Math.round(width / 12));
  const columnWidth = width > 0 ? (width - estimatedGap) / 2 : 0;
  const autoUsesDoubleSpread = (
    width >= EPUB_AUTO_SPREAD_MIN_WIDTH
    && width / height >= EPUB_AUTO_SPREAD_MIN_ASPECT_RATIO
    && columnWidth >= EPUB_AUTO_SPREAD_MIN_COLUMN_WIDTH
    && fontScale <= EPUB_AUTO_SPREAD_MAX_FONT_SCALE
  );

  if (preference === 'single') {
    return {
      spread: 'none' as const,
      effective: 'single' as const,
      minSpreadWidth: EPUB_AUTO_SPREAD_MIN_WIDTH,
    };
  }

  if (preference === 'double') {
    return {
      spread: 'always' as const,
      effective: 'double' as const,
      minSpreadWidth: 0,
    };
  }

  return {
    spread: 'auto' as const,
    effective: autoUsesDoubleSpread ? 'double' as const : 'single' as const,
    minSpreadWidth: EPUB_AUTO_SPREAD_MIN_WIDTH,
  };
}

function resolveEpubProgress(location: Location, epubBook: EpubBook) {
  if (typeof location.start.location === 'number' && location.start.location >= 0) {
    return clampProgress(epubBook.locations.percentageFromLocation(location.start.location));
  }

  if (typeof location.start.percentage === 'number' && Number.isFinite(location.start.percentage)) {
    return clampProgress(location.start.percentage);
  }

  try {
    return clampProgress(epubBook.locations.percentageFromCfi(location.start.cfi));
  } catch {
    return 0;
  }
}

function hydrateEpubLocation(location: Location, epubBook: EpubBook): Location {
  const nextLocation: Location = {
    ...location,
    start: { ...location.start },
    end: { ...location.end },
  };

  if (epubBook.locations.length() > 0) {
    const startLocation = Number(epubBook.locations.locationFromCfi(location.start.cfi) as unknown as number);
    const endLocation = Number(epubBook.locations.locationFromCfi(location.end.cfi) as unknown as number);

    if (startLocation >= 0) {
      nextLocation.start.location = startLocation;
      nextLocation.start.percentage = clampProgress(epubBook.locations.percentageFromLocation(startLocation));
    }

    if (endLocation >= 0) {
      nextLocation.end.location = endLocation;
      nextLocation.end.percentage = clampProgress(epubBook.locations.percentageFromLocation(endLocation));
    }
  }

  return nextLocation;
}

function nextProgressState(bookId: string, previous: ReadingProgress | null, data: {
  progress: number;
  position?: string;
  is_finished: boolean;
}): ReadingProgress {
  return {
    id: previous?.id,
    user_id: previous?.user_id,
    content_type: 'book',
    content_id: bookId,
    started_at: previous?.started_at,
    finished_at: data.is_finished ? previous?.finished_at ?? new Date().toISOString() : undefined,
    updated_at: new Date().toISOString(),
    progress: data.progress,
    position: data.position,
    is_finished: data.is_finished,
  };
}

function ThemeButtons({
  value,
  onChange,
}: {
  value: ReaderTheme;
  onChange: (theme: ReaderTheme) => void;
}) {
  return (
    <div className="reader-segmented-control">
      {([
        ['paper', '纸面'],
        ['sepia', '暖棕'],
        ['night', '夜间'],
      ] as const).map(([theme, label]) => (
        <button
          key={theme}
          type="button"
          className={[
            'button',
            'button-secondary',
            'button-compact',
            'reader-segmented-button',
            value === theme ? 'is-active' : '',
          ].filter(Boolean).join(' ')}
          onClick={() => onChange(theme)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function FontFamilyButtons({
  value,
  onChange,
}: {
  value: ReaderFontFamily;
  onChange: (value: ReaderFontFamily) => void;
}) {
  return (
    <div className="reader-segmented-control">
      {(Object.entries(READER_FONT_FAMILIES) as Array<[ReaderFontFamily, (typeof READER_FONT_FAMILIES)[ReaderFontFamily]]>).map(([fontFamily, config]) => (
        <button
          key={fontFamily}
          type="button"
          className={[
            'button',
            'button-secondary',
            'button-compact',
            'reader-segmented-button',
            value === fontFamily ? 'is-active' : '',
          ].filter(Boolean).join(' ')}
          onClick={() => onChange(fontFamily)}
        >
          {config.label}
        </button>
      ))}
    </div>
  );
}

function EpubSpreadButtons({
  value,
  onChange,
}: {
  value: EpubSpreadPreference;
  onChange: (value: EpubSpreadPreference) => void;
}) {
  return (
    <div className="reader-segmented-control">
      {([
        ['auto', '自动'],
        ['single', '单页'],
        ['double', '双页'],
      ] as const).map(([mode, label]) => (
        <button
          key={mode}
          type="button"
          className={[
            'button',
            'button-secondary',
            'button-compact',
            'reader-segmented-button',
            value === mode ? 'is-active' : '',
          ].filter(Boolean).join(' ')}
          onClick={() => onChange(mode)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function formatBookBookmarkLabel(book: Book, position: string, epubToc: FlattenedEpubTocItem[]) {
  if (book.format === 'epub') {
    const epubPosition = parseEpubPosition(position);
    const sectionLabel = resolveEpubSectionLabel(epubToc, epubPosition?.href);
    if (sectionLabel) {
      return sectionLabel;
    }
    if (typeof epubPosition?.location === 'number') {
      return `位置 ${epubPosition.location + 1}`;
    }
    return '已保存位置';
  }

  if (book.format === 'pdf') {
    const pdfPosition = parsePdfPosition(position);
    return pdfPosition ? `第 ${pdfPosition.page} 页` : '第 1 页';
  }

  const txtPosition = parseTxtPosition(position);
  return txtPosition ? `${Math.round(txtPosition.scroll_ratio * 100)}%` : '文件开头';
}

export default function BookRead() {
  const { bookId } = useParams<{ bookId: string }>();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const txtStageRef = useRef<HTMLDivElement | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const epubBookRef = useRef<EpubBook | null>(null);
  const epubLocationRef = useRef<Location | null>(null);
  const epubInitialDisplayReadyRef = useRef(false);
  const txtRestoredRef = useRef(false);
  const epubThemeRef = useRef<ReaderTheme>('paper');
  const epubFontScaleRef = useRef(1);
  const epubFontFamilyRef = useRef<ReaderFontFamily>(DEFAULT_READER_FONT_FAMILY);
  const epubSpreadPreferenceRef = useRef<EpubSpreadPreference>('auto');

  const [book, setBook] = useState<Book | null>(null);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [initialEpubCfi, setInitialEpubCfi] = useState<string | undefined>();
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [pdfJumpPage, setPdfJumpPage] = useState('1');
  const initialPrefs = loadReaderPreferences();
  const [pdfZoom, setPdfZoom] = useState(initialPrefs.pdfZoom);
  const [epubToc, setEpubToc] = useState<FlattenedEpubTocItem[]>([]);
  const [epubTocQuery, setEpubTocQuery] = useState('');
  const [epubLocationCount, setEpubLocationCount] = useState(0);
  const [epubFontScale, setEpubFontScale] = useState(initialPrefs.epubFontScale);
  const [epubSpreadPreference, setEpubSpreadPreference] = useState<EpubSpreadPreference>(initialPrefs.epubSpread);
  const [epubViewport, setEpubViewport] = useState<EpubViewport>({ width: 0, height: 0 });
  const [txtContent, setTxtContent] = useState('');
  const [readerFontFamily, setReaderFontFamily] = useState<ReaderFontFamily>(initialPrefs.fontFamily);
  const [textScale, setTextScale] = useState(initialPrefs.textScale);
  const [textLineHeight, setTextLineHeight] = useState(initialPrefs.lineHeight);
  const [textColumnWidth, setTextColumnWidth] = useState(initialPrefs.columnWidth);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>(initialPrefs.theme);
  const [loading, setLoading] = useState(true);
  const [readerLoading, setReaderLoading] = useState(false);
  const [error, setError] = useState('');
  const [bookmarkNote, setBookmarkNote] = useState('');
  const epubViewportReady = epubViewport.width > 0 && epubViewport.height > 0;
  const { saveError, saveProgress, retrySave } = useProgressSave('book', bookId);

  useEffect(() => {
    saveReaderPreferences({
      ...loadReaderPreferences(),
      theme: readerTheme,
      fontFamily: readerFontFamily,
      textScale,
      lineHeight: textLineHeight,
      columnWidth: textColumnWidth,
      epubFontScale,
      epubSpread: epubSpreadPreference,
      pdfZoom,
    });
  }, [epubFontScale, epubSpreadPreference, pdfZoom, readerFontFamily, readerTheme, textColumnWidth, textLineHeight, textScale]);

  const {
    bookmarks,
    loading: bookmarksLoading,
    saving: bookmarksSaving,
    error: bookmarksError,
    addBookmark,
    removeBookmark,
  } = useReaderBookmarks('book', bookId);

  epubThemeRef.current = readerTheme;
  epubFontScaleRef.current = epubFontScale;
  epubFontFamilyRef.current = readerFontFamily;
  epubSpreadPreferenceRef.current = epubSpreadPreference;

  useEffect(() => {
    let active = true;

    async function load() {
      if (!bookId) {
        return;
      }

      setLoading(true);
      setError('');
      try {
        const [bookResponse, progressResponse] = await Promise.all([
          api.getBook(bookId),
          api.getProgress('book', bookId),
        ]);
        if (!active) {
          return;
        }

        setBook(bookResponse);
        setProgress(progressResponse);
        setInitialEpubCfi(parseEpubPosition(progressResponse.position)?.cfi);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '加载阅读器失败');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [bookId]);

  useEffect(() => {
    if (!book || book.format !== 'pdf') {
      setPdfPage(1);
      setPdfPageCount(0);
      setPdfJumpPage('1');
      return;
    }

    setPdfPageCount(book.page_count ?? 0);
  }, [book]);

  useEffect(() => {
    if (!book || book.format !== 'pdf') {
      return;
    }

    const restoredPage = parsePdfPosition(progress?.position)?.page ?? 1;
    const nextPage = clampPdfPage(restoredPage, book.page_count);
    setPdfPage(nextPage);
    setPdfJumpPage(String(nextPage));
  }, [book, progress?.position]);

  useEffect(() => {
    if (pdfPageCount > 0) {
      setPdfPage((currentPage) => clampPdfPage(currentPage, pdfPageCount));
    }
  }, [pdfPageCount]);

  useEffect(() => {
    setPdfJumpPage(String(pdfPage));
  }, [pdfPage]);

  useEffect(() => {
    txtRestoredRef.current = false;
    setTxtContent('');
  }, [book?.id, book?.format]);

  useEffect(() => {
    if (book?.format !== 'epub') {
      setEpubToc([]);
      setEpubLocationCount(0);
      setEpubViewport({ width: 0, height: 0 });
      epubBookRef.current = null;
      epubLocationRef.current = null;
      epubInitialDisplayReadyRef.current = false;
    }
  }, [book?.format]);

  useEffect(() => {
    if (book?.format !== 'epub') {
      return undefined;
    }

    const stage = stageRef.current;
    if (!stage) {
      return undefined;
    }

    function syncViewport() {
      const nextViewport = readEpubViewport(stage);
      setEpubViewport((previous) => (sameEpubViewport(previous, nextViewport) ? previous : nextViewport));
    }

    syncViewport();
    window.addEventListener('resize', syncViewport);

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        window.removeEventListener('resize', syncViewport);
      };
    }

    const observer = new ResizeObserver(() => syncViewport());
    observer.observe(stage);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncViewport);
    };
  }, [book?.format]);

  useEffect(() => {
    let active = true;
    let epubBook: EpubBook | null = null;
    let rendition: Rendition | null = null;
    const detachContentSwipes = new Set<() => void>();
    const detachContentFocuses = new Set<() => void>();
    const detachRenditionEvents = new Set<() => void>();

    async function mountEpubReader() {
      if (!bookId || !book || book.format !== 'epub' || !stageRef.current || !epubViewportReady) {
        return;
      }

      setReaderLoading(true);
      setError('');

      try {
        const { default: openEpub } = await import('epubjs');
        const response = await fetch(authUrl(`/api/v1/books/${bookId}/stream`));
        if (!response.ok) {
          throw new Error(`读取 EPUB 文件失败（${response.status}）`);
        }

        const archiveBuffer = await response.arrayBuffer();
        if (!active) {
          return;
        }

        await new Promise<void>((resolve) => {
          window.requestAnimationFrame(() => resolve());
        });
        if (!active) {
          return;
        }

        const initialViewport = readEpubViewport(stageRef.current);
        const initialSpreadLayout = resolveEpubSpreadLayout(
          initialViewport,
          epubFontScaleRef.current,
          epubSpreadPreferenceRef.current,
        );
        const initialWidth = Math.max(initialViewport.width, 1);
        const initialHeight = Math.max(initialViewport.height, 1);

        epubBook = openEpub(archiveBuffer);
        epubBookRef.current = epubBook;
        epubInitialDisplayReadyRef.current = false;
        rendition = epubBook.renderTo(stageRef.current, {
          manager: 'default',
          width: initialWidth,
          height: initialHeight,
          flow: 'paginated',
          spread: initialSpreadLayout.spread,
          minSpreadWidth: initialSpreadLayout.minSpreadWidth,
        });
        renditionRef.current = rendition;
        registerEpubThemes(rendition);
        applyEpubTheme(rendition, epubThemeRef.current);
        applyEpubFontScale(rendition, epubFontScaleRef.current);
        applyEpubFontFamily(rendition, epubFontFamilyRef.current);

        function focusReaderShell() {
          const readerShell = window.document.querySelector('[data-reader-shell="true"]');
          if (readerShell instanceof HTMLElement) {
            readerShell.focus({ preventScroll: true });
          }
        }

        function forwardEmbeddedKeyDown(event: KeyboardEvent) {
          const forwarded = new KeyboardEvent('keydown', {
            key: event.key,
            code: event.code,
            altKey: event.altKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey,
            bubbles: true,
            cancelable: true,
          });

          const notCancelled = window.document.dispatchEvent(forwarded);
          if (!notCancelled || forwarded.defaultPrevented) {
            event.preventDefault();
          }
        }

        rendition.hooks.content.register((contents: EpubContentsSurface) => {
          const frameElement = contents.window.frameElement instanceof HTMLIFrameElement
            ? contents.window.frameElement
            : null;
          const detachSwipe = installTouchSwipe(contents.document, {
            onPrevious: () => {
              void stepEpubPage(-1);
            },
            onNext: () => {
              void stepEpubPage(1);
            },
          });
          detachContentSwipes.add(detachSwipe);
          if (frameElement) {
            detachContentSwipes.add(installTouchSwipe(frameElement, {
              onPrevious: () => {
                void stepEpubPage(-1);
              },
              onNext: () => {
                void stepEpubPage(1);
              },
            }));
          }

          let focusTimer: number | null = null;
          function focusReaderSurface() {
            if (focusTimer !== null) {
              window.clearTimeout(focusTimer);
            }

            focusTimer = window.setTimeout(() => {
              focusTimer = null;
              focusReaderShell();
            }, 0);
          }

          function forwardContentKeyDown(event: KeyboardEvent) {
            forwardEmbeddedKeyDown(event);
          }

          contents.document.addEventListener('focusin', focusReaderSurface, true);
          contents.document.addEventListener('mousedown', focusReaderSurface, true);
          contents.document.addEventListener('click', focusReaderSurface, true);
          contents.document.addEventListener('touchstart', focusReaderSurface, true);
          contents.document.addEventListener('touchend', focusReaderSurface, true);
          contents.document.addEventListener('keydown', forwardContentKeyDown, true);
          contents.window.addEventListener('focus', focusReaderSurface, true);
          contents.window.addEventListener('keydown', forwardContentKeyDown, true);
          if (frameElement) {
            frameElement.addEventListener('mousedown', focusReaderSurface, true);
            frameElement.addEventListener('focus', focusReaderSurface, true);
          }
          focusReaderSurface();
          detachContentFocuses.add(() => {
            contents.document.removeEventListener('focusin', focusReaderSurface, true);
            contents.document.removeEventListener('mousedown', focusReaderSurface, true);
            contents.document.removeEventListener('click', focusReaderSurface, true);
            contents.document.removeEventListener('touchstart', focusReaderSurface, true);
            contents.document.removeEventListener('touchend', focusReaderSurface, true);
            contents.document.removeEventListener('keydown', forwardContentKeyDown, true);
            contents.window.removeEventListener('focus', focusReaderSurface, true);
            contents.window.removeEventListener('keydown', forwardContentKeyDown, true);
            if (frameElement) {
              frameElement.removeEventListener('mousedown', focusReaderSurface, true);
              frameElement.removeEventListener('focus', focusReaderSurface, true);
            }
            if (focusTimer !== null) {
              window.clearTimeout(focusTimer);
            }
          });
        });

        rendition.on('keydown', forwardEmbeddedKeyDown);
        detachRenditionEvents.add(() => {
          (
            rendition as Rendition & {
              off?: (event: string, listener: (event: KeyboardEvent) => void) => void;
            } | null
          )?.off?.('keydown', forwardEmbeddedKeyDown);
        });

        rendition.on('relocated', (location: Location) => {
          if (!active || !epubBook) {
            return;
          }

          const persistedLocation = hydrateEpubLocation(location, epubBook);
          const progressValue = resolveEpubProgress(persistedLocation, epubBook);
          epubLocationRef.current = persistedLocation;

          const payload = {
            progress: progressValue,
            position: serializeEpubPosition(persistedLocation),
            is_finished: progressValue >= 0.99,
          };

          setProgress((previous) => nextProgressState(bookId, previous, payload));
          void saveProgress(payload);
        });

        await epubBook.ready;
        if (!active) {
          return;
        }

        setEpubToc(flattenEpubToc(epubBook.navigation?.toc ?? []));
        await rendition.display(initialEpubCfi);
        if (!active) {
          return;
        }

        epubInitialDisplayReadyRef.current = true;
        void epubBook.locations.generate(160).then(() => {
          if (!active || !epubBook) {
            return;
          }

          setEpubLocationCount(epubBook.locations.length());

          if (!rendition?.location) {
            return;
          }

          const hydratedLocation = hydrateEpubLocation(rendition.location, epubBook);
          epubLocationRef.current = hydratedLocation;
          const progressValue = resolveEpubProgress(hydratedLocation, epubBook);
          const payload = {
            progress: progressValue,
            position: serializeEpubPosition(hydratedLocation),
            is_finished: progressValue >= 0.99,
          };

          setProgress((previous) => nextProgressState(bookId, previous, payload));
          void saveProgress(payload);
        }).catch(() => undefined);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '打开 EPUB 失败');
        }
      } finally {
        if (active) {
          setReaderLoading(false);
        }
      }
    }

    void mountEpubReader();

    return () => {
      active = false;
      epubInitialDisplayReadyRef.current = false;
      for (const detachSwipe of detachContentSwipes) {
        detachSwipe();
      }
      detachContentSwipes.clear();
      for (const detachContentFocus of detachContentFocuses) {
        detachContentFocus();
      }
      detachContentFocuses.clear();
      for (const detachRenditionEvent of detachRenditionEvents) {
        detachRenditionEvent();
      }
      detachRenditionEvents.clear();
      rendition?.destroy();
      epubBook?.destroy();
      renditionRef.current = null;
      epubBookRef.current = null;
      epubLocationRef.current = null;
    };
  }, [book, bookId, epubViewportReady, initialEpubCfi, saveProgress]);

  useEffect(() => {
    if (book?.format !== 'epub' || !renditionRef.current) {
      return;
    }

    applyEpubTheme(renditionRef.current, readerTheme);
  }, [book?.format, readerTheme]);

  useEffect(() => {
    if (book?.format !== 'epub' || !renditionRef.current) {
      return;
    }

    applyEpubFontScale(renditionRef.current, epubFontScale);
    applyEpubFontFamily(renditionRef.current, readerFontFamily);

    if (!epubInitialDisplayReadyRef.current) {
      return;
    }

    const spreadLayout = resolveEpubSpreadLayout(epubViewport, epubFontScale, epubSpreadPreference);
    const restoredTarget = epubLocationRef.current?.start.cfi ?? initialEpubCfi;
    renditionRef.current.flow('paginated');
    renditionRef.current.spread(spreadLayout.spread, spreadLayout.minSpreadWidth);
    if (epubViewport.width > 0 && epubViewport.height > 0) {
      resizeEpubRendition(renditionRef.current, epubViewport.width, epubViewport.height, restoredTarget);
      return;
    }

    if (restoredTarget) {
      void renditionRef.current.display(restoredTarget);
    }
  }, [book?.format, epubFontScale, epubSpreadPreference, epubViewport, initialEpubCfi, readerFontFamily]);

  useEffect(() => {
    let active = true;

    async function loadTxtContent() {
      if (!bookId || !book || book.format !== 'txt') {
        return;
      }

      setReaderLoading(true);
      setError('');

      try {
        const response = await fetch(authUrl(`/api/v1/books/${bookId}/stream`));
        if (!response.ok) {
          throw new Error(`读取 TXT 文件失败（${response.status}）`);
        }

        const text = await response.text();
        if (!active) {
          return;
        }
        setTxtContent(text);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '加载 TXT 阅读器失败');
        }
      } finally {
        if (active) {
          setReaderLoading(false);
        }
      }
    }

    void loadTxtContent();
    return () => {
      active = false;
    };
  }, [book, bookId]);

  useEffect(() => {
    if (!book || book.format !== 'txt' || !txtContent || !txtStageRef.current || txtRestoredRef.current) {
      return;
    }

    const scrollRatio = parseTxtPosition(progress?.position)?.scroll_ratio ?? 0;
    const stage = txtStageRef.current;
    const maxScroll = Math.max(stage.scrollHeight - stage.clientHeight, 0);
    stage.scrollTop = maxScroll * scrollRatio;
    txtRestoredRef.current = true;
  }, [book, progress?.position, txtContent]);

  async function persistProgress(data: { progress: number; position?: string; is_finished: boolean }) {
    if (!bookId) {
      return;
    }

    setProgress((previous) => nextProgressState(bookId, previous, data));
    await saveProgress(data);
  }

  async function goToPdfPage(nextPage: number) {
    if (!bookId || !book || book.format !== 'pdf') {
      return;
    }

    const effectivePageCount = pdfPageCount || book.page_count;
    const page = clampPdfPage(nextPage, effectivePageCount);
    const payload = {
      progress: pdfProgress(page, effectivePageCount),
      position: serializePdfPosition(page),
      is_finished: !!effectivePageCount && page >= effectivePageCount,
    };

    setPdfPage(page);
    await persistProgress(payload);
  }

  function handleTxtScroll() {
    if (!bookId || !book || book.format !== 'txt' || !txtStageRef.current) {
      return;
    }

    const stage = txtStageRef.current;
    const maxScroll = Math.max(stage.scrollHeight - stage.clientHeight, 0);
    const scrollRatio = maxScroll > 0 ? clampProgress(stage.scrollTop / maxScroll) : 0;
    const payload = {
      progress: scrollRatio,
      position: serializeTxtPosition(scrollRatio),
      is_finished: scrollRatio >= 0.99,
    };

    setProgress((previous) => nextProgressState(bookId, previous, payload));
    void saveProgress(payload);
  }

  function scrollTxtByViewport(direction: 1 | -1) {
    if (!txtStageRef.current) {
      return;
    }

    txtStageRef.current.scrollBy({
      top: txtStageRef.current.clientHeight * 0.85 * direction,
      behavior: 'smooth',
    });
  }

  async function goToEpubTarget(target?: string) {
    if (!target || !renditionRef.current) {
      return;
    }

    await renditionRef.current.display(target);
  }

  async function stepEpubPage(direction: 1 | -1) {
    const rendition = renditionRef.current;

    if (!rendition) {
      return;
    }

    if (direction > 0) {
      await rendition.next();
      return;
    }

    await rendition.prev();
  }

  function handleReaderKeyDown(event: ReaderKeyboardEvent) {
    const key = event.key;

    if (book?.format === 'epub' && (key === '+' || key === '=')) {
      event.preventDefault();
      setEpubFontScale((currentScale) => clampTextScale(currentScale + 0.05));
      return true;
    }

    if (book?.format === 'epub' && key === '-') {
      event.preventDefault();
      setEpubFontScale((currentScale) => clampTextScale(currentScale - 0.05));
      return true;
    }

    if (book?.format === 'pdf' && (key === '+' || key === '=')) {
      event.preventDefault();
      setPdfZoom((currentZoom) => clampZoom(currentZoom + 0.1));
      return true;
    }

    if (book?.format === 'pdf' && key === '-') {
      event.preventDefault();
      setPdfZoom((currentZoom) => clampZoom(currentZoom - 0.1));
      return true;
    }

    if (book?.format === 'txt' && (key === '+' || key === '=')) {
      event.preventDefault();
      setTextScale((currentScale) => clampTextScale(currentScale + 0.05));
      return true;
    }

    if (book?.format === 'txt' && key === '-') {
      event.preventDefault();
      setTextScale((currentScale) => clampTextScale(currentScale - 0.05));
      return true;
    }

    return false;
  }

  if (loading) {
    return <div className="reader-loading-screen"><p className="muted-copy">正在打开阅读器…</p></div>;
  }

  if (!book || !bookId) {
    return (
      <div className="reader-loading-screen">
        <EmptyState title="未找到书籍" description="当前书籍记录不可用，暂时无法进入阅读。" />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  if (!isSupportedBookReaderFormat(book.format)) {
    return (
      <div className="reader-loading-screen">
        <EmptyState
          title="当前格式暂不支持阅读"
          description="这个阅读器目前只支持 EPUB、PDF 和 TXT，请返回详情页使用文件访问入口。"
        />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  const streamUrl = authUrl(`/api/v1/books/${bookId}/stream`);
  const epubPosition = parseEpubPosition(progress?.position);
  const txtPosition = parseTxtPosition(progress?.position);
  const effectivePdfPageCount = pdfPageCount || book.page_count || 0;
  const effectivePdfProgress = effectivePdfPageCount
    ? pdfProgress(pdfPage, effectivePdfPageCount)
    : (progress?.progress ?? 0);
  const epubProgress = epubPosition?.percentage ?? progress?.progress ?? 0;
  const epubSpreadLayout = resolveEpubSpreadLayout(epubViewport, epubFontScale, epubSpreadPreference);
  const epubSpreadStatusCopy = epubSpreadPreference === 'auto'
    ? (epubSpreadLayout.effective === 'double'
      ? '当前窗口使用双页分栏。'
      : '当前窗口保持单页分栏。')
    : (epubSpreadPreference === 'double'
      ? '当前会话已固定双页分栏。'
      : '当前会话已固定单页分栏。');

  const currentProgressLabel = book.format === 'epub'
    ? (epubProgress > 0 ? `${Math.round(epubProgress * 100)}%` : '未开始')
    : book.format === 'pdf'
      ? (effectivePdfPageCount ? `第 ${pdfPage} / ${effectivePdfPageCount} 页` : `第 ${pdfPage} 页`)
      : (txtPosition ? `${Math.round(txtPosition.scroll_ratio * 100)}%` : '文件开头');
  const notedBookmarks = bookmarks.filter((bookmark) => bookmark.note?.trim());
  const filteredEpubToc = epubTocQuery.trim()
    ? epubToc.filter((item) => item.label.toLowerCase().includes(epubTocQuery.trim().toLowerCase()))
    : epubToc;

  function currentBookmarkPosition() {
    if (!book) {
      return '';
    }

    if (book.format === 'epub') {
      if (epubLocationRef.current) {
        return serializeEpubPosition(epubLocationRef.current);
      }
      return progress?.position || '';
    }

    if (book.format === 'pdf') {
      return serializePdfPosition(pdfPage);
    }

    const stage = txtStageRef.current;
    if (stage) {
      const maxScroll = Math.max(stage.scrollHeight - stage.clientHeight, 0);
      const scrollRatio = maxScroll > 0 ? clampProgress(stage.scrollTop / maxScroll) : 0;
      return serializeTxtPosition(scrollRatio);
    }

    return progress?.position || serializeTxtPosition(0);
  }

  async function goToStoredBookmark(position: string) {
    if (!book) {
      return;
    }

    if (book.format === 'epub') {
      const bookmarkPosition = parseEpubPosition(position);
      if (bookmarkPosition?.cfi && renditionRef.current) {
        await renditionRef.current.display(bookmarkPosition.cfi);
        return;
      }
      if (bookmarkPosition?.href) {
        await goToEpubTarget(bookmarkPosition.href);
      }
      return;
    }

    if (book.format === 'pdf') {
      await goToPdfPage(parsePdfPosition(position)?.page ?? 1);
      return;
    }

    const scrollRatio = parseTxtPosition(position)?.scroll_ratio ?? 0;
    if (!txtStageRef.current) {
      return;
    }

    const stage = txtStageRef.current;
    const maxScroll = Math.max(stage.scrollHeight - stage.clientHeight, 0);
    stage.scrollTo({
      top: maxScroll * scrollRatio,
      behavior: 'smooth',
    });
  }

  async function handleCreateBookmark(note = '') {
    const position = currentBookmarkPosition();
    if (!position) {
      return;
    }

    const created = await addBookmark(position, note);
    if (created) {
      setBookmarkNote('');
    }
  }

  let readerContent: ReactNode;
  let navigation: ReaderNavigation | undefined;
  let leftPanel: ReaderPanel | undefined;
  let rightPanels: ReaderPanel[] = [];
  let settingsPanelContent: ReactNode;
  let surfaceStyle: CSSProperties = {
    '--reader-content-max': '82rem',
  } as CSSProperties;

  if (book.format === 'epub') {
    const epubProgressLabel = epubProgress > 0 ? `${Math.round(epubProgress * 100)}%` : '书籍开头';

    surfaceStyle = {
      '--reader-content-max': epubSpreadLayout.effective === 'double' ? '96rem' : '82rem',
      '--reader-epub-height': '100%',
    } as CSSProperties;
    readerContent = <div ref={stageRef} className="epub-stage" />;
    navigation = {
      mode: 'paged' as const,
      positionLabel: epubProgressLabel,
      progressValue: epubProgress,
      progressLabel: `${Math.round(epubProgress * 100)}%`,
      helperLabel: '方向键 / Space 翻页，L 目录，N/B/S 右栏',
      previousLabel: '上一页',
      nextLabel: '下一页',
      canPrevious: true,
      canNext: true,
      onPrevious: () => stepEpubPage(-1),
      onNext: () => stepEpubPage(1),
    };
    leftPanel = {
      id: 'location',
      label: '目录',
      content: (
        <div className="reader-panel-toc-layout">
          <section className="reader-panel-section reader-panel-section-fill">
            {filteredEpubToc.length > 0 ? (
              <div className="reader-outline-list" role="list">
                {filteredEpubToc.map((item) => {
                  const isActive = isActiveEpubHref(epubPosition?.href, item.href);

                  return (
                    <button
                      key={`${item.href}-${item.depth}`}
                      type="button"
                      className={[
                        'reader-outline-button',
                        `reader-outline-depth-${Math.min(item.depth, 3)}`,
                        isActive ? 'is-active' : '',
                      ].filter(Boolean).join(' ')}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => void goToEpubTarget(item.href)}
                    >
                      <span className="reader-outline-label">{item.label}</span>
                      {isActive ? <span className="reader-outline-marker" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="reader-panel-empty">
                {epubTocQuery.trim() ? '没有匹配的目录项。' : '当前 EPUB 没有可跳转目录。'}
              </p>
            )}
          </section>
          <div className="reader-panel-toc-footer">
            <label className="reader-field">
              <span className="visually-hidden">搜索目录</span>
              <input
                value={epubTocQuery}
                onChange={(event) => setEpubTocQuery(event.target.value)}
                placeholder="搜索目录"
                aria-label="搜索目录"
              />
            </label>
            <p className="reader-panel-copy">
              {epubLocationCount > 0 ? `当前位置 ${Math.round(epubProgress * 100)}%` : '位置映射生成中…'}
            </p>
          </div>
        </div>
      ),
    };
    settingsPanelContent = (
      <div className="reader-panel-stack">
        <section className="reader-panel-section">
          <p className="reader-panel-copy">这些设置保存在本机，不会随账号同步。</p>
          <h3 className="reader-section-title">主题</h3>
          <ThemeButtons value={readerTheme} onChange={setReaderTheme} />
        </section>
        <section className="reader-panel-section">
          <h3 className="reader-section-title">分页</h3>
          <EpubSpreadButtons value={epubSpreadPreference} onChange={setEpubSpreadPreference} />
          <p className="reader-panel-copy">{epubSpreadStatusCopy}</p>
        </section>
        <section className="reader-panel-section">
          <h3 className="reader-section-title">排版</h3>
          <div className="reader-setting-group">
            <span className="reader-setting-label">字体</span>
            <FontFamilyButtons value={readerFontFamily} onChange={setReaderFontFamily} />
          </div>
          <label className="reader-range-field">
            <span>{`字号 ${Math.round(epubFontScale * 100)}%`}</span>
            <input
              type="range"
              min="0.9"
              max="1.45"
              step="0.05"
              value={epubFontScale}
              onChange={(event) => setEpubFontScale(clampTextScale(Number(event.target.value)))}
            />
          </label>
        </section>
      </div>
    );
  } else if (book.format === 'pdf') {
    readerContent = (
      <PdfReaderSurface
        title={book.title}
        src={streamUrl}
        page={pdfPage}
        zoom={pdfZoom}
        pageCountHint={book.page_count}
        onPageCountChange={setPdfPageCount}
      />
    );
    navigation = {
      mode: 'paged' as const,
      positionLabel: effectivePdfPageCount ? `第 ${pdfPage} / ${effectivePdfPageCount} 页` : `第 ${pdfPage} 页`,
      progressValue: effectivePdfProgress,
      progressLabel: `${Math.round(effectivePdfProgress * 100)}%`,
      helperLabel: '方向键 / Space 翻页，B/S 右栏',
      previousLabel: '上一页',
      nextLabel: '下一页',
      canPrevious: pdfPage > 1,
      canNext: !effectivePdfPageCount || pdfPage < effectivePdfPageCount,
      onPrevious: () => goToPdfPage(pdfPage - 1),
      onNext: () => goToPdfPage(pdfPage + 1),
    };
    leftPanel = {
      id: 'location',
      label: '位置',
      content: (
        <div className="reader-panel-stack">
          <section className="reader-panel-section">
            <form
              className="reader-inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                void goToPdfPage(Number(pdfJumpPage));
              }}
            >
              <label className="reader-field">
                <span>跳转页码</span>
                <input
                  value={pdfJumpPage}
                  onChange={(event) => setPdfJumpPage(event.target.value)}
                  inputMode="numeric"
                  aria-label="跳转 PDF 页码"
                />
              </label>
              <button type="submit" className="button button-primary button-compact">
                跳转
              </button>
            </form>
          </section>
          <section className="reader-panel-section">
            <dl className="reader-stat-list">
              <div>
                <dt>当前页</dt>
                <dd>{effectivePdfPageCount ? `第 ${pdfPage} / ${effectivePdfPageCount} 页` : `第 ${pdfPage} 页`}</dd>
              </div>
              <div>
                <dt>进度</dt>
                <dd>{`${Math.round(effectivePdfProgress * 100)}%`}</dd>
              </div>
              <div>
                <dt>缩放</dt>
                <dd>{`${Math.round(pdfZoom * 100)}%`}</dd>
              </div>
            </dl>
          </section>
        </div>
      ),
    };
    settingsPanelContent = (
      <div className="reader-panel-stack">
        <section className="reader-panel-section">
          <p className="reader-panel-copy">这些设置保存在本机，不会随账号同步。</p>
          <h3 className="reader-section-title">主题</h3>
          <ThemeButtons value={readerTheme} onChange={setReaderTheme} />
        </section>
        <section className="reader-panel-section">
          <h3 className="reader-section-title">缩放</h3>
          <label className="reader-range-field">
            <span>{`${Math.round(pdfZoom * 100)}%`}</span>
            <input
              type="range"
              min="0.75"
              max="1.85"
              step="0.05"
              value={pdfZoom}
              onChange={(event) => setPdfZoom(clampZoom(Number(event.target.value)))}
            />
          </label>
          <div className="inline-actions">
            <button type="button" className="button button-secondary button-compact" onClick={() => setPdfZoom((currentZoom) => clampZoom(currentZoom - 0.1))}>
              缩小
            </button>
            <button type="button" className="button button-secondary button-compact" onClick={() => setPdfZoom((currentZoom) => clampZoom(currentZoom + 0.1))}>
              放大
            </button>
          </div>
        </section>
      </div>
    );
  } else {
    surfaceStyle = {
      '--reader-content-max': '54rem',
      '--reader-text-width': `${textColumnWidth}rem`,
      '--reader-text-scale': String(textScale),
      '--reader-text-line-height': String(textLineHeight),
      '--reader-text-font-family': resolveReaderFontStack(readerFontFamily),
    } as CSSProperties;
    readerContent = (
      <div
        ref={txtStageRef}
        className="txt-stage"
        onScroll={handleTxtScroll}
        aria-label="TXT 阅读器"
        data-testid="txt-reader-surface"
      >
        <pre className="txt-stage-content">{txtContent || '当前文件没有可显示的文本内容。'}</pre>
      </div>
    );
    const txtStage = txtStageRef.current;
    const txtCanScroll = !!txtStage && txtStage.scrollHeight - txtStage.clientHeight > 1;
    const txtProgressUnknown = !!txtContent && !txtCanScroll;
    navigation = {
      mode: 'scroll' as const,
      positionLabel: txtProgressUnknown ? '全文可见' : (txtPosition ? `${Math.round(txtPosition.scroll_ratio * 100)}%` : '文件开头'),
      progressValue: txtProgressUnknown ? undefined : (txtPosition?.scroll_ratio ?? progress?.progress ?? 0),
      progressLabel: txtProgressUnknown ? '位置可用、百分比未知' : `${Math.round((txtPosition?.scroll_ratio ?? progress?.progress ?? 0) * 100)}%`,
      helperLabel: 'Space / Shift+Space 滚动，N/B/S 右栏',
      previousLabel: '上一段',
      nextLabel: '下一段',
      canPrevious: true,
      canNext: true,
      onPrevious: () => scrollTxtByViewport(-1),
      onNext: () => scrollTxtByViewport(1),
    };
    leftPanel = {
      id: 'location',
      label: '位置',
      content: (
        <div className="reader-panel-stack">
          <section className="reader-panel-section">
            <dl className="reader-stat-list">
              <div>
                <dt>滚动位置</dt>
                <dd>{txtPosition ? `${Math.round(txtPosition.scroll_ratio * 100)}%` : '文件开头'}</dd>
              </div>
              <div>
                <dt>进度</dt>
                <dd>{`${Math.round((progress?.progress ?? 0) * 100)}%`}</dd>
              </div>
            </dl>
          </section>
        </div>
      ),
    };
    settingsPanelContent = (
      <div className="reader-panel-stack">
        <section className="reader-panel-section">
          <p className="reader-panel-copy">这些设置保存在本机，不会随账号同步。</p>
          <h3 className="reader-section-title">主题</h3>
          <ThemeButtons value={readerTheme} onChange={setReaderTheme} />
        </section>
        <section className="reader-panel-section">
          <h3 className="reader-section-title">排版</h3>
          <div className="reader-setting-group">
            <span className="reader-setting-label">字体</span>
            <FontFamilyButtons value={readerFontFamily} onChange={setReaderFontFamily} />
          </div>
          <label className="reader-range-field">
            <span>{`字号 ${Math.round(textScale * 100)}%`}</span>
            <input
              type="range"
              min="0.9"
              max="1.45"
              step="0.05"
              value={textScale}
              onChange={(event) => setTextScale(clampTextScale(Number(event.target.value)))}
            />
          </label>
          <label className="reader-range-field">
            <span>{`行高 ${textLineHeight.toFixed(2)}`}</span>
            <input
              type="range"
              min="1.45"
              max="2.2"
              step="0.05"
              value={textLineHeight}
              onChange={(event) => setTextLineHeight(clampLineHeight(Number(event.target.value)))}
            />
          </label>
          <label className="reader-range-field">
            <span>{`栏宽 ${textColumnWidth}rem`}</span>
            <input
              type="range"
              min="34"
              max="58"
              step="1"
              value={textColumnWidth}
              onChange={(event) => setTextColumnWidth(clampColumnWidth(Number(event.target.value)))}
            />
          </label>
        </section>
      </div>
    );
  }

  const notesPanelContent = (
    <div className="reader-panel-stack">
      <section className="reader-panel-section">
        <label className="reader-note-field">
          <span>当前位置书签备注</span>
          <textarea
            value={bookmarkNote}
            onChange={(event) => setBookmarkNote(event.target.value)}
            placeholder="写一句要记住的话"
          />
        </label>
        <div className="inline-actions">
          <button
            type="button"
            className="button button-primary button-compact"
            onClick={() => void handleCreateBookmark(bookmarkNote.trim())}
            disabled={!bookmarkNote.trim() || bookmarksSaving}
          >
            {bookmarksSaving ? '保存中…' : '保存书签备注'}
          </button>
        </div>
      </section>
      <section className="reader-panel-section">
        {bookmarksLoading ? (
          <p className="reader-panel-copy">正在读取书签备注…</p>
        ) : notedBookmarks.length === 0 ? (
          <p className="reader-panel-empty">还没有书签备注。</p>
        ) : (
          <div className="reader-bookmark-list">
            {notedBookmarks.map((bookmark) => (
              <div key={bookmark.id} className="reader-bookmark-row">
                <button
                  type="button"
                  className="reader-bookmark-main"
                  onClick={() => void goToStoredBookmark(bookmark.position)}
                >
                  <div className="reader-bookmark-copy">
                    <strong>{formatBookBookmarkLabel(book, bookmark.position, epubToc)}</strong>
                    <p>{bookmark.note}</p>
                    <span>{formatReaderBookmarkTime(bookmark.created_at)}</span>
                  </div>
                </button>
                <button
                  type="button"
                  className="button button-secondary button-compact"
                  onClick={() => void removeBookmark(bookmark.id)}
                >
                  删除
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      {bookmarksError ? <p className="form-error">{bookmarksError}</p> : null}
    </div>
  );

  const bookmarksPanelContent = (
    <div className="reader-panel-stack">
      <section className="reader-panel-section">
        <div className="inline-actions">
          <button
            type="button"
            className="button button-primary button-compact"
            onClick={() => void handleCreateBookmark()}
            disabled={bookmarksSaving}
          >
            {bookmarksSaving ? '保存中…' : '添加当前位置书签'}
          </button>
        </div>
      </section>
      <section className="reader-panel-section">
        {bookmarksLoading ? (
          <p className="reader-panel-copy">正在读取书签…</p>
        ) : bookmarks.length === 0 ? (
          <p className="reader-panel-empty">还没有书签。</p>
        ) : (
          <div className="reader-bookmark-list">
            {bookmarks.map((bookmark) => (
              <div key={bookmark.id} className="reader-bookmark-row">
                <button
                  type="button"
                  className="reader-bookmark-main"
                  onClick={() => void goToStoredBookmark(bookmark.position)}
                >
                  <div className="reader-bookmark-copy">
                    <strong>{formatBookBookmarkLabel(book, bookmark.position, epubToc)}</strong>
                    <p>{bookmark.note?.trim() || '无备注'}</p>
                    <span>{formatReaderBookmarkTime(bookmark.created_at)}</span>
                  </div>
                </button>
                <button
                  type="button"
                  className="button button-secondary button-compact"
                  onClick={() => void removeBookmark(bookmark.id)}
                >
                  删除
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      {bookmarksError ? <p className="form-error">{bookmarksError}</p> : null}
    </div>
  );

  const readerSummary = (
    <div className="reader-summary-card">
      <div className="reader-summary-head">
        <div className="reader-summary-cover">
          {book.cover_url ? <img src={authUrl(book.cover_url)} alt={book.title} /> : <div className="reader-summary-cover-fallback">{book.format.toUpperCase()}</div>}
        </div>
        <div className="reader-summary-copy">
          <h3>{book.title}</h3>
          <p>{book.author || '作者未知'}</p>
        </div>
      </div>
      <dl className="reader-summary-list">
        <div><dt>格式</dt><dd>{book.format.toUpperCase()}</dd></div>
        <div><dt>进度</dt><dd>{currentProgressLabel}</dd></div>
        {book.publisher ? <div><dt>出版社</dt><dd>{book.publisher}</dd></div> : null}
        {book.page_count ? <div><dt>页数</dt><dd>{book.page_count}</dd></div> : null}
      </dl>
    </div>
  );

  rightPanels = [
    { id: 'bookmark-notes', label: '书签备注', content: notesPanelContent },
    { id: 'bookmarks', label: '书签', content: bookmarksPanelContent },
    { id: 'settings', label: '设置', content: settingsPanelContent },
  ];

  return (
    <ReaderShell
      title={book.title}
      description={book.author || '作者未知'}
      backTo={`/books/${bookId}`}
      leftPanel={leftPanel}
      rightSummary={readerSummary}
      rightPanels={rightPanels}
      readerTheme={readerTheme}
      navigation={navigation}
      readerLoadingCopy={readerLoading ? `正在打开 ${book.format.toUpperCase()}…` : undefined}
      readerStatus={saveError ? (
        <span>
          进度保存失败
          <button type="button" className="button button-secondary button-compact" onClick={retrySave}>重试</button>
        </span>
      ) : null}
      readerContent={readerContent}
      surfaceStyle={surfaceStyle}
      surfaceClassName={book.format === 'txt' ? 'reader-surface-text' : 'reader-surface-document'}
      onReaderKeyDown={handleReaderKeyDown}
    >
      {error ? <p className="form-error">{error}</p> : null}
    </ReaderShell>
  );
}
