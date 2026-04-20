import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { JobList, LibrarySourceList } from './runtime';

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

    expect(screen.getByText('missing')).toBeInTheDocument();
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
            resource_id: 'paper-1',
            library_id: 'papers',
            message: 'Crossref rate limited the refresh request',
            created_at: '2026-04-20T00:00:00Z',
            updated_at: '2026-04-20T00:05:00Z',
          },
        ]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'metadata refresh' })).toBeInTheDocument();
    expect(screen.getByText('Crossref rate limited the refresh request')).toBeInTheDocument();
    expect(screen.getByText('papers')).toBeInTheDocument();
    expect(screen.getByText('failed')).toBeInTheDocument();
  });
});
