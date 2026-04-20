import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Job, MetadataRefreshAck } from '../api/client';
import { useAuthStore } from '../store/auth';
import { formatTimestamp, jobStatusTone, latestJob } from './job-ui';
import { Panel, StatusBadge } from './ui';

async function fetchLatestMetadataRefresh(resourceId: string) {
  const jobs = await api.getJobs({
    type: 'metadata_refresh',
    resourceId,
  });
  return latestJob(jobs);
}

function formatAckNotice(ack: MetadataRefreshAck) {
  return ack.job_id ? `Request ${ack.status} · job ${ack.job_id}` : `Request ${ack.status}`;
}

export function ContentMetadataPanel({
  metadataSource,
  resourceId,
  onRefresh,
}: {
  metadataSource?: string;
  resourceId: string;
  onRefresh: () => Promise<MetadataRefreshAck>;
}) {
  const isAdmin = useAuthStore((state) => state.user?.role === 'admin');
  const [recentJob, setRecentJob] = useState<Job | null>(null);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsError, setJobsError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [ackNotice, setAckNotice] = useState('');

  useEffect(() => {
    let active = true;

    async function loadLatestJob() {
      if (!isAdmin) {
        setRecentJob(null);
        setJobsError('');
        setAckNotice('');
        return;
      }

      setJobsLoading(true);
      setJobsError('');
      try {
        const job = await fetchLatestMetadataRefresh(resourceId);
        if (active) {
          setRecentJob(job);
        }
      } catch (err) {
        if (active) {
          setJobsError(err instanceof Error ? err.message : 'Failed to load metadata refresh jobs');
        }
      } finally {
        if (active) {
          setJobsLoading(false);
        }
      }
    }

    void loadLatestJob();
    return () => {
      active = false;
    };
  }, [isAdmin, resourceId]);

  async function handleRefresh() {
    setRefreshing(true);
    setRefreshError('');

    try {
      const ack = await onRefresh();
      setAckNotice(formatAckNotice(ack));
      const job = await fetchLatestMetadataRefresh(resourceId);
      setRecentJob(job);
    } catch (err) {
      setRefreshError(err instanceof Error ? err.message : 'Failed to queue metadata refresh');
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <Panel
      title="Metadata"
      subtitle={
        isAdmin
          ? 'Metadata provenance and the latest refresh state stay on the detail surface for admin review.'
          : 'Metadata provenance stays visible here while refresh controls remain admin-only.'
      }
      action={
        isAdmin ? (
          <button type="button" className="button button-secondary" onClick={() => void handleRefresh()} disabled={refreshing}>
            {refreshing ? 'Queueing refresh…' : 'Refresh metadata'}
          </button>
        ) : null
      }
    >
      <div className="detail-copy standalone-copy">
        <dl className="detail-list">
          <div>
            <dt>Source</dt>
            <dd>{metadataSource || 'Unknown source'}</dd>
          </div>
          {isAdmin ? (
            <>
              <div>
                <dt>Latest refresh</dt>
                <dd>
                  {jobsLoading ? (
                    'Loading refresh history…'
                  ) : recentJob ? (
                    <span className="row-meta">
                      <StatusBadge tone={jobStatusTone(recentJob.status)}>
                        {recentJob.status}
                      </StatusBadge>
                      <span>{formatTimestamp(recentJob.updated_at)}</span>
                    </span>
                  ) : (
                    'No metadata refresh job recorded yet.'
                  )}
                </dd>
              </div>
              <div>
                <dt>Message</dt>
                <dd>
                  {jobsLoading
                    ? 'Loading refresh history…'
                    : recentJob?.message || 'No status message recorded for the latest metadata refresh job.'}
                </dd>
              </div>
              {ackNotice ? (
                <div>
                  <dt>Latest request</dt>
                  <dd>{ackNotice}</dd>
                </div>
              ) : null}
            </>
          ) : null}
        </dl>
        {jobsError ? <p className="form-error">{jobsError}</p> : null}
        {refreshError ? <p className="form-error">{refreshError}</p> : null}
      </div>
    </Panel>
  );
}
