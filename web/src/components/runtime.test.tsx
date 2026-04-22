import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { JobList, LibrarySourceList, QuarantineList } from './runtime';

describe('LibrarySourceList', () => {
  it('renders detailed source health instead of a single exists state', () => {
    render(
      <LibrarySourceList
        selectedRoot="/media/books"
        onSelect={vi.fn()}
        sources={[
          {
            path: '/media/books',
            exists: true,
            is_directory: true,
            accessible: true,
            status: 'available',
          },
          {
            path: '/media/drop',
            exists: true,
            is_directory: false,
            accessible: false,
            status: 'invalid',
            error: 'path is not a directory',
          },
          {
            path: '/media/private',
            exists: true,
            is_directory: true,
            accessible: false,
            status: 'inaccessible',
            error: 'permission denied',
          },
          {
            path: '/media/missing',
            exists: false,
            is_directory: false,
            accessible: false,
            status: 'missing',
            error: 'stat /media/missing: no such file or directory',
          },
        ]}
      />,
    );

    expect(screen.getByText('available')).toBeInTheDocument();
    expect(screen.getByText('Mounted, recognized as a directory, and readable by the server runtime.')).toBeInTheDocument();
    expect(screen.getByText('exists · directory · readable')).toBeInTheDocument();

    expect(screen.getByText('invalid')).toBeInTheDocument();
    expect(screen.getByText('The path exists, but it is not a directory and cannot host a library.')).toBeInTheDocument();
    expect(screen.getByText('path is not a directory')).toBeInTheDocument();

    expect(screen.getByText('inaccessible')).toBeInTheDocument();
    expect(screen.getByText('The path exists as a directory, but the server cannot read it right now.')).toBeInTheDocument();
    expect(screen.getByText('permission denied')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'missing' })).toBeInTheDocument();
    expect(screen.getByText('Configured in runtime roots, but the path does not currently exist.')).toBeInTheDocument();
    expect(screen.getByText('stat /media/missing: no such file or directory')).toBeInTheDocument();
  });
});

describe('JobList', () => {
  it('renders metadata refresh jobs and shows job messages ahead of fallback identifiers', () => {
    render(
      <JobList
        emptyTitle="No jobs"
        emptyDescription="Nothing queued"
        jobs={[
          {
            id: 'job-1',
            type: 'metadata_refresh',
            status: 'failed',
            stage: 'applying_metadata',
            progress: 0.8,
            resource_id: 'paper-1',
            library_id: 'papers',
            message: 'Crossref rate limited the refresh request',
            source_type: 'metadata_refresh_request',
            error_code: 'metadata_refresh_failed',
            created_at: '2026-04-20T00:00:00Z',
            updated_at: '2026-04-20T00:05:00Z',
          },
        ]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'metadata refresh' })).toBeInTheDocument();
    expect(screen.getByText('Crossref rate limited the refresh request')).toBeInTheDocument();
    expect(screen.getByText('library papers · resource paper-1 · metadata refresh request')).toBeInTheDocument();
    expect(screen.getByText('applying metadata · 80% · error metadata_refresh_failed')).toBeInTheDocument();
    expect(screen.getByLabelText('Job progress 80%')).toBeInTheDocument();
    expect(screen.getByText('failed')).toBeInTheDocument();
  });
});

describe('QuarantineList', () => {
  it('renders dedicated quarantine state alongside retry controls', () => {
    render(
      <QuarantineList
        emptyTitle="No quarantine"
        emptyDescription="Nothing isolated"
        retryingJobId=""
        onRetry={vi.fn()}
        entries={[
          {
            job_id: 'job-1',
            job_type: 'manual_import',
            library_id: 'library-1',
            library_name: 'Books',
            source_path: '/media/drop/retry.epub',
            target_path: '/media/books/retry.epub',
            quarantine_path: '/data/quarantine/library-1/job-1/retry.epub',
            message: 'scan failed',
            error_code: 'import_scan_failed',
            retryable: true,
            attempt: 1,
            exists: true,
            is_directory: false,
            size_bytes: 128,
            file_count: 1,
            created_at: '2026-04-20T00:00:00Z',
            updated_at: '2026-04-20T00:05:00Z',
          },
        ]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'retry.epub' })).toBeInTheDocument();
    expect(screen.getByText('scan failed')).toBeInTheDocument();
    expect(screen.getByText('library Books · manual import · attempt 1 · error import_scan_failed')).toBeInTheDocument();
    expect(screen.getByText('Quarantine /data/quarantine/library-1/job-1/retry.epub')).toBeInTheDocument();
    expect(screen.getByText('file · 128 B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByText('present')).toBeInTheDocument();
  });
});
