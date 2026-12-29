import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import type { BatchReadingProgressMap, ReadingContentType, SearchResultType } from '../api/client';
import Search from './Search';

function renderSearch(initialPath = '/search?q=matrix') {
  render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/search" element={<Search />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Search', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hydrates typed search hits into navigable result rows with progress and metadata', async () => {
    vi.spyOn(api, 'search').mockImplementation(async (params) => {
      const totals: Record<SearchResultType, number> = {
        book: 1,
        manga: 1,
        paper: 1,
      };

      if (params.type) {
        return {
          query: params.q,
          results: [],
          total: totals[params.type],
        };
      }

      return {
        query: params.q,
        results: [
          { id: 'book-1', type: 'book', score: 0.91 },
          { id: 'paper-1', type: 'paper', score: 0.74 },
          { id: 'manga-1', type: 'manga', score: 0.52 },
        ],
        total: 3,
      };
    });
    vi.spyOn(api, 'getBook').mockResolvedValue({
      id: 'book-1',
      library_id: 'library-1',
      title: 'Alpha Book',
      author: 'A. Reader',
      publisher: 'Local Press',
      description: 'A compact book description for search hydration.',
      format: 'epub',
      file_size: 1024,
      added_at: '2026-04-20T00:00:00Z',
    });
    vi.spyOn(api, 'getManga').mockResolvedValue({
      series: {
        id: 'manga-1',
        library_id: 'library-1',
        title: 'Zeta Manga',
        author: 'M. Artist',
        description: 'Serialized city archive.',
        status: 'ongoing',
        chapter_count: 2,
      },
      chapters: [
        {
          id: 'chapter-1',
          series_id: 'manga-1',
          title: 'Opening',
          chapter_number: 1,
          source_type: 'directory',
          page_count: 8,
        },
      ],
    });
    vi.spyOn(api, 'getPaper').mockResolvedValue({
      id: 'paper-1',
      library_id: 'library-1',
      title: 'Beta Paper',
      abstract: 'An abstract surfaced from a hydrated paper detail payload.',
      venue: 'NeurIPS',
      year: 2026,
      authors: [{ name: 'P. Researcher' }],
      metadata_source: 'crossref',
    });
    vi.spyOn(api, 'getBatchProgress').mockImplementation(async (contentType: ReadingContentType): Promise<BatchReadingProgressMap> => {
      if (contentType === 'book') {
        return {
          'book-1': {
            content_type: 'book',
            content_id: 'book-1',
            progress: 0.48,
            position: '{"kind":"epub_cfi"}',
            is_finished: false,
          },
        };
      }

      if (contentType === 'paper') {
        return {
          'paper-1': {
            content_type: 'paper',
            content_id: 'paper-1',
            progress: 1,
            position: '{"kind":"pdf_page","page":12}',
            is_finished: true,
          },
        };
      }

      return {};
    });

    renderSearch();

    expect(await screen.findByRole('link', { name: /Alpha Book/ })).toHaveAttribute('href', '/books/book-1');
    expect(screen.getByRole('link', { name: /Beta Paper/ })).toHaveAttribute('href', '/papers/paper-1');
    expect(screen.getByRole('link', { name: /Zeta Manga/ })).toHaveAttribute('href', '/manga/manga-1');
    expect(screen.getByText('matrix · 书籍、漫画、论文')).toBeInTheDocument();
    expect(screen.getByText('A. Reader')).toBeInTheDocument();
    expect(screen.getByText('Local Press')).toBeInTheDocument();
    expect(screen.getByText('P. Researcher')).toBeInTheDocument();
    expect(screen.getByText('NeurIPS · 2026')).toBeInTheDocument();
    expect(screen.getByText('M. Artist')).toBeInTheDocument();
    expect(screen.getByText('ongoing')).toBeInTheDocument();
    expect(screen.getByText('48%')).toBeInTheDocument();
    expect(screen.getAllByText('在读').length).toBeGreaterThan(0);
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getAllByText('已读').length).toBeGreaterThan(0);
    expect(screen.getAllByText('未读').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /全部\s*3/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /书籍\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /漫画\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /论文\s*1/ })).toBeInTheDocument();
  });

  it('filters and sorts hydrated results without issuing a new API request', async () => {
    const searchMock = vi.spyOn(api, 'search').mockResolvedValue({
      query: 'matrix',
      results: [
        { id: 'paper-1', type: 'paper', score: 0.95 },
        { id: 'book-1', type: 'book', score: 0.4 },
      ],
      total: 2,
    });
    searchMock.mockImplementation(async (params) => {
      if (params.type === 'manga') {
        return { query: params.q, results: [], total: 0 };
      }
      if (params.type) {
        return { query: params.q, results: [], total: 1 };
      }
      return {
        query: params.q,
        results: [
          { id: 'paper-1', type: 'paper', score: 0.95 },
          { id: 'book-1', type: 'book', score: 0.4 },
        ],
        total: 2,
      };
    });
    vi.spyOn(api, 'getBook').mockResolvedValue({
      id: 'book-1',
      library_id: 'library-1',
      title: 'Alpha Book',
      author: 'A. Reader',
      format: 'epub',
      file_size: 1024,
      added_at: '2026-04-20T00:00:00Z',
    });
    vi.spyOn(api, 'getPaper').mockResolvedValue({
      id: 'paper-1',
      library_id: 'library-1',
      title: 'Beta Paper',
      authors: [{ name: 'P. Researcher' }],
      year: 2026,
      venue: 'NeurIPS',
    });
    vi.spyOn(api, 'getManga').mockRejectedValue(new Error('unexpected manga hydration'));
    vi.spyOn(api, 'getBatchProgress').mockResolvedValue({});

    renderSearch();

    expect(await screen.findByRole('link', { name: /Beta Paper/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Alpha Book/ })).toBeInTheDocument();
    const callCountAfterLoad = searchMock.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: /论文\s*1/ }));

    expect(screen.getByRole('link', { name: /Beta Paper/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Alpha Book/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /全部\s*2/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'title' } });

    await waitFor(() => {
      const titles = [...document.querySelectorAll('.search-reference-row h2')].map((node) => node.textContent);
      expect(titles).toEqual(['Alpha Book', 'Beta Paper']);
    });
    expect(searchMock).toHaveBeenCalledTimes(callCountAfterLoad);
  });
});
