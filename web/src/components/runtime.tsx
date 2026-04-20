import type { Job, LibrarySource } from '../api/client';
import { EmptyState, StatusBadge } from './ui';

type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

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

function jobStatusTone(status: Job['status']): BadgeTone {
  switch (status) {
    case 'succeeded':
      return 'success';
    case 'failed':
      return 'danger';
    case 'running':
      return 'warning';
    case 'queued':
      return 'info';
    default:
      return 'neutral';
  }
}

function formatJobType(type: Job['type']) {
  return type.replace(/_/g, ' ');
}

function jobContext(job: Job) {
  return job.library_id || job.resource_id || 'No resource attached';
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
            <h3>{source.path}</h3>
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
}: {
  jobs: Job[];
  emptyTitle: string;
  emptyDescription: string;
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
            <p>{job.message || jobContext(job)}</p>
            {job.message ? <p>{jobContext(job)}</p> : null}
          </div>
          <div className="row-meta">
            <StatusBadge tone={jobStatusTone(job.status)}>
              {job.status}
            </StatusBadge>
            <span>{formatDate(job.updated_at)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
