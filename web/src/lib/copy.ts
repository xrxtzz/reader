import type { LibraryType, SearchResultType } from '../api/client';

export const contentTypeLabels: Record<SearchResultType, string> = {
  book: '书籍',
  manga: '漫画',
  paper: '论文',
};

export const libraryTypeLabels: Record<LibraryType, string> = {
  book: '书籍',
  manga: '漫画',
  paper: '论文',
};

export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

export function formatLabelForBook(format?: string) {
  const normalized = (format || '').trim().toLowerCase();
  if (!normalized) {
    return '书籍';
  }
  return normalized.toUpperCase();
}

export function mangaFormatLabel(chapterCount?: number) {
  if (chapterCount && chapterCount > 0) {
    return `${chapterCount} 章`;
  }
  return '漫画';
}
