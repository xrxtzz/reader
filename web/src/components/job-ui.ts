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

export function formatJobStatus(status: Job['status']) {
  const labels: Record<Job['status'], string> = {
    queued: '排队中',
    running: '运行中',
    succeeded: '已完成',
    failed: '失败',
  };
  return labels[status] ?? status;
}

export function formatJobType(type: Job['type']) {
  const labels: Partial<Record<Job['type'], string>> = {
    scan: '馆藏扫描',
    manual_import: '手动导入',
    upload: '上传导入',
    metadata_refresh: '元数据刷新',
    thumbnail: '缩略图生成',
    text_extract: '全文提取',
  };
  return labels[type] ?? type.replace(/_/g, ' ');
}

export function formatJobStage(stage?: Job['stage']) {
  if (!stage) {
    return '阶段未知';
  }
  const labels: Partial<Record<NonNullable<Job['stage']>, string>> = {
    accepted: '已接收',
    staged: '已暂存',
    importing: '导入中',
    scanning: '扫描中',
    refreshing_metadata: '刷新元数据',
    applying_metadata: '写入元数据',
    generating_thumbnail: '生成缩略图',
    extracting_text: '提取全文',
    published: '已发布',
    failed: '失败',
  };
  return labels[stage] ?? stage.replace(/_/g, ' ');
}

export function formatJobSourceType(sourceType?: Job['source_type']) {
  if (!sourceType) {
    return '';
  }
  const labels: Partial<Record<NonNullable<Job['source_type']>, string>> = {
    library_scan_request: '馆藏扫描请求',
    watch_folder: '目录监听',
    upload: '上传',
    scheduler: '调度器',
    manual_import: '手动导入',
    metadata_refresh_request: '元数据刷新请求',
    processing_sweep: '处理巡检',
  };
  return labels[sourceType] ?? sourceType.replace(/_/g, ' ');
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
    job.library_id ? `馆藏 ${job.library_id}` : '',
    job.resource_id && job.resource_id !== job.library_id ? `资源 ${job.resource_id}` : '',
    formatJobSourceType(job.source_type),
  ].filter(Boolean);
  return parts.join(' · ') || '未关联资源';
}

export function jobPathSummary(job: Job) {
  const pathParts: string[] = [];
  if (job.source_path && job.target_path) {
    pathParts.push(`从 ${job.source_path} 到 ${job.target_path}`);
  } else if (job.source_path) {
    pathParts.push(`来源 ${job.source_path}`);
  } else if (job.target_path) {
    pathParts.push(`目标 ${job.target_path}`);
  }
  if (job.quarantine_path) {
    pathParts.push(`隔离 ${job.quarantine_path}`);
  }
  return pathParts.join(' · ');
}

export function jobRuntimeSummary(job: Job) {
  const parts = [
    job.stage ? formatJobStage(job.stage) : '',
    formatJobProgress(job.progress),
    job.attempt && job.attempt > 1 ? `第 ${job.attempt} 次` : '',
    job.error_code ? `错误 ${job.error_code}` : '',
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
