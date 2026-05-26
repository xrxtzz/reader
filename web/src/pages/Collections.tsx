import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, Library, LibraryType } from '../api/client';
import { ContentCover, EmptyState, PageHeader, Panel, StatCard, StatusBadge } from '../components/ui';

const typeLabels: Record<LibraryType, string> = {
  book: '书籍',
  manga: '漫画',
  paper: '论文',
};

export default function Collections() {
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [featuredBooks, setFeaturedBooks] = useState<Book[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
  }, []);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return libraries;
    }
    return libraries.filter((library) => {
      return (
        library.name.toLowerCase().includes(normalized) ||
        library.path.toLowerCase().includes(normalized) ||
        library.type.toLowerCase().includes(normalized)
      );
    });
  }, [libraries, query]);

  const books = libraries.filter((library) => library.type === 'book').length;
  const manga = libraries.filter((library) => library.type === 'manga').length;
  const papers = libraries.filter((library) => library.type === 'paper').length;

  return (
    <div className="page-stack">
      <PageHeader title="书架" />

      <div className="editorial-layout">
        <div className="editorial-main">
          <Panel title="书籍封面">
            {loading ? (
              <p className="muted-copy">正在载入封面…</p>
            ) : featuredBooks.length === 0 ? (
              <EmptyState
                title="还没有书籍"
                description="导入内容后会显示在这里。"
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
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="馆藏目录">
            {loading ? (
              <p className="muted-copy">正在载入馆藏…</p>
            ) : filtered.length === 0 ? (
              <EmptyState
                title="没有匹配的馆藏"
                description="换个关键词试试。"
              />
            ) : (
              <div className="collection-sections">
                {(['book', 'manga', 'paper'] as LibraryType[]).map((type) => {
                  const group = filtered.filter((library) => library.type === type);
                  return (
                    <div key={type} className="collection-group">
                      <div className="collection-heading">
                        <h2>{typeLabels[type]}</h2>
                        <StatusBadge tone="neutral">{group.length}</StatusBadge>
                      </div>
                      {group.length === 0 ? (
                        <div className="mini-empty">暂无{typeLabels[type]}馆藏。</div>
                      ) : (
                        <div className="stack-list">
                          {group.map((library) => (
                            <Link key={library.id} className="list-row interactive-row" to={`/libraries/${library.id}`}>
                              <div>
                                <h3>{library.name}</h3>
                                <p>{library.path}</p>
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
                placeholder="按名称或路径筛选"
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

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
