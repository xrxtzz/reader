import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bookReadPath, paperReadPath } from './client';
import type {
  BatchReadingProgressMap,
  ImportLibraryAck,
  Job,
  JobListResponse,
  LibraryDirectoryListing,
  LibraryIngestionSource,
  LibrarySource,
  MetadataRefreshAck,
  QuarantineEntry,
  ReadingProgress,
  ScanLibraryAck,
  UploadLibraryAck,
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
            stage: 'refreshing_metadata',
            progress: 0.35,
            resource_id: 'paper-1',
            library_id: 'library-1',
            source_type: 'metadata_refresh_request',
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
    expect(jobs[0]?.stage).toBe('refreshing_metadata');
    expect(jobs[0]?.progress).toBe(0.35);
    expect(jobs[0]?.source_type).toBe('metadata_refresh_request');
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
          visibility: 'private',
          access_user_ids: ['user-1'],
          scan_mode: 'manual',
          writable: true,
          import_policy: 'copy',
          metadata_auto_fetch: true,
          metadata_provider_order: ['google_books', 'open_library'],
          image_provider_order: ['google_books', 'open_library'],
          metadata_apply_policy: 'fill_missing',
          created_at: '2026-04-20T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const library = await api.updateLibrary('library-1', {
      name: 'Books Revised',
      type: 'book',
      path: '/media/books',
      visibility: 'private',
      access_user_ids: ['user-1'],
      scan_mode: 'manual',
      writable: true,
      import_policy: 'copy',
      metadata_auto_fetch: true,
      metadata_provider_order: ['google_books', 'open_library'],
      image_provider_order: ['google_books', 'open_library'],
      metadata_apply_policy: 'fill_missing',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/libraries/library-1');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({
        name: 'Books Revised',
        type: 'book',
        path: '/media/books',
        visibility: 'private',
        access_user_ids: ['user-1'],
        scan_mode: 'manual',
        writable: true,
        import_policy: 'copy',
        metadata_auto_fetch: true,
        metadata_provider_order: ['google_books', 'open_library'],
        image_provider_order: ['google_books', 'open_library'],
        metadata_apply_policy: 'fill_missing',
      }),
    });
    expect(library.name).toBe('Books Revised');
    expect(library.import_policy).toBe('copy');
    expect(library.scan_mode).toBe('manual');
  });

  it('manages library ingestion sources through per-library endpoints', async () => {
    const created: LibraryIngestionSource = {
      id: 'source-2',
      library_id: 'library-1',
      path: '/media/more-books',
      mode: 'watch_folder',
      writable: false,
      import_policy: 'reference',
      watch_enabled: true,
      is_primary: false,
      created_at: '2026-04-20T00:00:00Z',
      updated_at: '2026-04-20T00:00:00Z',
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([created]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(created), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...created, watch_enabled: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    vi.stubGlobal('fetch', fetchMock);

    const sources = await api.getLibraryIngestionSources('library-1');
    const source = await api.createLibraryIngestionSource('library-1', {
      path: '/media/more-books',
      writable: false,
      import_policy: 'reference',
      watch_enabled: true,
    });
    const updated = await api.updateLibraryIngestionSource('library-1', 'source-2', {
      watch_enabled: false,
    });
    await api.deleteLibraryIngestionSource('library-1', 'source-2');

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/libraries/library-1/sources');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/libraries/library-1/sources');
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        path: '/media/more-books',
        writable: false,
        import_policy: 'reference',
        watch_enabled: true,
      }),
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/v1/libraries/library-1/sources/source-2');
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({ watch_enabled: false }),
    });
    expect(fetchMock.mock.calls[3]?.[0]).toBe('/api/v1/libraries/library-1/sources/source-2');
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({ method: 'DELETE' });
    expect(sources[0]?.path).toBe('/media/more-books');
    expect(source.id).toBe('source-2');
    expect(updated.watch_enabled).toBe(false);
  });

  it('fetches metadata provider catalog through the dedicated endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          auto_fetch_default: true,
          libraries: [
            {
              type: 'book',
              metadata_downloaders: [{ name: 'google_books', label: 'Google Books' }],
              image_fetchers: [{ name: 'google_books', label: 'Google Books' }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const catalog = await api.getMetadataProviders();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/metadata/providers');
    expect(catalog.auto_fetch_default).toBe(true);
    expect(catalog.libraries[0]?.metadata_downloaders[0]?.name).toBe('google_books');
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

  it('posts multipart uploads to the library upload endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'queued',
          job_id: 'job-upload-1',
          resource_id: 'library-1',
          upload_id: 'upload-1',
        } satisfies UploadLibraryAck),
        { status: 202, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['epub-data'], 'guard.epub', { type: 'application/epub+zip' });
    const ack = await api.uploadLibrary('library-1', file);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/libraries/library-1/upload');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
    });
    const body = fetchMock.mock.calls[0]?.[1]?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('file')).toBe(file);
    expect(ack.upload_id).toBe('upload-1');
  });

  it('posts retry requests to the jobs retry endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'queued',
          job_id: 'job-retry-1',
          resource_id: 'library-1',
        }),
        { status: 202, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const ack = await api.retryJob('job-failed-1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/jobs/job-failed-1/retry');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
    expect(ack.job_id).toBe('job-retry-1');
  });

  it('fetches quarantine entries from the dedicated runtime endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            job_id: 'job-1',
            job_type: 'upload',
            library_id: 'library-1',
            library_name: 'Books',
            quarantine_path: '/data/quarantine/library-1/job-1/guard.epub',
            exists: true,
            is_directory: false,
            size_bytes: 128,
            file_count: 1,
            created_at: '2026-04-20T00:00:00Z',
            updated_at: '2026-04-20T00:05:00Z',
          } satisfies QuarantineEntry,
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    const entries = await api.getQuarantineEntries('library-1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/quarantine?library_id=library-1');
    expect(entries[0]?.quarantine_path).toBe('/data/quarantine/library-1/job-1/guard.epub');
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
    const uploadAck: UploadLibraryAck = {
      status: 'queued',
      job_id: 'job-5',
      resource_id: 'library-1',
      upload_id: 'upload-1',
    };

    expect(source.status).toBe('available');
    expect(listing.files[0]?.name).toBe('guard.epub');
    expect(jobs[0]?.type).toBe('manual_import');
    expect(scanAck.resource_id).toBe('library-1');
    expect(metadataAck.status).toBe('accepted');
    expect(importAck.job_id).toBe('job-4');
    expect(uploadAck.upload_id).toBe('upload-1');
  });

  it('builds the shared reader route for supported books', () => {
    expect(bookReadPath('book-1')).toBe('/books/book-1/read');
    expect(paperReadPath('paper-1')).toBe('/papers/paper-1/read');
  });
});
