import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { ContentSummary, DashboardResponse } from '../api/client';
import { parsePdfPosition, parseTxtPosition } from '../components/readers/book-reader';
import { ReaderIcon, type ReaderIconName } from '../components/icons';
import { ErrorState, LoadingState } from '../components/ui';
import { contentTypeLabels, formatLabelForBook, mangaFormatLabel } from '../lib/copy';
import { useAuthStore } from '../store/auth';

type DashboardStatIconName = 'library' | 'reading' | 'finished' | 'recent';

const emptyDashboard: DashboardResponse = {
  continue_reading: [],
  recent_additions: [],
  recent_opened: [],
  totals: { book: 0, manga: 0, paper: 0 },
  active_count: 0,
  finished_count: 0,
};

function formatTimestamp(raw?: string, missingLabel = '已保存进度') {
  if (!raw) {
    return missingLabel;
  }

  const value = new Date(raw);
  if (Number.isNaN(value.getTime())) {
    return missingLabel;
  }

  const now = new Date();
  const sameYear = now.getFullYear() === value.getFullYear();
  const sameMonth = now.getMonth() === value.getMonth();
  const sameDate = now.getDate() === value.getDate();
  const diffDays = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(value.getFullYear(), value.getMonth(), value.getDate())) / 86400000);
  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(value);

  if (sameYear && sameMonth && sameDate) {
    return `今天 ${time}`;
  }

  if (diffDays === 1) {
    return `昨天 ${time}`;
  }

  return sameYear
    ? new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(value)
    : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
}

function readingMeta(item: ContentSummary) {
  const progress = item.progress;
  if (!progress) {
    return item.format ? formatLabelForBook(item.format) : contentTypeLabels[item.type];
  }

  if ((item.type === 'book' && item.format === 'pdf') || item.type === 'paper') {
    const position = parsePdfPosition(progress.position);
    if (position) {
      return `第 ${position.page} 页`;
    }
  }

  if (item.type === 'book' && item.format === 'txt') {
    const position = parseTxtPosition(progress.position);
    if (position) {
      return `${Math.round(position.scroll_ratio * 100)}%`;
    }
  }

  if (item.meta) {
    return item.meta;
  }

  if (progress.progress > 0) {
    return `${Math.round(progress.progress * 100)}%`;
  }

  return '已保存进度';
}

function progressValue(item: ContentSummary) {
  if (!item.progress) {
    return 0;
  }
  if (item.progress.is_finished) {
    return 1;
  }
  return Math.max(item.progress.progress, item.progress.position ? 0.04 : 0);
}

function itemFormatLabel(item: ContentSummary) {
  if (item.type === 'manga') {
    return mangaFormatLabel(item.chapter_count);
  }
  if (item.type === 'paper') {
    return 'PDF';
  }
  return formatLabelForBook(item.format);
}

function DashboardStatCard({
  icon,
  label,
  value,
  meta,
  accent,
}: {
  icon: DashboardStatIconName;
  label: string;
  value: string;
  meta?: ReactNode;
  accent?: string;
}) {
  return (
    <div className="dashboard-stat-card">
      <div className="dashboard-stat-head">
        <span className="dashboard-stat-icon" aria-hidden="true">
          <DashboardStatIcon name={icon} />
        </span>
        <span>{label}</span>
      </div>
      <div className="dashboard-stat-copy">
        <p className="dashboard-stat-value">{value}</p>
        {accent ? <span className="dashboard-stat-accent">{accent}</span> : null}
      </div>
      {meta ? <div className="dashboard-stat-meta">{meta}</div> : null}
    </div>
  );
}

function DashboardStatIcon({ name }: { name: DashboardStatIconName }) {
  const iconMap: Record<DashboardStatIconName, ReaderIconName> = {
    library: 'library',
    reading: 'book',
    finished: 'check',
    recent: 'clock',
  };

  return <ReaderIcon name={iconMap[name]} size={18} />;
}

function DashboardSectionTitle({
  title,
  action,
}: {
  title: string;
  action?: { label: string; to: string };
}) {
  return (
    <div className="dashboard-section-head">
      <h2>{title}</h2>
      {action ? <Link to={action.to}>{action.label}</Link> : null}
    </div>
  );
}

export default function Dashboard() {
  const user = useAuthStore((state) => state.user);
  const [snapshot, setSnapshot] = useState<DashboardResponse>(emptyDashboard);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const dashboard = await api.getDashboard();
        if (!active) {
          return;
        }
        setSnapshot({
          continue_reading: dashboard.continue_reading || [],
          recent_additions: dashboard.recent_additions || [],
          recent_opened: dashboard.recent_opened || [],
          totals: dashboard.totals || emptyDashboard.totals,
          active_count: dashboard.active_count || 0,
          finished_count: dashboard.finished_count || 0,
        });
      } catch (err) {
        if (!active) {
          return;
        }
        setError(err instanceof Error ? err.message : '读取概览失败');
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const totalContent = snapshot.totals.book + snapshot.totals.manga + snapshot.totals.paper;
  const distribution = useMemo(
    () => [
      { label: '书籍', value: snapshot.totals.book, color: '#1f6b49' },
      { label: '漫画', value: snapshot.totals.manga, color: '#315c9a' },
      { label: '论文', value: snapshot.totals.paper, color: '#d89230' },
    ],
    [snapshot.totals.book, snapshot.totals.manga, snapshot.totals.paper],
  );

  const donutStyle: CSSProperties = useMemo(() => {
    if (totalContent <= 0) {
      return {
        background: 'conic-gradient(rgba(225, 214, 199, 0.7) 100%, rgba(225, 214, 199, 0.7) 0)',
      };
    }

    let current = 0;
    const stops = distribution.map((segment) => {
      const start = current;
      const slice = (segment.value / totalContent) * 100;
      current += slice;
      return `${segment.color} ${start.toFixed(2)}% ${current.toFixed(2)}%`;
    });

    return { background: `conic-gradient(${stops.join(', ')})` };
  }, [distribution, totalContent]);
  const heroResumeTarget = snapshot.continue_reading[0]?.resume_href || '/collections';
  const heroResumeLabel = snapshot.continue_reading[0] ? '继续阅读' : '打开馆藏';
  const emptyActionHref = user?.role === 'admin' ? '/workbench' : '/collections';
  const emptyActionLabel = user?.role === 'admin' ? '去工作台扫描或导入' : '去馆藏';

  if (error && !loading) {
    return (
      <div className="dashboard-reference-page">
        <ErrorState
          title="无法读取首页"
          description={error}
          action={(
            <button type="button" className="button button-primary" onClick={() => setReloadKey((value) => value + 1)}>
              重试
            </button>
          )}
        />
      </div>
    );
  }

  return (
    <div className="dashboard-reference-page">
      <section className="dashboard-reference-hero dashboard-reference-hero-minimal">
        <div className="dashboard-reference-hero-copy">
          <h1>欢迎回来</h1>
          <p>继续上次读到的位置。</p>
        </div>
        <div className="dashboard-hero-actions">
          <Link className="dashboard-hero-action is-primary" to={heroResumeTarget}>
            {heroResumeLabel}
          </Link>
          <Link className="dashboard-hero-action" to="/search">
            搜索内容
          </Link>
        </div>
      </section>

      <div className="dashboard-reference-primary-grid">
        <section className="dashboard-reference-panel">
          <DashboardSectionTitle title="继续阅读" action={{ label: '馆藏', to: '/collections' }} />
          {loading ? (
            <LoadingState label="正在整理继续阅读…" />
          ) : snapshot.continue_reading.length > 0 ? (
            <div className="dashboard-reading-list">
              {snapshot.continue_reading.map((item) => (
                <Link
                  key={`${item.type}-${item.id}`}
                  className="dashboard-reading-row"
                  to={item.resume_href}
                  aria-label={`Continue ${item.title}`}
                >
                  <div className="dashboard-reading-cover">
                    {item.cover_url ? <img src={authUrl(item.cover_url)} alt={item.title} /> : <div className="dashboard-reading-fallback">{itemFormatLabel(item)}</div>}
                  </div>
                  <div className="dashboard-reading-main">
                    <div className="dashboard-reading-copy">
                      <h3>{item.title}</h3>
                      <p>{item.subtitle || '作者未知'}</p>
                      <div className="dashboard-tag-row">
                        <span className="dashboard-type-pill">{contentTypeLabels[item.type]}</span>
                        <span className="dashboard-reading-meta">{readingMeta(item)}</span>
                      </div>
                    </div>
                    <div className="dashboard-reading-progress">
                      <span>{`${Math.round(progressValue(item) * 100)}%`}</span>
                      <div className="dashboard-progress-track" aria-hidden="true">
                        <div className="dashboard-progress-fill" style={{ width: `${Math.round(progressValue(item) * 100)}%` }} />
                      </div>
                      <p>{formatTimestamp(item.progress?.updated_at)}</p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="dashboard-compact-empty">
              <span>还没有在读内容</span>
              <Link className="dashboard-inline-link" to={emptyActionHref}>
                {emptyActionLabel}
              </Link>
            </div>
          )}
        </section>

        <section className="dashboard-reference-panel">
          <DashboardSectionTitle title="最近加入" action={{ label: '全部', to: '/collections' }} />
          {loading ? (
            <LoadingState label="正在整理最近加入…" />
          ) : snapshot.recent_additions.length > 0 ? (
            <div className="dashboard-activity-list">
              {snapshot.recent_additions.map((item) => (
                <Link key={`${item.type}-${item.id}`} className="dashboard-activity-row" to={item.detail_href}>
                  <div className="dashboard-activity-cover">
                    {item.cover_url ? <img src={authUrl(item.cover_url)} alt={item.title} /> : <div className="dashboard-reading-fallback">{itemFormatLabel(item)}</div>}
                  </div>
                  <div className="dashboard-activity-copy">
                    <h3>{item.title}</h3>
                    <p>{item.subtitle || '作者未知'}</p>
                    <span className="dashboard-type-pill">{contentTypeLabels[item.type]}</span>
                    {item.library_name ? <span className="muted-copy">{item.library_name}</span> : null}
                  </div>
                  <div className="dashboard-activity-meta">
                    <span>{formatTimestamp(item.added_at, '已收录')}</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="dashboard-compact-empty">
              <span>还没有新内容</span>
              <Link className="dashboard-inline-link" to="/search">
                去搜索
              </Link>
            </div>
          )}
        </section>
      </div>

      <section className="dashboard-reference-stats dashboard-reference-stats-compact">
        <DashboardStatCard
          icon="library"
          label="总藏书"
          value={loading ? '...' : totalContent.toLocaleString('en-US')}
          meta={<span>{`书籍 ${snapshot.totals.book} · 漫画 ${snapshot.totals.manga} · 论文 ${snapshot.totals.paper}`}</span>}
        />
        <DashboardStatCard
          icon="reading"
          label="在读"
          value={loading ? '...' : String(snapshot.active_count)}
          accent={snapshot.continue_reading[0]?.title}
          meta={snapshot.continue_reading[0] ? <span>{snapshot.continue_reading[0].subtitle}</span> : undefined}
        />
        <DashboardStatCard
          icon="finished"
          label="已读"
          value={loading ? '...' : String(snapshot.finished_count)}
        />
        <DashboardStatCard
          icon="recent"
          label="最近加入"
          value={loading ? '...' : String(snapshot.recent_additions.length)}
          accent={snapshot.recent_additions[0]?.title}
          meta={snapshot.recent_additions[0] ? <span>{formatTimestamp(snapshot.recent_additions[0].added_at, '已收录')}</span> : undefined}
        />
      </section>

      {snapshot.recent_opened.length > 0 ? (
        <section className="dashboard-reference-panel">
          <DashboardSectionTitle title="最近打开" action={{ label: '搜索', to: '/search' }} />
          <div className="dashboard-shelf">
            {snapshot.recent_opened.map((item) => (
              <Link key={`${item.type}-${item.id}`} className="dashboard-shelf-card" to={item.detail_href}>
                <div className="dashboard-shelf-cover">
                  {item.cover_url ? <img src={authUrl(item.cover_url)} alt={item.title} /> : <div className="dashboard-reading-fallback">{itemFormatLabel(item)}</div>}
                </div>
                <div className="dashboard-shelf-copy">
                  <h3>{item.title}</h3>
                  <p>{item.subtitle || '作者未知'}</p>
                  <span className="dashboard-type-pill">{contentTypeLabels[item.type]}</span>
                  <div className="dashboard-progress-track" aria-hidden="true">
                    <div className="dashboard-progress-fill" style={{ width: `${Math.round(progressValue(item) * 100)}%` }} />
                  </div>
                  <div className="dashboard-shelf-meta">
                    <span>{item.library_name || item.meta || contentTypeLabels[item.type]}</span>
                    <span>{`${Math.round(progressValue(item) * 100)}%`}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="dashboard-reference-panel">
        <DashboardSectionTitle title="分类分布" action={{ label: '查看全部', to: '/collections' }} />
        <div className="dashboard-distribution">
          <div className="dashboard-donut" style={donutStyle}>
            <div>
              <strong>{loading ? '...' : totalContent.toLocaleString('en-US')}</strong>
              <span>总藏书</span>
            </div>
          </div>
          <div className="dashboard-distribution-list">
            {distribution.map((segment) => (
              <div key={segment.label} className="dashboard-distribution-row">
                <span className="dashboard-distribution-label">
                  <i style={{ backgroundColor: segment.color }} />
                  {segment.label}
                </span>
                <span>{totalContent > 0 ? `${Math.round((segment.value / totalContent) * 100)}%` : '0%'}</span>
                <span>{segment.value}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
