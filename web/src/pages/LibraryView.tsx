import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, Library, MangaSeries, Paper } from '../api/client';
import { ContentCover, EmptyState, ErrorState, LoadingState, PageHeader, Panel, StatCard, StatusBadge } from '../components/ui';
import { libraryTypeLabels } from '../lib/copy';
import { useAuthStore } from '../store/auth';

type LibraryItems =
  | { kind: 'book'; books: Book[]; total: number }
  | { kind: 'manga'; manga: MangaSeries[] }
  | { kind: 'paper'; papers: Paper[] };

function fileSize(bytes: number) {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export default function LibraryView() {
  const { libraryId } = useParams<{ libraryId: string }>();
  const user = useAuthStore((state) => state.user);
  const [library, setLibrary] = useState<Library | null>(null);
  const [items, setItems] = useState<LibraryItems | null>(null);
  const [draftQuery, setDraftQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  async function load(targetQuery = submittedQuery) {
    if (!libraryId) {
      return;
    }

    setLoading(true);
    setError('');

    try {
      const detail = await api.getLibrary(libraryId);
      setLibrary(detail);

      if (detail.type === 'book') {
        const response = await api.getBooks({ library: detail.id, limit: 36, search: targetQuery });
        setItems({ kind: 'book', books: response.data, total: response.total });
      } else if (detail.type === 'manga') {
        const response = await api.getMangaList({ library: detail.id, search: targetQuery });
        setItems({ kind: 'manga', manga: response });
      } else {
        const response = await api.getPapers({ library: detail.id, search: targetQuery });
        setItems({ kind: 'paper', papers: response });
      }
    } catch (err) {
      setLibrary(null);
      setItems(null);
      setError(err instanceof Error ? err.message : '读取馆藏失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedQuery(draftQuery.trim());
    await load(draftQuery.trim());
  }

  async function handleScan() {
    if (!libraryId) {
      return;
    }

    setScanning(true);
    try {
      await api.scanLibrary(libraryId);
      await load(submittedQuery);
    } catch (err) {
      setError(err instanceof Error ? err.message : '启动扫描失败');
    } finally {
      setScanning(false);
    }
  }

  const itemCount = useMemo(() => {
    if (!items) return 0;
    if (items.kind === 'book') return items.total;
    if (items.kind === 'manga') return items.manga.length;
    return items.papers.length;
  }, [items]);

  const hasFilter = submittedQuery.trim().length > 0;
  const emptyAction = user?.role === 'admin'
    ? <button type="button" className="button button-primary" onClick={() => void handleScan()} disabled={scanning}>{scanning ? '启动中…' : '扫描馆藏'}</button>
    : <Link className="button button-primary" to="/collections">回到馆藏</Link>;

  return (
    <div className="page-stack">
      <PageHeader
        title={library?.name || '馆藏'}
        description={library ? `${libraryTypeLabels[library.type]} · ${itemCount} 项` : '正在载入馆藏…'}
      />

      {error && !loading && !library ? (
        <ErrorState
          title="无法读取馆藏"
          description={error}
          action={(
            <button type="button" className="button button-primary" onClick={() => void load(submittedQuery)}>
              重试
            </button>
          )}
        />
      ) : (
        <div className="editorial-layout">
          <div className="editorial-main">
            <Panel title="内容">
              {loading ? (
                <LoadingState label="正在载入内容…" />
              ) : !items || itemCount === 0 ? (
                <EmptyState
                  title={hasFilter ? '没有匹配的内容' : '这里还没有内容'}
                  description={hasFilter ? '当前筛选没有结果。可以清空筛选后再看全部内容。' : (user?.role === 'admin' ? '扫描或导入后，内容会出现在这里。' : '这个馆藏还没有可阅读的内容。')}
                  action={hasFilter ? <button type="button" className="button button-secondary" onClick={() => { setDraftQuery(''); setSubmittedQuery(''); void load(''); }}>清空筛选</button> : emptyAction}
                />
              ) : items.kind === 'book' ? (
                <div className="cover-shelf-grid">
                  {items.books.map((book) => (
                    <Link key={book.id} className="book-card shelf-book-card" to={`/books/${book.id}`}>
                      <div className="cover-frame">
                        <ContentCover
                          src={book.cover_url ? authUrl(book.cover_url) : undefined}
                          alt={book.title}
                          label={book.format.toUpperCase()}
                          kind="book"
                        />
                      </div>
                      <div className="card-copy">
                        <span>{book.format.toUpperCase()} · {fileSize(book.file_size)}</span>
                        <h3>{book.title}</h3>
                        <p>{book.author || '作者未知'}</p>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : items.kind === 'manga' ? (
                <div className="cover-shelf-grid">
                  {items.manga.map((series) => (
                    <Link key={series.id} className="book-card shelf-book-card" to={`/manga/${series.id}`}>
                      <div className="cover-frame">
                        <ContentCover
                          src={series.cover_url ? authUrl(series.cover_url) : undefined}
                          alt={series.title}
                          label="漫画"
                          kind="manga"
                        />
                      </div>
                      <div className="card-copy">
                        <span>{series.chapter_count} 章</span>
                        <h3>{series.title}</h3>
                        <p>{series.author || series.artist || '作者未知'}</p>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="paper-browse-list">
                  {items.papers.map((paper) => (
                    <Link key={paper.id} className="paper-browse-row" to={`/papers/${paper.id}`}>
                      <div>
                        <h3>{paper.title}</h3>
                        <p>{paper.authors?.map((author) => author.name).join(', ') || '作者未知'}</p>
                      </div>
                      <div className="paper-browse-meta">
                        {paper.year ? <span>{paper.year}</span> : null}
                        {paper.venue ? <StatusBadge tone="neutral">{paper.venue}</StatusBadge> : null}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <aside className="editorial-rail">
            <Panel title="筛选">
              <form className="search-form search-form-column" onSubmit={handleSubmit}>
                <input
                  className="text-input"
                  placeholder="按名称搜索当前馆藏"
                  value={draftQuery}
                  onChange={(event) => setDraftQuery(event.target.value)}
                />
                <button type="submit" className="button button-primary">
                  应用筛选
                </button>
                {user?.role === 'admin' ? (
                  <button type="button" className="button button-secondary" onClick={handleScan} disabled={scanning}>
                    {scanning ? '启动中…' : '扫描馆藏'}
                  </button>
                ) : null}
              </form>

              <div className="context-grid">
                <div className="context-pill-row">
                  {library ? <StatusBadge tone="neutral">{libraryTypeLabels[library.type]}</StatusBadge> : null}
                </div>
              </div>
            </Panel>

            <Panel title="馆藏信息">
              <div className="rail-stat-grid">
                <StatCard label="当前结果" value={itemCount} />
                <StatCard label="类型" value={library ? libraryTypeLabels[library.type] : '—'} />
              </div>

              <div className="rail-link-grid">
                <Link className="feature-link" to="/collections">
                  <h3>全部馆藏</h3>
                  <p>回到馆藏列表。</p>
                </Link>
                <Link className="feature-link" to="/search">
                  <h3>搜索内容</h3>
                  <p>跨馆藏查找。</p>
                </Link>
              </div>
            </Panel>
          </aside>
        </div>
      )}

      {error && library ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
