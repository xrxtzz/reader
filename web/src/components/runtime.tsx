import type { Job, LibrarySource, QuarantineEntry } from '../api/client';
import { EmptyState, StatusBadge } from './ui';
import {
  formatJobProgress,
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

function sourceStatusDescription(source: LibrarySource) {
  switch (source.status) {
    case 'available':
      return 'Mounted, recognized as a directory, and readable by the server runtime.';
    case 'missing':
      return 'Configured in runtime roots, but the path does not currently exist.';
    case 'invalid':
      return 'The path exists, but it is not a directory and cannot host a library.';
    case 'inaccessible':
      return 'The path exists as a directory, but the server cannot read it right now.';
    default:
      return 'Runtime status is unknown.';
  }
}

function sourceStatusFacts(source: LibrarySource) {
  return [
    source.exists ? 'exists' : 'missing',
    source.is_directory ? 'directory' : 'not a directory',
    source.accessible ? 'readable' : 'not readable',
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
            {source.status}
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
            {jobContext(job) !== 'No resource attached' ? <p>{jobContext(job)}</p> : null}
            {jobRuntimeSummary(job) ? <p>{jobRuntimeSummary(job)}</p> : null}
            {job.progress != null ? (
              <div className="job-progress" aria-label={`Job progress ${formatJobProgress(job.progress) || '0%'}`}>
                <div className="job-progress-bar" style={{ width: formatJobProgress(job.progress) || '0%' }} />
              </div>
            ) : null}
          </div>
	          <div className="row-meta">
	            <StatusBadge tone={jobStatusTone(job.status)}>
	              {job.status}
	            </StatusBadge>
	            {onRetry && job.status === 'failed' && job.retryable ? (
	              <button
	                type="button"
	                className="button button-secondary button-compact"
	                disabled={retryingJobId === job.id}
	                onClick={() => onRetry(job)}
	              >
	                {retryingJobId === job.id ? 'Retrying…' : 'Retry'}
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
          ? [entry.is_directory ? `${entry.file_count || 0} files` : 'file', formatBytes(entry.size_bytes)].filter(Boolean).join(' · ')
          : 'missing from quarantine root';

        return (
          <div key={entry.job_id} className="list-row">
            <div>
              <h3>{entry.quarantine_path.split('/').pop() || entry.quarantine_path}</h3>
              {entry.message ? <p>{entry.message}</p> : null}
              <p>
                {entry.library_name ? `library ${entry.library_name}` : 'library unavailable'} · {formatJobType(entry.job_type)}
                {entry.attempt ? ` · attempt ${entry.attempt}` : ''}
                {entry.error_code ? ` · error ${entry.error_code}` : ''}
              </p>
              <p>Quarantine {entry.quarantine_path}</p>
              {entry.source_path ? <p>Source {entry.source_path}</p> : null}
              {entry.target_path ? <p>Target {entry.target_path}</p> : null}
              <p>{storageFacts}</p>
            </div>
            <div className="row-meta">
              <StatusBadge tone={entry.exists ? 'warning' : 'neutral'}>
                {entry.exists ? 'present' : 'missing'}
              </StatusBadge>
              {onRetry && entry.retryable ? (
                <button
                  type="button"
                  className="button button-secondary button-compact"
                  disabled={retryingJobId === entry.job_id}
                  onClick={() => onRetry(entry)}
                >
                  {retryingJobId === entry.job_id ? 'Retrying…' : 'Retry'}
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
