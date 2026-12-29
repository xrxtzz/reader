import type { ReaderTheme } from '../components/readers/ReaderShell';

export type ReaderFontFamily = 'serif' | 'sans';
export type EpubSpreadPreference = 'auto' | 'single' | 'double';
export type MangaReadMode = 'strip' | 'paged';

export interface ReaderPreferences {
  theme: ReaderTheme;
  fontFamily: ReaderFontFamily;
  textScale: number;
  lineHeight: number;
  columnWidth: number;
  epubFontScale: number;
  epubSpread: EpubSpreadPreference;
  pdfZoom: number;
  mangaMode: MangaReadMode;
}

const STORAGE_KEY = 'xrxtzz.reader.local-prefs.v1';

export const defaultReaderPreferences: ReaderPreferences = {
  theme: 'paper',
  fontFamily: 'serif',
  textScale: 1,
  lineHeight: 1.8,
  columnWidth: 46,
  epubFontScale: 1,
  epubSpread: 'auto',
  pdfZoom: 1,
  mangaMode: 'strip',
};

function isTheme(value: unknown): value is ReaderTheme {
  return value === 'paper' || value === 'sepia' || value === 'night';
}

export function loadReaderPreferences(): ReaderPreferences {
  if (typeof window === 'undefined') {
    return defaultReaderPreferences;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return defaultReaderPreferences;
    }
    const parsed = JSON.parse(raw) as Partial<ReaderPreferences>;
    return {
      theme: isTheme(parsed.theme) ? parsed.theme : defaultReaderPreferences.theme,
      fontFamily: parsed.fontFamily === 'sans' ? 'sans' : 'serif',
      textScale: typeof parsed.textScale === 'number' ? parsed.textScale : defaultReaderPreferences.textScale,
      lineHeight: typeof parsed.lineHeight === 'number' ? parsed.lineHeight : defaultReaderPreferences.lineHeight,
      columnWidth: typeof parsed.columnWidth === 'number' ? parsed.columnWidth : defaultReaderPreferences.columnWidth,
      epubFontScale: typeof parsed.epubFontScale === 'number' ? parsed.epubFontScale : defaultReaderPreferences.epubFontScale,
      epubSpread: parsed.epubSpread === 'single' || parsed.epubSpread === 'double' ? parsed.epubSpread : 'auto',
      pdfZoom: typeof parsed.pdfZoom === 'number' ? parsed.pdfZoom : defaultReaderPreferences.pdfZoom,
      mangaMode: parsed.mangaMode === 'paged' ? 'paged' : 'strip',
    };
  } catch {
    return defaultReaderPreferences;
  }
}

export function saveReaderPreferences(prefs: ReaderPreferences) {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
}
