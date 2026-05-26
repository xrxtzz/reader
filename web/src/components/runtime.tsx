import type { Job, LibrarySource, QuarantineEntry } from '../api/client';
import { EmptyState, StatusBadge } from './ui';
import {
  formatJobProgress,
  formatJobStatus,
  formatJobType,
  formatTimestamp,
  jobContext,
  jobPathSummary,
  jobPrimaryCopy,
  jobRuntimeSummary,
  jobStatusTone,
} from './job-ui';
import type { BadgeTone } from './job-ui';

function sourceStatusTone(status: LibrarySource['status']): BadgeTone {
  switch (status) {
    case 'available':
      return 'success';
    case 'missing':
      return 'danger';
    case 'invalid':
      return 'warning';
    case 'inaccessible':
      return 'warning';
    default:
      return 'neutral';
  }
}

function sourceStatusLabel(status: LibrarySource['status']) {
  const labels: Record<LibrarySource['status'], string> = {
    available: '可用',
    missing: '缺失',
    invalid: '无效',
    inaccessible: '不可访问',
  };
  return labels[status] ?? status;
}

function sourceStatusDescription(source: LibrarySource) {
  switch (source.status) {
    case 'available':
      return '已挂载、是目录，且服务端可读取。';
    case 'missing':
      return '已配置为运行时根目录，但路径当前不存在。';
    case 'invalid':
      return '路径存在，但不是目录，不能承载馆藏。';
    case 'inaccessible':
      return '路径是目录，但服务端当前无法读取。';
    default:
      return '运行时状态未知。';
  }
}

function sourceStatusFacts(source: LibrarySource) {
  return [
    source.exists ? '存在' : '缺失',
    source.is_directory ? '目录' : '非目录',
    source.accessible ? '可读' : '不可读',
  ].join(' · ');
}

function sourceDisplayName(path: string) {
  const segments = path.split('/').filter(Boolean);
  return segments[segments.length - 1] || path;
}

function formatBytes(value?: number) {
  if (value == null || Number.isNaN(value)) {
    return '';
  }
  if (value < 1024) {
    return `${value} B`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  if (value < 1024 * 1024 * 1024) {
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function LibrarySourceList({
  sources,
  selectedRoot,
  onSelect,
}: {
  sources: LibrarySource[];
  selectedRoot: string;
  onSelect: (path: string) => void;
}) {
  return (
    <div className="source-grid">
      {sources.map((source) => (
        <button
          type="button"
          key={source.path}
          className={`source-card${selectedRoot === source.path ? ' is-active' : ''}`}
          onClick={() => onSelect(source.path)}
        >
          <div>
            <h3>{sourceDisplayName(source.path)}</h3>
            <p className="source-card-path">{source.path}</p>
            <p>{sourceStatusDescription(source)}</p>
            <p>{sourceStatusFacts(source)}</p>
            {source.error ? <p>{source.error}</p> : null}
          </div>
          <StatusBadge tone={sourceStatusTone(source.status)}>
            {sourceStatusLabel(source.status)}
          </StatusBadge>
        </button>
      ))}
    </div>
  );
}

export function JobList({
  jobs,
  emptyTitle,
  emptyDescription,
  onRetry,
  retryingJobId,
}: {
  jobs: Job[];
  emptyTitle: string;
  emptyDescription: string;
  onRetry?: (job: Job) => void;
  retryingJobId?: string;
}) {
  if (jobs.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="stack-list">
	      {jobs.map((job) => (
	        <div key={job.id} className="list-row">
	          <div>
            <h3>{formatJobType(job.type)}</h3>
            <p>{jobPrimaryCopy(job)}</p>
            {jobPathSummary(job) ? <p>{jobPathSummary(job)}</p> : null}
            {jobContext(job) !== '未关联资源' ? <p>{jobContext(job)}</p> : null}
            {jobRuntimeSummary(job) ? <p>{jobRuntimeSummary(job)}</p> : null}
            {job.progress != null ? (
              <div className="job-progress" aria-label={`任务进度 ${formatJobProgress(job.progress) || '0%'}`}>
                <div className="job-progress-bar" style={{ width: formatJobProgress(job.progress) || '0%' }} />
              </div>
            ) : null}
          </div>
	          <div className="row-meta">
	            <StatusBadge tone={jobStatusTone(job.status)}>
	              {formatJobStatus(job.status)}
	            </StatusBadge>
	            {onRetry && job.status === 'failed' && job.retryable ? (
	              <button
	                type="button"
	                className="button button-secondary button-compact"
	                disabled={retryingJobId === job.id}
	                onClick={() => onRetry(job)}
	              >
	                {retryingJobId === job.id ? '重试中…' : '重试'}
	              </button>
	            ) : null}
	            <span>{formatTimestamp(job.updated_at)}</span>
	          </div>
	        </div>
      ))}
    </div>
  );
}

export function QuarantineList({
  entries,
  emptyTitle,
  emptyDescription,
  onRetry,
  retryingJobId,
}: {
  entries: QuarantineEntry[];
  emptyTitle: string;
  emptyDescription: string;
  onRetry?: (entry: QuarantineEntry) => void;
  retryingJobId?: string;
}) {
  if (entries.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="stack-list">
      {entries.map((entry) => {
        const storageFacts = entry.exists
          ? [entry.is_directory ? `${entry.file_count || 0} 个文件` : '文件', formatBytes(entry.size_bytes)].filter(Boolean).join(' · ')
          : '隔离目录中已缺失';

        return (
          <div key={entry.job_id} className="list-row">
            <div>
              <h3>{entry.quarantine_path.split('/').pop() || entry.quarantine_path}</h3>
              {entry.message ? <p>{entry.message}</p> : null}
              <p>
                {entry.library_name ? `馆藏 ${entry.library_name}` : '馆藏不可用'} · {formatJobType(entry.job_type)}
                {entry.attempt ? ` · 第 ${entry.attempt} 次` : ''}
                {entry.error_code ? ` · 错误 ${entry.error_code}` : ''}
              </p>
              <p>隔离 {entry.quarantine_path}</p>
              {entry.source_path ? <p>来源 {entry.source_path}</p> : null}
              {entry.target_path ? <p>目标 {entry.target_path}</p> : null}
              <p>{storageFacts}</p>
            </div>
            <div className="row-meta">
              <StatusBadge tone={entry.exists ? 'warning' : 'neutral'}>
                {entry.exists ? '仍存在' : '已缺失'}
              </StatusBadge>
              {onRetry && entry.retryable ? (
                <button
                  type="button"
                  className="button button-secondary button-compact"
                  disabled={retryingJobId === entry.job_id}
                  onClick={() => onRetry(entry)}
                >
                  {retryingJobId === entry.job_id ? '重试中…' : '重试'}
                </button>
              ) : null}
              <span>{formatTimestamp(entry.updated_at)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
