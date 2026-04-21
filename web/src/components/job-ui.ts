import type { Job } from '../api/client';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function jobStatusTone(status: Job['status']): BadgeTone {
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

export function formatJobType(type: Job['type']) {
  return type.replace(/_/g, ' ');
}

export function formatJobStage(stage?: Job['stage']) {
  if (!stage) {
    return 'stage unavailable';
  }
  return stage.replace(/_/g, ' ');
}

export function formatJobSourceType(sourceType?: Job['source_type']) {
  if (!sourceType) {
    return '';
  }
  return sourceType.replace(/_/g, ' ');
}

export function formatJobProgress(progress?: number) {
  if (progress == null || Number.isNaN(progress)) {
    return '';
  }
  return `${Math.round(Math.min(Math.max(progress, 0), 1) * 100)}%`;
}

export function jobPrimaryCopy(job: Job) {
  if (job.message) {
    return job.message;
  }
  if (job.stage) {
    return formatJobStage(job.stage);
  }
  return jobContext(job);
}

export function jobContext(job: Job) {
  const parts = [
    job.library_id ? `library ${job.library_id}` : '',
    job.resource_id && job.resource_id !== job.library_id ? `resource ${job.resource_id}` : '',
    formatJobSourceType(job.source_type),
  ].filter(Boolean);
  return parts.join(' · ') || 'No resource attached';
}

export function jobPathSummary(job: Job) {
  const pathParts: string[] = [];
  if (job.source_path && job.target_path) {
    pathParts.push(`From ${job.source_path} to ${job.target_path}`);
  } else if (job.source_path) {
    pathParts.push(`Source ${job.source_path}`);
  } else if (job.target_path) {
    pathParts.push(`Target ${job.target_path}`);
  }
  if (job.quarantine_path) {
    pathParts.push(`Quarantine ${job.quarantine_path}`);
  }
  return pathParts.join(' · ');
}

export function jobRuntimeSummary(job: Job) {
  const parts = [
    job.stage ? formatJobStage(job.stage) : '',
    formatJobProgress(job.progress),
    job.attempt && job.attempt > 1 ? `attempt ${job.attempt}` : '',
    job.error_code ? `error ${job.error_code}` : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

function timestampValue(value: string) {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function latestJob(jobs: Job[]): Job | null {
  if (jobs.length === 0) {
    return null;
  }

  return jobs
    .slice()
    .sort((left, right) => {
      const updatedDelta = timestampValue(right.updated_at) - timestampValue(left.updated_at);
      if (updatedDelta !== 0) {
        return updatedDelta;
      }
      return timestampValue(right.created_at) - timestampValue(left.created_at);
    })[0] ?? null;
}
