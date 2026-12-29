import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, Library, MangaSeries, Paper } from '../api/client';
import { ContentCover, EmptyState, PageHeader, Panel, StatCard, StatusBadge } from '../components/ui';
import { organizationPath } from '../features/organization/organization';
import { useAuthStore } from '../store/auth';

type LibraryItems =
  | { kind: 'book'; books: Book[]; total: number }
  | { kind: 'manga'; manga: MangaSeries[] }
  | { kind: 'paper'; papers: Paper[] };

const typeLabels: Record<Library['type'], string> = {
  book: '书籍',
  manga: '漫画',
  paper: '论文',
};

const importPolicyLabels: Record<Library['import_policy'], string> = {
  reference: '引用',
  copy: '复制',
  move: '移动',
  hardlink: '硬链接',
};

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

  return (
    <div className="page-stack">
      <PageHeader
        title={library?.name || '馆藏'}
        description={library || !loading ? undefined : '正在载入馆藏…'}
        actions={library ? <Link className="button button-secondary" to={organizationPath(library.id)}>书架与标签</Link> : undefined}
      />

      <div className="editorial-layout">
        <div className="editorial-main">
          <Panel title="内容">
            {loading ? (
              <p className="muted-copy">正在载入内容…</p>
            ) : !items || itemCount === 0 ? (
              <EmptyState
                title="这里还没有内容"
                description="试试扫描或调整筛选条件。"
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
              <div className="cover-shelf-grid">
                {items.papers.map((paper) => (
                  <Link key={paper.id} className="book-card shelf-book-card" to={`/papers/${paper.id}`}>
                    <div className="cover-frame">
                      <ContentCover
                        src={paper.cover_url ? authUrl(paper.cover_url) : undefined}
                        alt={paper.title}
                        label="论文"
                        kind="paper"
                      />
                    </div>
                    <div className="card-copy">
                      <div className="context-pill-row">
                        {paper.year ? <span>{paper.year}</span> : null}
                        {paper.venue ? <StatusBadge tone="neutral">{paper.venue}</StatusBadge> : null}
                      </div>
                      <h3>{paper.title}</h3>
                      <p>{paper.authors?.map((author) => author.name).join(', ') || '作者未知'}</p>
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
                placeholder="搜索当前馆藏"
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
                {library ? <StatusBadge tone="neutral">{typeLabels[library.type]}</StatusBadge> : null}
                {library ? <StatusBadge tone={library.writable ? 'info' : 'neutral'}>{library.writable ? '可写' : '只读'}</StatusBadge> : null}
                {library ? <StatusBadge tone="neutral">{importPolicyLabels[library.import_policy]}</StatusBadge> : null}
              </div>
            </div>
          </Panel>

          <Panel title="馆藏信息">
            <div className="rail-stat-grid">
              <StatCard label="当前结果" value={itemCount} />
              <StatCard label="类型" value={library ? typeLabels[library.type] : '—'} />
              <StatCard label="访问" value={library ? (library.writable ? '可写' : '只读') : '—'} />
              <StatCard label="导入方式" value={library ? importPolicyLabels[library.import_policy] : '—'} />
            </div>

            <div className="rail-link-grid">
              <Link className="feature-link" to="/collections">
                <h3>全部馆藏</h3>
                <p>返回馆藏列表。</p>
              </Link>
              <Link className="feature-link" to="/search">
                <h3>搜索内容</h3>
                <p>跨馆藏查找。</p>
              </Link>
            </div>
          </Panel>
        </aside>
      </div>

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
