import type { Book, ReadingProgress } from '../../api/client';
import type { Location } from 'epubjs';

export type SupportedBookReaderFormat = 'epub' | 'pdf' | 'txt';

interface EpubPosition {
  kind?: 'epub_cfi';
  cfi: string;
  href?: string;
  location?: number;
  percentage?: number;
  displayed?: {
    page: number;
    total: number;
  };
}

interface PdfPosition {
  kind?: 'pdf_page';
  page: number;
}

interface TxtPosition {
  kind?: 'scroll_ratio';
  scroll_ratio: number;
}

export interface ReaderSessionRow {
  label: string;
  value: string;
}

interface BuildSessionRowOptions {
  epubLocationCount?: number;
  epubSectionLabel?: string;
}

function clampProgress(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.min(Math.max(value, 0), 1);
}

export function isSupportedBookReaderFormat(format: string): format is SupportedBookReaderFormat {
  return format === 'epub' || format === 'pdf' || format === 'txt';
}

export function hasSavedReadingState(progress?: ReadingProgress | null) {
  if (!progress) {
    return false;
  }

  return progress.progress > 0 || !!progress.position;
}

export function progressPercent(progress: number) {
  return `${Math.round(progress * 100)}%`;
}

export function formatReaderActionLabel(book: Pick<Book, 'format'>, progress?: ReadingProgress | null) {
  if (hasSavedReadingState(progress)) {
    return '继续阅读';
  }

  switch (book.format) {
    case 'epub':
      return '阅读 EPUB';
    case 'pdf':
      return '阅读 PDF';
    case 'txt':
      return '阅读 TXT';
    default:
      return '阅读';
  }
}

export function parseEpubPosition(raw?: string): EpubPosition | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<EpubPosition>;
    if (typeof parsed.cfi === 'string' && parsed.cfi) {
      return {
        kind: parsed.kind ?? 'epub_cfi',
        cfi: parsed.cfi,
        href: parsed.href,
        location: parsed.location,
        percentage: parsed.percentage,
        displayed: parsed.displayed,
      };
    }
  } catch {
    if (raw.startsWith('epubcfi(')) {
      return {
        kind: 'epub_cfi',
        cfi: raw,
      };
    }
  }

  return null;
}

export function parsePdfPosition(raw?: string): PdfPosition | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<PdfPosition>;
    if (typeof parsed.page === 'number' && parsed.page > 0) {
      return {
        kind: parsed.kind ?? 'pdf_page',
        page: Math.floor(parsed.page),
      };
    }
  } catch {
    return null;
  }

  return null;
}

export function parseTxtPosition(raw?: string): TxtPosition | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<TxtPosition>;
    if (typeof parsed.scroll_ratio === 'number') {
      return {
        kind: parsed.kind ?? 'scroll_ratio',
        scroll_ratio: clampProgress(parsed.scroll_ratio),
      };
    }
  } catch {
    return null;
  }

  return null;
}

export function formatContinueReadingMeta(book: Pick<Book, 'format'>, progress: ReadingProgress) {
  if (book.format === 'pdf') {
    const position = parsePdfPosition(progress.position);
    if (position) {
      return `第 ${position.page} 页`;
    }
  }

  if (progress.progress > 0) {
    return progressPercent(progress.progress);
  }

  if (book.format === 'epub') {
    return '已保存 EPUB 位置';
  }

  if (book.format === 'txt') {
    const position = parseTxtPosition(progress.position);
    if (position) {
      return progressPercent(position.scroll_ratio);
    }
  }

  return '已保存阅读位置';
}

export function serializeEpubPosition(location: Location): string {
  return JSON.stringify({
    kind: 'epub_cfi',
    cfi: location.start.cfi,
    href: location.start.href,
    location: location.start.location,
    percentage: location.start.percentage,
    displayed: location.start.displayed,
  } satisfies EpubPosition);
}

export function serializePdfPosition(page: number): string {
  return JSON.stringify({
    kind: 'pdf_page',
    page: Math.max(1, Math.floor(page)),
  } satisfies PdfPosition);
}

export function serializeTxtPosition(scrollRatio: number): string {
  return JSON.stringify({
    kind: 'scroll_ratio',
    scroll_ratio: clampProgress(scrollRatio),
  } satisfies TxtPosition);
}

export function clampPdfPage(page: number, pageCount?: number) {
  const maxPage = typeof pageCount === 'number' && pageCount > 0 ? pageCount : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(Math.floor(page), 1), maxPage);
}

export function pdfProgress(page: number, pageCount?: number) {
  if (!pageCount || pageCount <= 0) {
    return 0;
  }

  return clampProgress(page / pageCount);
}

export function resumeBadgeLabel(book: Pick<Book, 'format'>, progress?: ReadingProgress | null) {
  if (!progress || !hasSavedReadingState(progress)) {
    return '';
  }

  return formatContinueReadingMeta(book, progress);
}

export function isBookFinished(progress?: ReadingProgress | null) {
  return !!progress?.is_finished;
}

export function readerBadges(book: Pick<Book, 'format'>, progress?: ReadingProgress | null) {
  const badges = [book.format.toUpperCase()];
  const resumeLabel = resumeBadgeLabel(book, progress);

  if (resumeLabel) {
    badges.push(resumeLabel);
  }

  return badges;
}

export function buildSessionRows(
  book: Pick<Book, 'format'>,
  progress?: ReadingProgress | null,
  options: BuildSessionRowOptions = {},
): ReaderSessionRow[] {
  if (book.format === 'epub') {
    const position = parseEpubPosition(progress?.position);
    const hasStableLocation = typeof position?.location === 'number' && position.location >= 0 && !!options.epubLocationCount;
    const readerLocation = hasStableLocation
      ? `位置 ${Math.min((position?.location ?? 0) + 1, options.epubLocationCount ?? 0)} / ${options.epubLocationCount}`
      : '位置映射生成中…';

    return [
      { label: '阅读进度', value: progressPercent(progress?.progress ?? position?.percentage ?? 0) },
      { label: '阅读位置', value: readerLocation },
      { label: '当前章节', value: options.epubSectionLabel || position?.href || '未知章节' },
      { label: '恢复位置', value: position?.cfi || '书籍开头' },
    ];
  }

  if (book.format === 'pdf') {
    const position = parsePdfPosition(progress?.position);
    return [
      { label: '当前页', value: position ? `第 ${position.page} 页` : '第 1 页' },
      { label: '阅读进度', value: progressPercent(progress?.progress ?? 0) },
    ];
  }

  if (book.format === 'txt') {
    const position = parseTxtPosition(progress?.position);
    return [
      {
        label: '滚动位置',
        value: position ? progressPercent(position.scroll_ratio) : '文件开头',
      },
      { label: '阅读进度', value: progressPercent(progress?.progress ?? 0) },
    ];
  }

  return [];
}
