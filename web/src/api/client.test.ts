import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bookReadPath, paperReadPath } from './client';
import type {
  BatchReadingProgressMap,
  ImportLibraryAck,
  Job,
  JobListResponse,
  LibraryDirectoryListing,
  LibrarySource,
  MetadataRefreshAck,
  ReadingProgress,
  ScanLibraryAck,
} from './client';

describe('api client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('builds job queries with metadata_refresh filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            id: 'job-1',
            type: 'metadata_refresh',
            status: 'running',
            resource_id: 'paper-1',
            library_id: 'library-1',
            message: 'Fetching metadata from provider',
            created_at: '2026-04-20T00:00:00Z',
            updated_at: '2026-04-20T00:05:00Z',
          },
        ] satisfies JobListResponse),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const jobs = await api.getJobs({
      type: 'metadata_refresh',
      status: 'running',
      libraryId: 'library-1',
      resourceId: 'paper-1',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/jobs?type=metadata_refresh&status=running&library_id=library-1&resource_id=paper-1');
    expect(jobs[0]?.type).toBe('metadata_refresh');
    expect(jobs[0]?.message).toBe('Fetching metadata from provider');
  });

  it('posts metadata refresh requests to the content-specific refresh endpoints', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'queued',
            job_id: 'job-book-1',
            resource_id: 'book-1',
          } satisfies MetadataRefreshAck),
          { status: 202, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'accepted',
            job_id: 'job-manga-1',
            resource_id: 'manga-1',
          } satisfies MetadataRefreshAck),
          { status: 202, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'queued',
            job_id: 'job-paper-1',
            resource_id: 'paper-1',
          } satisfies MetadataRefreshAck),
          { status: 202, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    vi.stubGlobal('fetch', fetchMock);

    const [bookAck, mangaAck, paperAck] = await Promise.all([
      api.refreshBookMetadata('book-1'),
      api.refreshMangaMetadata('manga-1'),
      api.refreshPaperMetadata('paper-1'),
    ]);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/books/book-1/metadata/refresh');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/manga/manga-1/metadata/refresh');
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'POST' });
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/v1/papers/paper-1/metadata/refresh');
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: 'POST' });
    expect(bookAck.job_id).toBe('job-book-1');
    expect(mangaAck.status).toBe('accepted');
    expect(paperAck.resource_id).toBe('paper-1');
  });

  it('reads and updates reading progress through the shared progress endpoints', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            content_type: 'book',
            content_id: 'book-1',
            progress: 0.42,
            position: '{"kind":"epub_cfi","cfi":"epubcfi(/6/2[chapter]!/4/2/8)"}',
            is_finished: false,
          } satisfies ReadingProgress),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    vi.stubGlobal('fetch', fetchMock);

    const progress = await api.getProgress('book', 'book-1');
    const result = await api.updateProgress('book', 'book-1', {
      progress: 0.5,
      position: '{"kind":"epub_cfi","cfi":"epubcfi(/6/2[chapter]!/4/2/12)"}',
      is_finished: false,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/progress/book/book-1');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/progress/book/book-1');
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({
        progress: 0.5,
        position: '{"kind":"epub_cfi","cfi":"epubcfi(/6/2[chapter]!/4/2/12)"}',
        is_finished: false,
      }),
    });
    expect(progress.progress).toBe(0.42);
    expect(result.status).toBe('ok');
  });

  it('reads batch progress for continue-reading surfaces', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          'book-1': {
            content_type: 'book',
            content_id: 'book-1',
            progress: 0.42,
            position: '{"kind":"epub_cfi","cfi":"epubcfi(/6/2[chapter]!/4/2/8)"}',
            is_finished: false,
          },
        } satisfies BatchReadingProgressMap),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const result = await api.getBatchProgress('book', ['book-1', 'book-2']);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/progress/batch/book?ids=book-1%2Cbook-2');
    expect(result['book-1']?.progress).toBe(0.42);
  });

  it('updates libraries through the existing put endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'library-1',
          name: 'Books Revised',
          type: 'book',
          path: '/media/books',
          scan_mode: 'manual',
          writable: true,
          import_policy: 'copy',
          created_at: '2026-04-20T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const library = await api.updateLibrary('library-1', {
      name: 'Books Revised',
      path: '/media/books',
      scan_mode: 'manual',
      writable: true,
      import_policy: 'copy',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/libraries/library-1');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({
        name: 'Books Revised',
        path: '/media/books',
        scan_mode: 'manual',
        writable: true,
        import_policy: 'copy',
      }),
    });
    expect(library.name).toBe('Books Revised');
    expect(library.import_policy).toBe('copy');
    expect(library.scan_mode).toBe('manual');
  });

  it('posts manual import requests to the library import endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'queued',
          job_id: 'job-import-1',
          resource_id: 'library-1',
        } satisfies ImportLibraryAck),
        { status: 202, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const ack = await api.importLibrary('library-1', {
      source_path: '/media/drop/guard.epub',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/libraries/library-1/import');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        source_path: '/media/drop/guard.epub',
      }),
    });
    expect(ack.job_id).toBe('job-import-1');
  });

  it('keeps library source, job list, and job ack types aligned with the documented contract', () => {
    const source: LibrarySource = {
      path: '/media/books',
      exists: true,
      is_directory: true,
      accessible: true,
      status: 'available',
    };
    const listing: LibraryDirectoryListing = {
      path: '/media/books',
      directories: [
        {
          name: 'nested',
          path: '/media/books/nested',
        },
      ],
      files: [
        {
          name: 'guard.epub',
          path: '/media/books/guard.epub',
          size: 42,
        },
      ],
    };

    const job: Job = {
      id: 'job-1',
      type: 'manual_import',
      status: 'queued',
      resource_id: 'paper-1',
      library_id: 'library-1',
      message: 'Queued metadata refresh',
      created_at: '2026-04-20T00:00:00Z',
      updated_at: '2026-04-20T00:00:00Z',
    };

    const jobs: JobListResponse = [job];
    const scanAck: ScanLibraryAck = {
      status: 'queued',
      job_id: 'job-2',
      resource_id: 'library-1',
    };
    const metadataAck: MetadataRefreshAck = {
      status: 'accepted',
      job_id: 'job-3',
      resource_id: 'paper-1',
    };
    const importAck: ImportLibraryAck = {
      status: 'queued',
      job_id: 'job-4',
      resource_id: 'library-1',
    };

    expect(source.status).toBe('available');
    expect(listing.files[0]?.name).toBe('guard.epub');
    expect(jobs[0]?.type).toBe('manual_import');
    expect(scanAck.resource_id).toBe('library-1');
    expect(metadataAck.status).toBe('accepted');
    expect(importAck.job_id).toBe('job-4');
  });

  it('builds the shared reader route for supported books', () => {
    expect(bookReadPath('book-1')).toBe('/books/book-1/read');
    expect(paperReadPath('paper-1')).toBe('/papers/paper-1/read');
  });
});
