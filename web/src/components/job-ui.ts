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

export function jobContext(job: Job) {
  return job.library_id || job.resource_id || 'No resource attached';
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
