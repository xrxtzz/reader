import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import type { Library, LibraryType } from '../api/client';
import Collections from './Collections';

function makeLibrary(id: string, type: LibraryType, name: string, path?: string): Library {
  return {
    id,
    name,
    type,
    path,
    visibility: 'public',
    scan_mode: 'manual',
    writable: true,
    import_policy: 'copy',
    metadata_auto_fetch: false,
    metadata_provider_order: [],
    image_provider_order: [],
    metadata_apply_policy: 'fill_missing',
    created_at: '2026-04-20T00:00:00Z',
  };
}

describe('Collections', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders available libraries, featured books, and client-side filtering', async () => {
    vi.spyOn(api, 'getLibraries').mockResolvedValue([
      makeLibrary('library-books', 'book', 'Books Library', '/media/books'),
      makeLibrary('library-manga', 'manga', 'Manga Library'),
      makeLibrary('library-papers', 'paper', 'Papers Library', '/media/papers'),
    ]);
    vi.spyOn(api, 'getBooks').mockResolvedValue({
      data: [
        {
          id: 'book-1',
          library_id: 'library-books',
          title: 'Featured Book',
          author: 'A. Reader',
          format: 'epub',
          file_size: 1024,
          added_at: '2026-04-20T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      limit: 10,
    });

    render(
      <MemoryRouter>
        <Collections />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('link', { name: /Featured Book/ })).toHaveAttribute('href', '/books/book-1');
    expect(screen.getByRole('link', { name: /Books Library/ })).toHaveAttribute('href', '/libraries/library-books');
    expect(screen.getByRole('link', { name: /Manga Library/ })).toHaveAttribute('href', '/libraries/library-manga');
    expect(screen.getByRole('link', { name: /Papers Library/ })).toHaveAttribute('href', '/libraries/library-papers');
    expect(screen.getByText('全部')).toBeInTheDocument();
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(3);

    expect(screen.queryByText('/media/books')).not.toBeInTheDocument();
    const filter = screen.getByPlaceholderText('按名称筛选');
    fireEvent.change(filter, { target: { value: '/media' } });
    expect(screen.getByText('没有匹配的馆藏')).toBeInTheDocument();
    fireEvent.change(filter, { target: { value: 'papers' } });

    expect(screen.queryByRole('link', { name: /Books Library/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Manga Library/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Papers Library/ })).toBeInTheDocument();
    expect(screen.getByText('暂无书籍馆藏。')).toBeInTheDocument();
    expect(screen.getByText('暂无漫画馆藏。')).toBeInTheDocument();
  });
});
