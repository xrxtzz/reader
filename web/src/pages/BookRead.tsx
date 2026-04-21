import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, ReadingProgress } from '../api/client';
import { EmptyState, StatusBadge } from '../components/ui';
import { PdfReaderSurface } from '../components/readers/PdfReaderSurface';
import {
  ReaderShell,
  type ReaderNavigation,
  type ReaderPanel,
  type ReaderTheme,
} from '../components/readers/ReaderShell';
import {
  buildSessionRows,
  clampPdfPage,
  isSupportedBookReaderFormat,
  parseEpubPosition,
  parsePdfPosition,
  parseTxtPosition,
  pdfProgress,
  readerBadges,
  serializeEpubPosition,
  serializePdfPosition,
  serializeTxtPosition,
} from '../components/readers/book-reader';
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

const EPUB_FONT_FAMILY = '"Iowan Old Style", "Palatino Linotype", "Noto Serif SC", serif';
const EPUB_AUTO_SPREAD_MIN_WIDTH = 1180;
const EPUB_AUTO_SPREAD_MIN_ASPECT_RATIO = 1.35;
const EPUB_AUTO_SPREAD_MIN_COLUMN_WIDTH = 540;
const EPUB_AUTO_SPREAD_MAX_FONT_SCALE = 1.1;

const EPUB_THEME_RULES: Record<ReaderTheme, Record<string, Record<string, string>>> = {
  paper: {
    body: {
      color: '#233044',
      'background-color': '#f7f1e7',
      'font-family': EPUB_FONT_FAMILY,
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
      'font-family': EPUB_FONT_FAMILY,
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
      'font-family': EPUB_FONT_FAMILY,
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
      {(['paper', 'sepia', 'night'] as const).map((theme) => (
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
          {theme}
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
        ['auto', 'Auto'],
        ['single', 'Single'],
        ['double', 'Double'],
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
  const epubSpreadPreferenceRef = useRef<EpubSpreadPreference>('auto');

  const [book, setBook] = useState<Book | null>(null);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [initialEpubCfi, setInitialEpubCfi] = useState<string | undefined>();
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [pdfJumpPage, setPdfJumpPage] = useState('1');
  const [pdfZoom, setPdfZoom] = useState(1);
  const [epubToc, setEpubToc] = useState<FlattenedEpubTocItem[]>([]);
  const [epubLocationCount, setEpubLocationCount] = useState(0);
  const [epubFontScale, setEpubFontScale] = useState(1);
  const [epubSpreadPreference, setEpubSpreadPreference] = useState<EpubSpreadPreference>('auto');
  const [epubViewport, setEpubViewport] = useState<EpubViewport>({ width: 0, height: 0 });
  const [txtContent, setTxtContent] = useState('');
  const [textScale, setTextScale] = useState(1);
  const [textLineHeight, setTextLineHeight] = useState(1.8);
  const [textColumnWidth, setTextColumnWidth] = useState(46);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>('paper');
  const [loading, setLoading] = useState(true);
  const [readerLoading, setReaderLoading] = useState(false);
  const [error, setError] = useState('');

  epubThemeRef.current = readerTheme;
  epubFontScaleRef.current = epubFontScale;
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
          setError(err instanceof Error ? err.message : 'Failed to load reader');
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

    function syncViewport() {
      setEpubViewport(readEpubViewport(stageRef.current));
    }

    syncViewport();
    window.addEventListener('resize', syncViewport);

    return () => {
      window.removeEventListener('resize', syncViewport);
    };
  }, [book?.format]);

  useEffect(() => {
    let active = true;
    let epubBook: EpubBook | null = null;
    let rendition: Rendition | null = null;

    async function mountEpubReader() {
      if (!bookId || !book || book.format !== 'epub' || !stageRef.current) {
        return;
      }

      setReaderLoading(true);
      setError('');

      try {
        const { default: openEpub } = await import('epubjs');
        const response = await fetch(authUrl(`/api/v1/books/${bookId}/stream`));
        if (!response.ok) {
          throw new Error(`Failed to load EPUB stream (${response.status})`);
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
        const initialWidth = initialViewport.width > 0 ? initialViewport.width : '100%';
        const initialHeight = initialViewport.height > 0 ? initialViewport.height : '100%';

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
          void api.updateProgress('book', bookId, payload);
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
          void api.updateProgress('book', bookId, payload);
        }).catch(() => undefined);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to open EPUB');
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
      rendition?.destroy();
      epubBook?.destroy();
      renditionRef.current = null;
      epubBookRef.current = null;
      epubLocationRef.current = null;
    };
  }, [book, bookId, initialEpubCfi]);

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
  }, [book?.format, epubFontScale, epubSpreadPreference, epubViewport, initialEpubCfi]);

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
          throw new Error(`Failed to load TXT stream (${response.status})`);
        }

        const text = await response.text();
        if (!active) {
          return;
        }
        setTxtContent(text);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load TXT reader');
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
    await api.updateProgress('book', bookId, data);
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
    void api.updateProgress('book', bookId, payload);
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

  function handleReaderKeyDown(event: KeyboardEvent<HTMLDivElement>) {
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
    return <div className="reader-loading-screen"><p className="muted-copy">Loading reader…</p></div>;
  }

  if (!book || !bookId) {
    return (
      <div className="reader-loading-screen">
        <EmptyState title="Book not found" description="The reader needs a valid book record before it can open a stream." />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  if (!isSupportedBookReaderFormat(book.format)) {
    return (
      <div className="reader-loading-screen">
        <EmptyState
          title="Reader not available"
          description="This route currently supports EPUB, PDF, and TXT books only. Return to the detail page to use file-level access."
        />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  const fileUrl = authUrl(`/api/v1/books/${bookId}/file`);
  const streamUrl = authUrl(`/api/v1/books/${bookId}/stream`);
  const badges = readerBadges(book, progress);
  const epubPosition = parseEpubPosition(progress?.position);
  const txtPosition = parseTxtPosition(progress?.position);
  const effectivePdfPageCount = pdfPageCount || book.page_count || 0;
  const effectivePdfProgress = effectivePdfPageCount
    ? pdfProgress(pdfPage, effectivePdfPageCount)
    : (progress?.progress ?? 0);
  const epubProgress = epubPosition?.percentage ?? progress?.progress ?? 0;
  const epubSectionLabel = resolveEpubSectionLabel(epubToc, epubPosition?.href) ?? epubPosition?.href ?? 'Unknown section';
  const epubSpreadLayout = resolveEpubSpreadLayout(epubViewport, epubFontScale, epubSpreadPreference);
  const epubSpreadStatusCopy = epubSpreadPreference === 'auto'
    ? (epubSpreadLayout.effective === 'double'
      ? 'Auto layout is using a two-page spread on this window.'
      : 'Auto layout is keeping a single-page spread on this window.')
    : (epubSpreadPreference === 'double'
      ? 'Two-page spread is forced for this session.'
      : 'Single-page spread is forced for this session.');

  let readerContent: ReactNode;
  let navigation: ReaderNavigation | undefined;
  let panels: ReaderPanel[] = [];
  let surfaceStyle: CSSProperties = {
    '--reader-content-max': '82rem',
  } as CSSProperties;

  if (book.format === 'epub') {
    const epubProgressLabel = epubProgress > 0 ? `${Math.round(epubProgress * 100)}% complete` : 'Start of book';

    surfaceStyle = {
      '--reader-content-max': epubSpreadLayout.effective === 'double' ? '96rem' : '82rem',
      '--reader-epub-height': 'clamp(24rem, calc(100vh - 15.5rem), 56rem)',
    } as CSSProperties;
    readerContent = <div ref={stageRef} className="epub-stage" />;
    navigation = {
      mode: 'paged' as const,
      positionLabel: epubProgressLabel,
      helperLabel: 'Use ←/→, Page Up/Down, or Space to turn pages. Press + / - to change type size, and L / S / I for drawers.',
      previousLabel: 'Previous page',
      nextLabel: 'Next page',
      canPrevious: true,
      canNext: true,
      onPrevious: () => stepEpubPage(-1),
      onNext: () => stepEpubPage(1),
    };
    panels = [
      {
        id: 'location',
        label: 'Location',
        content: (
          <div className="reader-panel-stack">
            <section className="reader-panel-section">
              <dl className="reader-stat-list">
                {buildSessionRows(book, progress, {
                  epubLocationCount,
                  epubSectionLabel,
                }).map((row) => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="reader-panel-section">
              <h3 className="reader-section-title">Contents</h3>
              {epubToc.length > 0 ? (
                <div className="reader-outline-list" role="list">
                  {epubToc.map((item) => {
                    const isActive = isActiveEpubHref(epubPosition?.href, item.href);

                    return (
                      <button
                        key={`${item.href}-${item.depth}`}
                        type="button"
                        className={[
                          'reader-outline-button',
                          isActive ? 'is-active' : '',
                        ].filter(Boolean).join(' ')}
                        style={{ paddingInlineStart: `${1 + item.depth * 0.85}rem` }}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => void goToEpubTarget(item.href)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="reader-panel-copy">This EPUB does not expose a navigable table of contents.</p>
              )}
            </section>
          </div>
        ),
      },
      {
        id: 'settings',
        label: 'Settings',
        content: (
          <div className="reader-panel-stack">
            <section className="reader-panel-section">
              <h3 className="reader-section-title">Theme</h3>
              <ThemeButtons value={readerTheme} onChange={setReaderTheme} />
            </section>
            <section className="reader-panel-section">
              <h3 className="reader-section-title">Page layout</h3>
              <EpubSpreadButtons value={epubSpreadPreference} onChange={setEpubSpreadPreference} />
              <p className="reader-panel-copy">{epubSpreadStatusCopy}</p>
            </section>
            <section className="reader-panel-section">
              <h3 className="reader-section-title">Typography</h3>
              <label className="reader-range-field">
                <span>{`Type size ${Math.round(epubFontScale * 100)}%`}</span>
                <input
                  type="range"
                  min="0.9"
                  max="1.45"
                  step="0.05"
                  value={epubFontScale}
                  onChange={(event) => setEpubFontScale(clampTextScale(Number(event.target.value)))}
                />
              </label>
              <p className="reader-panel-copy">The reader keeps EPUB content paginated, and auto layout falls back to a single page when the window becomes too narrow or the type gets too large.</p>
            </section>
          </div>
        ),
      },
      {
        id: 'info',
        label: 'Info',
        content: (
          <div className="reader-panel-stack">
            <section className="reader-panel-section">
              <div className="context-pill-row">
                {book.publisher ? <StatusBadge tone="neutral">{book.publisher}</StatusBadge> : null}
                {book.metadata_source ? <StatusBadge tone="info">{book.metadata_source}</StatusBadge> : null}
              </div>
            </section>
            <section className="reader-panel-section">
              <p className="reader-panel-copy">{book.description || 'No description captured yet for this title.'}</p>
            </section>
          </div>
        ),
      },
    ];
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
      positionLabel: effectivePdfPageCount ? `Page ${pdfPage} / ${effectivePdfPageCount}` : `Page ${pdfPage}`,
      helperLabel: 'Use page edges, ←/→, Page Up/Down, or Space to navigate. Press + / - to change zoom.',
      previousLabel: 'Previous page',
      nextLabel: 'Next page',
      canPrevious: pdfPage > 1,
      canNext: !effectivePdfPageCount || pdfPage < effectivePdfPageCount,
      onPrevious: () => goToPdfPage(pdfPage - 1),
      onNext: () => goToPdfPage(pdfPage + 1),
    };
    panels = [
      {
        id: 'location',
        label: 'Location',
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
                  <span>Jump to page</span>
                  <input
                    value={pdfJumpPage}
                    onChange={(event) => setPdfJumpPage(event.target.value)}
                    inputMode="numeric"
                    aria-label="Jump to PDF page"
                  />
                </label>
                <button type="submit" className="button button-primary button-compact">
                  Go
                </button>
              </form>
            </section>
            <section className="reader-panel-section">
              <dl className="reader-stat-list">
                <div>
                  <dt>Current page</dt>
                  <dd>{effectivePdfPageCount ? `Page ${pdfPage} / ${effectivePdfPageCount}` : `Page ${pdfPage}`}</dd>
                </div>
                <div>
                  <dt>Progress</dt>
                  <dd>{`${Math.round(effectivePdfProgress * 100)}% complete`}</dd>
                </div>
                <div>
                  <dt>Zoom</dt>
                  <dd>{`${Math.round(pdfZoom * 100)}%`}</dd>
                </div>
              </dl>
            </section>
          </div>
        ),
      },
      {
        id: 'settings',
        label: 'Settings',
        content: (
          <div className="reader-panel-stack">
            <section className="reader-panel-section">
              <h3 className="reader-section-title">Theme</h3>
              <ThemeButtons value={readerTheme} onChange={setReaderTheme} />
            </section>
            <section className="reader-panel-section">
              <h3 className="reader-section-title">Zoom</h3>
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
                  Zoom out
                </button>
                <button type="button" className="button button-secondary button-compact" onClick={() => setPdfZoom((currentZoom) => clampZoom(currentZoom + 0.1))}>
                  Zoom in
                </button>
              </div>
            </section>
          </div>
        ),
      },
      {
        id: 'info',
        label: 'Info',
        content: (
          <div className="reader-panel-stack">
            <section className="reader-panel-section">
              <div className="context-pill-row">
                {book.publisher ? <StatusBadge tone="neutral">{book.publisher}</StatusBadge> : null}
                {book.metadata_source ? <StatusBadge tone="info">{book.metadata_source}</StatusBadge> : null}
              </div>
            </section>
            <section className="reader-panel-section">
              <p className="reader-panel-copy">{book.description || 'No description captured yet for this title.'}</p>
            </section>
          </div>
        ),
      },
    ];
  } else {
    surfaceStyle = {
      '--reader-content-max': '54rem',
      '--reader-text-width': `${textColumnWidth}rem`,
      '--reader-text-scale': String(textScale),
      '--reader-text-line-height': String(textLineHeight),
    } as CSSProperties;
    readerContent = (
      <div
        ref={txtStageRef}
        className="txt-stage"
        onScroll={handleTxtScroll}
        aria-label="TXT reader"
        data-testid="txt-reader-surface"
      >
        <pre className="txt-stage-content">{txtContent || 'No text content found.'}</pre>
      </div>
    );
    navigation = {
      mode: 'scroll' as const,
      positionLabel: txtPosition ? `${Math.round(txtPosition.scroll_ratio * 100)}% read` : 'Top of file',
      helperLabel: 'Use Space / Shift+Space or Page Down / Up to move. Press + / - to change type size.',
      previousLabel: 'Page up',
      nextLabel: 'Page down',
      canPrevious: true,
      canNext: true,
      onPrevious: () => scrollTxtByViewport(-1),
      onNext: () => scrollTxtByViewport(1),
    };
    panels = [
      {
        id: 'location',
        label: 'Location',
        content: (
          <div className="reader-panel-stack">
            <section className="reader-panel-section">
              <dl className="reader-stat-list">
                <div>
                  <dt>Scroll position</dt>
                  <dd>{txtPosition ? `${Math.round(txtPosition.scroll_ratio * 100)}%` : 'Top of file'}</dd>
                </div>
                <div>
                  <dt>Progress</dt>
                  <dd>{`${Math.round((progress?.progress ?? 0) * 100)}% complete`}</dd>
                </div>
              </dl>
            </section>
          </div>
        ),
      },
      {
        id: 'settings',
        label: 'Settings',
        content: (
          <div className="reader-panel-stack">
            <section className="reader-panel-section">
              <h3 className="reader-section-title">Theme</h3>
              <ThemeButtons value={readerTheme} onChange={setReaderTheme} />
            </section>
            <section className="reader-panel-section">
              <h3 className="reader-section-title">Typography</h3>
              <label className="reader-range-field">
                <span>{`Type size ${Math.round(textScale * 100)}%`}</span>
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
                <span>{`Line height ${textLineHeight.toFixed(2)}`}</span>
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
                <span>{`Column width ${textColumnWidth}rem`}</span>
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
        ),
      },
      {
        id: 'info',
        label: 'Info',
        content: (
          <div className="reader-panel-stack">
            <section className="reader-panel-section">
              <div className="context-pill-row">
                {book.publisher ? <StatusBadge tone="neutral">{book.publisher}</StatusBadge> : null}
                {book.metadata_source ? <StatusBadge tone="info">{book.metadata_source}</StatusBadge> : null}
              </div>
            </section>
            <section className="reader-panel-section">
              <p className="reader-panel-copy">{book.description || 'No description captured yet for this title.'}</p>
            </section>
          </div>
        ),
      },
    ];
  }

  return (
    <ReaderShell
      title={book.title}
      description={book.author || 'Unknown author'}
      backTo={`/books/${bookId}`}
      badges={badges}
      panels={panels}
      readerTheme={readerTheme}
      navigation={navigation}
      headerActions={(
        <>
          <a className="button button-secondary button-compact" href={streamUrl} target="_blank" rel="noreferrer">
            Open original
          </a>
          <a className="button button-secondary button-compact" href={fileUrl}>
            Download
          </a>
        </>
      )}
      readerLoadingCopy={readerLoading ? `Opening ${book.format.toUpperCase()}…` : undefined}
      readerContent={readerContent}
      surfaceStyle={surfaceStyle}
      surfaceClassName={book.format === 'txt' ? 'reader-surface-text' : 'reader-surface-document'}
      onReaderKeyDown={handleReaderKeyDown}
    >
      {error ? <p className="form-error">{error}</p> : null}
    </ReaderShell>
  );
}
