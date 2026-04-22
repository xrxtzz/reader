import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, authUrl, bookReadPath, paperReadPath } from '../api/client';
import type {
  BatchReadingProgressMap,
  Book,
  MangaSeries,
  Paper,
  ReadingContentType,
  ReadingProgress,
} from '../api/client';
import {
  hasSavedReadingState,
  isSupportedBookReaderFormat,
  parsePdfPosition,
  parseTxtPosition,
} from '../components/readers/book-reader';

type DashboardContentType = 'book' | 'manga' | 'paper';
type DashboardReadingState = 'reading' | 'finished' | 'unread';
type DashboardStatIconName = 'library' | 'reading' | 'finished' | 'recent';

interface DashboardItem {
  id: string;
  type: DashboardContentType;
  title: string;
  subtitle: string;
  meta: string;
  coverUrl?: string;
  detailHref: string;
  resumeHref: string;
  progress: ReadingProgress | null;
  progressValue: number;
  readingState: DashboardReadingState;
  typeLabel: string;
  formatLabel: string;
  addedAt?: string;
  updatedAt?: string;
}

interface DashboardSnapshot {
  continueReading: DashboardItem[];
  recentAdditions: DashboardItem[];
  recentOpened: DashboardItem[];
  totals: Record<DashboardContentType, number>;
  activeCount: number;
  finishedCount: number;
  timeline: number[];
}

const initialSnapshot: DashboardSnapshot = {
  continueReading: [],
  recentAdditions: [],
  recentOpened: [],
  totals: {
    book: 0,
    manga: 0,
    paper: 0,
  },
  activeCount: 0,
  finishedCount: 0,
  timeline: Array.from({ length: 14 }, () => 0),
};

async function safeBatchProgress(type: ReadingContentType, ids: string[]) {
  if (ids.length === 0) {
    return {} as BatchReadingProgressMap;
  }

  try {
    return await api.getBatchProgress(type, ids);
  } catch {
    return {} as BatchReadingProgressMap;
  }
}

function compareDateDesc(left?: string, right?: string) {
  return new Date(right || 0).getTime() - new Date(left || 0).getTime();
}

function summarizeProgress(progress?: ReadingProgress | null) {
  if (!progress) {
    return {
      progressValue: 0,
      readingState: 'unread' as DashboardReadingState,
    };
  }

  if (progress.is_finished) {
    return {
      progressValue: 1,
      readingState: 'finished' as DashboardReadingState,
    };
  }

  if (hasSavedReadingState(progress)) {
    return {
      progressValue: Math.max(progress.progress, 0.04),
      readingState: 'reading' as DashboardReadingState,
    };
  }

  return {
    progressValue: 0,
    readingState: 'unread' as DashboardReadingState,
  };
}

function formatTimestamp(raw?: string) {
  if (!raw) {
    return '已收录';
  }

  const value = new Date(raw);
  if (Number.isNaN(value.getTime())) {
    return '已收录';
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

function readingMeta(item: DashboardItem) {
  if (!item.progress) {
    return item.formatLabel;
  }

  if (item.type === 'book' && item.formatLabel === 'PDF') {
    const position = parsePdfPosition(item.progress.position);
    if (position) {
      return `第 ${position.page} 页`;
    }
  }

  if (item.type === 'paper') {
    const position = parsePdfPosition(item.progress.position);
    if (position) {
      return `第 ${position.page} 页`;
    }
  }

  if (item.type === 'book' && item.formatLabel === 'TXT') {
    const position = parseTxtPosition(item.progress.position);
    if (position) {
      return `${Math.round(position.scroll_ratio * 100)}%`;
    }
  }

  if (item.progress.progress > 0) {
    return `${Math.round(item.progress.progress * 100)}%`;
  }

  return '已保存进度';
}

function buildTimeline(items: DashboardItem[], size = 14) {
  const buckets = Array.from({ length: size }, () => 0);
  const today = new Date();
  const todayKey = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());

  items.forEach((item) => {
    if (!item.updatedAt) {
      return;
    }

    const value = new Date(item.updatedAt);
    if (Number.isNaN(value.getTime())) {
      return;
    }

    const bucketKey = Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
    const diff = Math.floor((todayKey - bucketKey) / 86400000);
    if (diff >= 0 && diff < size) {
      buckets[size - diff - 1] += 1;
    }
  });

  return buckets;
}

function toBookItem(book: Book, progress: ReadingProgress | null): DashboardItem {
  const summary = summarizeProgress(progress);

  return {
    id: book.id,
    type: 'book',
    title: book.title,
    subtitle: book.author || 'Unknown author',
    meta: book.publisher || '本地图书库',
    coverUrl: book.cover_url,
    detailHref: `/books/${book.id}`,
    resumeHref: isSupportedBookReaderFormat(book.format) ? bookReadPath(book.id) : `/books/${book.id}`,
    progress,
    progressValue: summary.progressValue,
    readingState: summary.readingState,
    typeLabel: 'book',
    formatLabel: book.format.toUpperCase(),
    addedAt: book.added_at,
    updatedAt: progress?.updated_at,
  };
}

function toMangaItem(series: MangaSeries, progress: ReadingProgress | null): DashboardItem {
  const summary = summarizeProgress(progress);

  return {
    id: series.id,
    type: 'manga',
    title: series.title,
    subtitle: series.author || series.artist || 'Unknown creators',
    meta: series.status || `${series.chapter_count} 话`,
    coverUrl: series.cover_url,
    detailHref: `/manga/${series.id}`,
    resumeHref: `/manga/${series.id}`,
    progress,
    progressValue: summary.progressValue,
    readingState: summary.readingState,
    typeLabel: 'manga',
    formatLabel: 'CBZ',
    updatedAt: progress?.updated_at,
  };
}

function toPaperItem(paper: Paper, progress: ReadingProgress | null): DashboardItem {
  const summary = summarizeProgress(progress);

  return {
    id: paper.id,
    type: 'paper',
    title: paper.title,
    subtitle: paper.authors?.map((author) => author.name).join(', ') || 'Unknown authors',
    meta: [paper.venue, paper.year].filter(Boolean).join(' · ') || '论文库',
    coverUrl: paper.cover_url,
    detailHref: `/papers/${paper.id}`,
    resumeHref: paperReadPath(paper.id),
    progress,
    progressValue: summary.progressValue,
    readingState: summary.readingState,
    typeLabel: 'paper',
    formatLabel: 'PDF',
    updatedAt: progress?.updated_at,
  };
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
  if (name === 'library') {
    return (
      <svg viewBox="0 0 24 24">
        <path d="M5.5 6.2a1.7 1.7 0 0 1 1.7-1.7h9.6a1.7 1.7 0 0 1 1.7 1.7v11.6a1.7 1.7 0 0 1-1.7 1.7H7.2a1.7 1.7 0 0 1-1.7-1.7z" />
        <path d="M9 4.5v15" />
      </svg>
    );
  }
  if (name === 'reading') {
    return (
      <svg viewBox="0 0 24 24">
        <circle cx="12" cy="7.8" r="2.9" />
        <path d="M6.8 18.7a5.2 5.2 0 0 1 10.4 0" />
      </svg>
    );
  }
  if (name === 'finished') {
    return (
      <svg viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="8.2" />
        <path d="m8.5 12.1 2.3 2.3 4.8-5" />
      </svg>
    );
  }
  if (name === 'recent') {
    return (
      <svg viewBox="0 0 24 24">
        <path d="M7 7.2h10" />
        <path d="M7 12h10" />
        <path d="M7 16.8h6.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24">
      <path d="M7 7.2h10" />
      <path d="M7 12h10" />
      <path d="M7 16.8h6.5" />
    </svg>
  );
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
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>(initialSnapshot);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const [booksResponse, mangaResponse, papersResponse] = await Promise.all([
          api.getBooks({ limit: 240 }),
          api.getMangaList(),
          api.getPapers(),
        ]);

        const books = booksResponse.data;
        const manga = mangaResponse;
        const papers = papersResponse;
        const [bookProgress, mangaProgress, paperProgress] = await Promise.all([
          safeBatchProgress('book', books.map((item) => item.id)),
          safeBatchProgress('manga', manga.map((item) => item.id)),
          safeBatchProgress('paper', papers.map((item) => item.id)),
        ]);

        const bookItems = books.map((book) => toBookItem(book, bookProgress[book.id] ?? null));
        const mangaItems = manga.map((series) => toMangaItem(series, mangaProgress[series.id] ?? null));
        const paperItems = papers.map((paper) => toPaperItem(paper, paperProgress[paper.id] ?? null));
        const allItems = [...bookItems, ...mangaItems, ...paperItems];

        const continueReading = allItems
          .filter((item) => item.readingState === 'reading')
          .sort((left, right) => compareDateDesc(left.updatedAt, right.updatedAt))
          .slice(0, 4);

        const recentBooks = [...bookItems].sort((left, right) => compareDateDesc(left.addedAt, right.addedAt));
        const recentAdditions = [...recentBooks.slice(0, 3), ...mangaItems.slice(0, 1), ...paperItems.slice(0, 1)].slice(0, 4);

        const recentOpened = [...allItems]
          .filter((item) => !!item.updatedAt)
          .sort((left, right) => compareDateDesc(left.updatedAt, right.updatedAt))
          .slice(0, 6);

        if (!active) {
          return;
        }

        setSnapshot({
          continueReading,
          recentAdditions,
          recentOpened,
          totals: {
            book: booksResponse.total,
            manga: manga.length,
            paper: papers.length,
          },
          activeCount: allItems.filter((item) => item.readingState === 'reading').length,
          finishedCount: allItems.filter((item) => item.readingState === 'finished').length,
          timeline: buildTimeline(allItems),
        });
      } catch (err) {
        if (!active) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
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
  }, []);

  const totalContent = snapshot.totals.book + snapshot.totals.manga + snapshot.totals.paper;
  const chartMax = Math.max(...snapshot.timeline, 1);
  const distribution = useMemo(
    () => [
      { label: '书籍', value: snapshot.totals.book, color: '#71876f' },
      { label: '漫画', value: snapshot.totals.manga, color: '#c5b59d' },
      { label: '论文', value: snapshot.totals.paper, color: '#e1d6c7' },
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
  const heroResumeTarget = snapshot.continueReading[0]?.resumeHref || '/collections';
  const heroResumeLabel = snapshot.continueReading[0] ? '继续阅读' : '打开书架';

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
          <DashboardSectionTitle title="继续阅读" action={{ label: '书架', to: '/collections' }} />
          {loading ? (
            <div className="dashboard-panel-empty">正在整理…</div>
          ) : snapshot.continueReading.length > 0 ? (
            <div className="dashboard-reading-list">
              {snapshot.continueReading.map((item) => (
                <Link
                  key={`${item.type}-${item.id}`}
                  className="dashboard-reading-row"
                  to={item.resumeHref}
                  aria-label={`Continue ${item.title}`}
                >
                  <div className="dashboard-reading-cover">
                    {item.coverUrl ? <img src={authUrl(item.coverUrl)} alt={item.title} /> : <div className="dashboard-reading-fallback">{item.formatLabel}</div>}
                  </div>
                  <div className="dashboard-reading-main">
                    <div className="dashboard-reading-copy">
                      <h3>{item.title}</h3>
                      <p>{item.subtitle}</p>
                      <div className="dashboard-tag-row">
                        <span className="dashboard-type-pill">{item.typeLabel}</span>
                        <span className="dashboard-reading-meta">{readingMeta(item)}</span>
                      </div>
                    </div>
                    <div className="dashboard-reading-progress">
                      <span>{`${Math.round(item.progressValue * 100)}%`}</span>
                      <div className="dashboard-progress-track" aria-hidden="true">
                        <div className="dashboard-progress-fill" style={{ width: `${Math.round(item.progressValue * 100)}%` }} />
                      </div>
                      <p>{formatTimestamp(item.updatedAt)}</p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="dashboard-compact-empty">
              <span>还没有在读内容</span>
              <Link className="dashboard-inline-link" to="/collections">
                去书架
              </Link>
            </div>
          )}
        </section>

        <section className="dashboard-reference-panel">
          <DashboardSectionTitle title="最近加入" action={{ label: '全部', to: '/collections' }} />
          {loading ? (
            <div className="dashboard-panel-empty">正在整理…</div>
          ) : snapshot.recentAdditions.length > 0 ? (
            <div className="dashboard-activity-list">
              {snapshot.recentAdditions.map((item) => (
                <Link key={`${item.type}-${item.id}`} className="dashboard-activity-row" to={item.detailHref}>
                  <div className="dashboard-activity-cover">
                    {item.coverUrl ? <img src={authUrl(item.coverUrl)} alt={item.title} /> : <div className="dashboard-reading-fallback">{item.formatLabel}</div>}
                  </div>
                  <div className="dashboard-activity-copy">
                    <h3>{item.title}</h3>
                    <p>{item.subtitle}</p>
                    <span className="dashboard-type-pill">{item.typeLabel}</span>
                  </div>
                  <div className="dashboard-activity-meta">
                    <span>{formatTimestamp(item.addedAt)}</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="dashboard-compact-empty">
              <span>还没有新内容</span>
              <Link className="dashboard-inline-link" to="/search">
                去发现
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
          value={loading ? '...' : String(snapshot.activeCount)}
          accent={snapshot.continueReading[0]?.title}
          meta={snapshot.continueReading[0] ? <span>{snapshot.continueReading[0].subtitle}</span> : undefined}
        />
        <DashboardStatCard
          icon="finished"
          label="已读"
          value={loading ? '...' : String(snapshot.finishedCount)}
        />
        <DashboardStatCard
          icon="recent"
          label="最近加入"
          value={loading ? '...' : String(snapshot.recentAdditions.length)}
          accent={snapshot.recentAdditions[0]?.title}
          meta={snapshot.recentAdditions[0] ? <span>{formatTimestamp(snapshot.recentAdditions[0].addedAt)}</span> : undefined}
        />
      </section>

      <div className="dashboard-reference-insights-grid">
        <section className="dashboard-reference-panel">
          <DashboardSectionTitle title="阅读统计" />
          <div className="dashboard-insight-card">
            <div className="dashboard-insight-metrics">
              <div>
                <span>当前在读</span>
                <strong>{snapshot.activeCount}</strong>
              </div>
              <div>
                <span>最近打开</span>
                <strong>{snapshot.recentOpened.length}</strong>
              </div>
            </div>
            <div className="dashboard-timeline">
              <div className="dashboard-timeline-bars" aria-hidden="true">
                {snapshot.timeline.map((value, index) => (
                  <span
                    key={`${index}-${value}`}
                    style={{ height: `${Math.max(14, (value / chartMax) * 100)}%` }}
                  />
                ))}
              </div>
              <div className="dashboard-timeline-labels">
                <span>14 天前</span>
                <span>最近</span>
              </div>
            </div>
          </div>
        </section>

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

      {snapshot.recentOpened.length > 0 ? (
        <section className="dashboard-reference-panel">
          <DashboardSectionTitle title="最近打开" action={{ label: '搜索', to: '/search' }} />
          <div className="dashboard-shelf">
            {snapshot.recentOpened.map((item) => (
              <Link key={`${item.type}-${item.id}`} className="dashboard-shelf-card" to={item.detailHref}>
                <div className="dashboard-shelf-cover">
                  {item.coverUrl ? <img src={authUrl(item.coverUrl)} alt={item.title} /> : <div className="dashboard-reading-fallback">{item.formatLabel}</div>}
                </div>
                <div className="dashboard-shelf-copy">
                  <h3>{item.title}</h3>
                  <p>{item.subtitle}</p>
                  <span className="dashboard-type-pill">{item.typeLabel}</span>
                  <div className="dashboard-progress-track" aria-hidden="true">
                    <div className="dashboard-progress-fill" style={{ width: `${Math.round(item.progressValue * 100)}%` }} />
                  </div>
                  <div className="dashboard-shelf-meta">
                    <span>{item.meta}</span>
                    <span>{`${Math.round(item.progressValue * 100)}%`}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
