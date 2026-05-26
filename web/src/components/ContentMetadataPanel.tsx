import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Job, MetadataRefreshAck } from '../api/client';
import { useAuthStore } from '../store/auth';
import { ReaderIcon } from './icons';
import { formatJobStatus, formatTimestamp, jobStatusTone, latestJob } from './job-ui';
import { Panel, StatusBadge } from './ui';

async function fetchLatestMetadataRefresh(resourceId: string) {
  const jobs = await api.getJobs({
    type: 'metadata_refresh',
    resourceId,
  });
  return latestJob(jobs);
}

function formatAckNotice(ack: MetadataRefreshAck) {
  return ack.job_id ? `已提交 · 任务 ${ack.job_id}` : `已提交 · ${ack.status}`;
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
          setJobsError(err instanceof Error ? err.message : '读取刷新记录失败');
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
      setRefreshError(err instanceof Error ? err.message : '提交刷新失败');
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <Panel
      title="元数据"
      action={
        isAdmin ? (
          <button type="button" className="button button-secondary" onClick={() => void handleRefresh()} disabled={refreshing}>
            <ReaderIcon name="refresh" size={16} />
            {refreshing ? '提交中…' : '刷新元数据'}
          </button>
        ) : null
      }
    >
      <div className="detail-copy standalone-copy">
        <dl className="detail-list">
          <div>
            <dt>来源</dt>
            <dd>{metadataSource || '未知'}</dd>
          </div>
          {isAdmin ? (
            <>
              <div>
                <dt>最近刷新</dt>
                <dd>
                  {jobsLoading ? (
                    '读取中…'
                  ) : recentJob ? (
                    <span className="row-meta">
                      <StatusBadge tone={jobStatusTone(recentJob.status)}>
                        {formatJobStatus(recentJob.status)}
                      </StatusBadge>
                      <span>{formatTimestamp(recentJob.updated_at)}</span>
                    </span>
                  ) : (
                    '暂无'
                  )}
                </dd>
              </div>
              <div>
                <dt>状态</dt>
                <dd>
                  {jobsLoading
                    ? '读取中…'
                    : recentJob?.message || '无'}
                </dd>
              </div>
              {recentJob?.error_code ? (
                <div>
                  <dt>错误代码</dt>
                  <dd>{recentJob.error_code}</dd>
                </div>
              ) : null}
              {ackNotice ? (
                <div>
                  <dt>最近请求</dt>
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
