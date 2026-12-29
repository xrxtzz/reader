import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import type { Library, LibraryType } from '../api/client';
import { useAuthStore } from '../store/auth';
import LibraryView from './LibraryView';

const initialAuthState = useAuthStore.getState();

function makeLibrary(id: string, type: LibraryType, name: string): Library {
  return {
    id,
    name,
    type,
    path: `/media/${id}`,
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

function renderLibraryView(path = '/libraries/library-books') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/libraries/:libraryId" element={<LibraryView />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('LibraryView', () => {
  beforeEach(() => {
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: true,
      isReady: true,
      user: {
        id: 'admin-1',
        username: 'admin',
        role: 'admin',
        created_at: '2026-04-20T00:00:00Z',
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState(initialAuthState);
  });

  it('loads a book library through the browse path, filters it, and lets admins trigger scan', async () => {
    vi.spyOn(api, 'getLibrary').mockResolvedValue(makeLibrary('library-books', 'book', 'Books Library'));
    const getBooks = vi.spyOn(api, 'getBooks').mockResolvedValue({
      data: [
        {
          id: 'book-1',
          library_id: 'library-books',
          title: 'Library Book',
          author: 'A. Reader',
          format: 'epub',
          file_size: 2048,
          added_at: '2026-04-20T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      limit: 36,
    });
    const scanLibrary = vi.spyOn(api, 'scanLibrary').mockResolvedValue({
      status: 'queued',
      resource_id: 'library-books',
      job_id: 'job-1',
    });

    renderLibraryView();

    expect(await screen.findByRole('heading', { name: 'Books Library' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Library Book/ })).toHaveAttribute('href', '/books/book-1');
    expect(screen.getByText('EPUB · 2.0 KB')).toBeInTheDocument();
    expect(screen.queryByText('/media/library-books')).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('搜索当前馆藏'), { target: { value: 'fixture' } });
    fireEvent.click(screen.getByRole('button', { name: '应用筛选' }));

    await waitFor(() => {
      expect(getBooks).toHaveBeenLastCalledWith({ library: 'library-books', limit: 36, search: 'fixture' });
    });

    fireEvent.click(screen.getByRole('button', { name: '扫描馆藏' }));

    await waitFor(() => {
      expect(scanLibrary).toHaveBeenCalledWith('library-books');
    });
    expect(getBooks).toHaveBeenLastCalledWith({ library: 'library-books', limit: 36, search: 'fixture' });
  });

  it('uses type-specific browse APIs for manga and paper libraries', async () => {
    const getLibrary = vi.spyOn(api, 'getLibrary')
      .mockResolvedValueOnce(makeLibrary('library-manga', 'manga', 'Manga Library'))
      .mockResolvedValueOnce(makeLibrary('library-papers', 'paper', 'Papers Library'));
    const getMangaList = vi.spyOn(api, 'getMangaList').mockResolvedValue([
      {
        id: 'manga-1',
        library_id: 'library-manga',
        title: 'Library Manga',
        author: 'M. Artist',
        chapter_count: 3,
      },
    ]);
    const getPapers = vi.spyOn(api, 'getPapers').mockResolvedValue([
      {
        id: 'paper-1',
        library_id: 'library-papers',
        title: 'Library Paper',
        year: 2026,
        venue: 'ACL',
        authors: [{ name: 'P. Researcher' }],
      },
    ]);

    renderLibraryView('/libraries/library-manga');

    expect(await screen.findByRole('link', { name: /Library Manga/ })).toHaveAttribute('href', '/manga/manga-1');
    expect(getMangaList).toHaveBeenCalledWith({ library: 'library-manga', search: '' });

    renderLibraryView('/libraries/library-papers');

    expect(await screen.findByRole('link', { name: /Library Paper/ })).toHaveAttribute('href', '/papers/paper-1');
    expect(getPapers).toHaveBeenCalledWith({ library: 'library-papers', search: '' });
    expect(getLibrary).toHaveBeenCalledTimes(2);
  });
});
