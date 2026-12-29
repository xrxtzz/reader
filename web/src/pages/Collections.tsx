import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, Library, LibraryType } from '../api/client';
import { ContentCover, EmptyState, ErrorState, LoadingState, PageHeader, Panel, StatCard, StatusBadge } from '../components/ui';
import { libraryTypeLabels } from '../lib/copy';
import { useAuthStore } from '../store/auth';

export default function Collections() {
  const user = useAuthStore((state) => state.user);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [featuredBooks, setFeaturedBooks] = useState<Book[]>([]);
  const [libraryNames, setLibraryNames] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const [librariesResponse, booksResponse] = await Promise.all([
          api.getLibraries(),
          api.getBooks({ limit: 10 }),
        ]);
        if (active) {
          setLibraries(librariesResponse);
          setFeaturedBooks(booksResponse.data.slice(0, 8));
          setLibraryNames(Object.fromEntries(librariesResponse.map((library) => [library.id, library.name])));
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '读取馆藏失败');
        }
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

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return libraries;
    }
    return libraries.filter((library) => library.name.toLowerCase().includes(normalized) || library.type.toLowerCase().includes(normalized));
  }, [libraries, query]);

  const books = libraries.filter((library) => library.type === 'book').length;
  const manga = libraries.filter((library) => library.type === 'manga').length;
  const papers = libraries.filter((library) => library.type === 'paper').length;
  const hasQuery = query.trim().length > 0;
  const emptyAction = user?.role === 'admin'
    ? <Link className="button button-primary" to="/workbench">去工作台扫描或导入</Link>
    : <Link className="button button-primary" to="/search">去搜索</Link>;

  return (
    <div className="page-stack">
      <PageHeader title="馆藏" />

      {error && !loading ? (
        <ErrorState
          title="无法读取馆藏"
          description={error}
          action={(
            <button type="button" className="button button-primary" onClick={() => setReloadKey((value) => value + 1)}>
              重试
            </button>
          )}
        />
      ) : (
        <div className="editorial-layout">
          <div className="editorial-main">
            <Panel title="最近加入">
              {loading ? (
                <LoadingState label="正在载入最近加入…" />
              ) : featuredBooks.length === 0 ? (
                <EmptyState
                  title="还没有最近加入的内容"
                  description="导入内容后会显示在这里，并标明所属馆藏。"
                  action={emptyAction}
                />
              ) : (
                <div className="cover-shelf-grid">
                  {featuredBooks.map((book) => (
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
                        <span>{book.format.toUpperCase()}</span>
                        <h3>{book.title}</h3>
                        <p>{book.author || '作者未知'}</p>
                        <p className="muted-copy">{libraryNames[book.library_id] || '所属馆藏'}</p>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="馆藏目录">
              {loading ? (
                <LoadingState label="正在载入馆藏…" />
              ) : libraries.length === 0 ? (
                <EmptyState
                  title="还没有馆藏"
                  description={user?.role === 'admin' ? '先到工作台注册馆藏并扫描内容。' : '当前账号还没有可访问的馆藏。'}
                  action={emptyAction}
                />
              ) : filtered.length === 0 ? (
                <EmptyState
                  title="没有匹配的馆藏"
                  description="当前筛选没有结果。可以清空筛选后再看全部馆藏。"
                  action={<button type="button" className="button button-secondary" onClick={() => setQuery('')}>清空筛选</button>}
                />
              ) : (
                <div className="collection-sections">
                  {(['book', 'manga', 'paper'] as LibraryType[]).map((type) => {
                    const group = filtered.filter((library) => library.type === type);
                    return (
                      <div key={type} className="collection-group">
                        <div className="collection-heading">
                          <h2>{libraryTypeLabels[type]}</h2>
                          <StatusBadge tone="neutral">{group.length}</StatusBadge>
                        </div>
                        {group.length === 0 ? (
                          <div className="mini-empty">{hasQuery ? `没有匹配的${libraryTypeLabels[type]}馆藏。` : `暂无${libraryTypeLabels[type]}馆藏。`}</div>
                        ) : (
                          <div className="stack-list">
                            {group.map((library) => (
                              <Link key={library.id} className="list-row interactive-row" to={`/libraries/${library.id}`}>
                                <div>
                                  <h3>{library.name}</h3>
                                  <p>{libraryTypeLabels[library.type]}</p>
                                </div>
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          </div>

          <aside className="editorial-rail">
            <Panel title="筛选">
              <div className="rail-stat-grid">
                <StatCard label="全部" value={libraries.length} />
                <StatCard label="书籍" value={books} />
                <StatCard label="漫画" value={manga} />
                <StatCard label="论文" value={papers} />
              </div>

              <label className="field">
                <span className="field-label">筛选馆藏</span>
                <input
                  className="text-input toolbar-input"
                  placeholder="按名称筛选"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>

              <div className="rail-link-grid">
                <Link className="feature-link" to="/search">
                  <h3>搜索全部内容</h3>
                  <p>跨馆藏查找。</p>
                </Link>
              </div>
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
