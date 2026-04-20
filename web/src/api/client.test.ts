import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './client';
import type { Job, JobListResponse, LibrarySource, MetadataRefreshAck, ScanLibraryAck } from './client';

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
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/jobs?type=metadata_refresh&status=running&library_id=library-1');
    expect(jobs[0]?.type).toBe('metadata_refresh');
    expect(jobs[0]?.message).toBe('Fetching metadata from provider');
  });

  it('keeps library source, job list, and job ack types aligned with the documented contract', () => {
    const source: LibrarySource = {
      path: '/media/books',
      exists: true,
      is_directory: true,
      accessible: true,
      status: 'available',
    };

    const job: Job = {
      id: 'job-1',
      type: 'metadata_refresh',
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

    expect(source.status).toBe('available');
    expect(jobs[0]?.type).toBe('metadata_refresh');
    expect(scanAck.resource_id).toBe('library-1');
    expect(metadataAck.status).toBe('accepted');
  });
});
