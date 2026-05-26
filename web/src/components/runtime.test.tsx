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

    expect(screen.getByText('可用')).toBeInTheDocument();
    expect(screen.getByText('已挂载、是目录，且服务端可读取。')).toBeInTheDocument();
    expect(screen.getByText('存在 · 目录 · 可读')).toBeInTheDocument();

    expect(screen.getByText('无效')).toBeInTheDocument();
    expect(screen.getByText('路径存在，但不是目录，不能承载馆藏。')).toBeInTheDocument();
    expect(screen.getByText('path is not a directory')).toBeInTheDocument();

    expect(screen.getByText('不可访问')).toBeInTheDocument();
    expect(screen.getByText('路径是目录，但服务端当前无法读取。')).toBeInTheDocument();
    expect(screen.getByText('permission denied')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'missing' })).toBeInTheDocument();
    expect(screen.getByText('已配置为运行时根目录，但路径当前不存在。')).toBeInTheDocument();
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

    expect(screen.getByRole('heading', { name: '元数据刷新' })).toBeInTheDocument();
    expect(screen.getByText('Crossref rate limited the refresh request')).toBeInTheDocument();
    expect(screen.getByText('馆藏 papers · 资源 paper-1 · 元数据刷新请求')).toBeInTheDocument();
    expect(screen.getByText('写入元数据 · 80% · 错误 metadata_refresh_failed')).toBeInTheDocument();
    expect(screen.getByLabelText('任务进度 80%')).toBeInTheDocument();
    expect(screen.getByText('失败')).toBeInTheDocument();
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
    expect(screen.getByText('馆藏 Books · 手动导入 · 第 1 次 · 错误 import_scan_failed')).toBeInTheDocument();
    expect(screen.getByText('隔离 /data/quarantine/library-1/job-1/retry.epub')).toBeInTheDocument();
    expect(screen.getByText('文件 · 128 B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
    expect(screen.getByText('仍存在')).toBeInTheDocument();
  });
});
