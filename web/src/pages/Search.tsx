import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { ContentSummary, SearchResultType } from '../api/client';
import { ReaderIcon } from '../components/icons';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { contentTypeLabels, formatLabelForBook, mangaFormatLabel } from '../lib/copy';

type SearchTab = 'all' | SearchResultType;
type SearchSort = 'relevance' | 'title';
type SearchStatus = 'reading' | 'finished' | 'unread';
type SearchFormatKey = 'epub' | 'pdf' | 'txt' | 'mobi' | 'cbz' | 'manga';

interface SearchSummary {
  all: number;
  book: number;
  manga: number;
  paper: number;
}

interface HydratedResult extends ContentSummary {
  progressValue: number;
  status: SearchStatus;
  statusLabel: string;
  formatKey: SearchFormatKey;
  formatLabel: string;
}

const typeLabels: Record<SearchTab, string> = {
  all: '全部',
  book: '书籍',
  manga: '漫画',
  paper: '论文',
};

const statusLabels: Record<SearchStatus, string> = {
  reading: '在读',
  finished: '已读',
  unread: '未读',
};

const formatLabels: Record<SearchFormatKey, string> = {
  epub: 'EPUB',
  pdf: 'PDF',
  txt: 'TXT',
  mobi: 'MOBI',
  cbz: 'CBZ',
  manga: '漫画',
};

function formatKeyFor(result: ContentSummary): SearchFormatKey {
  if (result.type === 'paper') return 'pdf';
  if (result.type === 'manga') return result.format === 'cbz' ? 'cbz' : 'manga';
  const format = (result.format || '').toLowerCase();
  if (format === 'pdf' || format === 'txt' || format === 'mobi' || format === 'epub') {
    return format;
  }
  return 'epub';
}

function summarizeProgress(progress: ContentSummary['progress']): Pick<HydratedResult, 'progressValue' | 'status' | 'statusLabel'> {
  if (!progress) {
    return { progressValue: 0, status: 'unread', statusLabel: statusLabels.unread };
  }
  if (progress.is_finished) {
    return { progressValue: 1, status: 'finished', statusLabel: statusLabels.finished };
  }
  if (progress.progress > 0 || !!progress.position) {
    return { progressValue: Math.max(progress.progress, 0.04), status: 'reading', statusLabel: statusLabels.reading };
  }
  return { progressValue: 0, status: 'unread', statusLabel: statusLabels.unread };
}

function SearchTabButton({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`search-tab-button${active ? ' is-active' : ''}`} onClick={onClick}>
      <span>{label}</span>
      <span>{count}</span>
    </button>
  );
}

function SearchFilterOption({
  label,
  count,
  checked,
  onChange,
}: {
  label: string;
  count: number;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="search-filter-option">
      <span className="search-filter-option-main">
        <input type="checkbox" checked={checked} onChange={onChange} />
        <span>{label}</span>
      </span>
      <span className="search-filter-count">{count}</span>
    </label>
  );
}

export default function Search() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get('q')?.trim() || '';
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [summary, setSummary] = useState<SearchSummary>({ all: 0, book: 0, manga: 0, paper: 0 });
  const [results, setResults] = useState<HydratedResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const [activeTab, setActiveTab] = useState<SearchTab>('all');
  const [sortBy, setSortBy] = useState<SearchSort>('relevance');
  const [selectedTypes, setSelectedTypes] = useState<Record<SearchResultType, boolean>>({
    book: true,
    manga: true,
    paper: true,
  });
  const [selectedStatuses, setSelectedStatuses] = useState<Record<SearchStatus, boolean>>({
    reading: false,
    finished: false,
    unread: false,
  });
  const [selectedFormats, setSelectedFormats] = useState<Record<SearchFormatKey, boolean>>({
    epub: false,
    pdf: false,
    txt: false,
    mobi: false,
    cbz: false,
    manga: false,
  });

  const statusCounts = useMemo(() => {
    return results.reduce(
      (acc, result) => {
        acc[result.status] += 1;
        return acc;
      },
      { reading: 0, finished: 0, unread: 0 } satisfies Record<SearchStatus, number>,
    );
  }, [results]);

  const formatCounts = useMemo(() => {
    return results.reduce(
      (acc, result) => {
        acc[result.formatKey] += 1;
        return acc;
      },
      { epub: 0, pdf: 0, txt: 0, mobi: 0, cbz: 0, manga: 0 } satisfies Record<SearchFormatKey, number>,
    );
  }, [results]);

  const filteredResults = useMemo(() => {
    const hasStatusFilter = Object.values(selectedStatuses).some(Boolean);
    const hasFormatFilter = Object.values(selectedFormats).some(Boolean);

    const visible = results
      .filter((result) => selectedTypes[result.type])
      .filter((result) => (activeTab === 'all' ? true : result.type === activeTab))
      .filter((result) => (hasStatusFilter ? selectedStatuses[result.status] : true))
      .filter((result) => (hasFormatFilter ? selectedFormats[result.formatKey] : true));

    if (sortBy === 'title') {
      return [...visible].sort((left, right) => left.title.localeCompare(right.title, 'zh-Hans-CN'));
    }

    return [...visible].sort((left, right) => (right.score || 0) - (left.score || 0));
  }, [activeTab, results, selectedFormats, selectedStatuses, selectedTypes, sortBy]);

  async function runSearch(rawQuery: string) {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setSubmittedQuery('');
      setSearched(false);
      setSummary({ all: 0, book: 0, manga: 0, paper: 0 });
      setResults([]);
      setError('');
      return;
    }

    setLoading(true);
    setError('');
    setSearched(true);
    setSubmittedQuery(trimmed);

    try {
      const [allResponse, booksResponse, mangaResponse, papersResponse] = await Promise.all([
        api.search({ q: trimmed, limit: 24 }),
        api.search({ q: trimmed, type: 'book', limit: 1 }),
        api.search({ q: trimmed, type: 'manga', limit: 1 }),
        api.search({ q: trimmed, type: 'paper', limit: 1 }),
      ]);

      const hydrated = allResponse.results.map((result) => {
        const formatKey = formatKeyFor(result);
        return {
          ...result,
          title: result.title || result.id,
          resume_href: result.resume_href || result.detail_href || '/',
          detail_href: result.detail_href || '/',
          formatKey,
          formatLabel: result.type === 'manga' ? mangaFormatLabel(result.chapter_count) : (result.type === 'paper' ? 'PDF' : formatLabelForBook(result.format)),
          ...summarizeProgress(result.progress),
        } satisfies HydratedResult;
      });

      setSummary({
        all: allResponse.total,
        book: booksResponse.total,
        manga: mangaResponse.total,
        paper: papersResponse.total,
      });
      setResults(hydrated);
    } catch (err) {
      setError(err instanceof Error ? err.message : '搜索失败');
      setResults([]);
      setSummary({ all: 0, book: 0, manga: 0, paper: 0 });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setQuery(urlQuery);

    if (!urlQuery) {
      setSubmittedQuery('');
      setSearched(false);
      setSummary({ all: 0, book: 0, manga: 0, paper: 0 });
      setResults([]);
      setError('');
      return;
    }

    void runSearch(urlQuery);
  }, [urlQuery]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchParams({});
      return;
    }

    setSearchParams({ q: trimmed });
  }

  function clearFilters() {
    setActiveTab('all');
    setSortBy('relevance');
    setSelectedTypes({ book: true, manga: true, paper: true });
    setSelectedStatuses({ reading: false, finished: false, unread: false });
    setSelectedFormats({ epub: false, pdf: false, txt: false, mobi: false, cbz: false, manga: false });
  }

  function toggleType(type: SearchResultType) {
    setSelectedTypes((current) => ({ ...current, [type]: !current[type] }));
  }

  function toggleStatus(status: SearchStatus) {
    setSelectedStatuses((current) => ({ ...current, [status]: !current[status] }));
  }

  function toggleFormat(format: SearchFormatKey) {
    setSelectedFormats((current) => ({ ...current, [format]: !current[format] }));
  }

  function activateTab(tab: SearchTab) {
    setActiveTab(tab);
    if (tab !== 'all') {
      setSelectedTypes((current) => ({ ...current, [tab]: true }));
    }
  }

  const hasActiveFilters = activeTab !== 'all'
    || Object.values(selectedStatuses).some(Boolean)
    || Object.values(selectedFormats).some(Boolean)
    || Object.values(selectedTypes).some((value) => !value);

  return (
    <div className="search-reference-page">
      <section className="search-reference-hero">
        <div className="search-reference-title-row">
          <h1 className="search-reference-title">搜索</h1>
        </div>

        <form className="search-reference-query-row" onSubmit={handleSubmit}>
          <div className="search-reference-query-shell">
            <input
              className="search-reference-query-input"
              placeholder="搜索书名、作者、标签、ISBN..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="search-reference-clear"
                onClick={() => {
                  setQuery('');
                  setSearchParams({});
                }}
                aria-label="清空关键词"
              >
                <ReaderIcon name="x" size={15} />
              </button>
            ) : null}
          </div>
          <button type="submit" className="search-reference-shortcut" disabled={loading}>
            {loading ? '…' : '搜索'}
          </button>
        </form>

        <p className="search-reference-context">
          {submittedQuery ? `${submittedQuery} · 书籍、漫画、论文` : '搜索书籍、漫画、论文'}
        </p>
      </section>

      <div className="search-reference-layout">
        <div className="search-reference-main">
          <div className="search-reference-toolbar">
            <div className="search-reference-tabs" role="tablist" aria-label="搜索结果类型">
              <SearchTabButton label={typeLabels.all} count={summary.all} active={activeTab === 'all'} onClick={() => activateTab('all')} />
              <SearchTabButton label={typeLabels.book} count={summary.book} active={activeTab === 'book'} onClick={() => activateTab('book')} />
              <SearchTabButton label={typeLabels.manga} count={summary.manga} active={activeTab === 'manga'} onClick={() => activateTab('manga')} />
              <SearchTabButton label={typeLabels.paper} count={summary.paper} active={activeTab === 'paper'} onClick={() => activateTab('paper')} />
            </div>

            <label className="search-reference-sort">
              <span>排序</span>
              <select className="select-input search-reference-sort-select" value={sortBy} onChange={(event) => setSortBy(event.target.value as SearchSort)}>
                <option value="relevance">相关性</option>
                <option value="title">标题</option>
              </select>
            </label>
          </div>

          <p className="muted-copy">仅筛选当前结果</p>

          <div className="search-reference-results">
            {loading ? (
              <LoadingState label="正在搜索…" />
            ) : error ? (
              <ErrorState
                title="搜索失败"
                description={error}
                action={(
                  <button type="button" className="button button-primary" onClick={() => void runSearch(submittedQuery)}>
                    重试
                  </button>
                )}
              />
            ) : filteredResults.length > 0 ? (
              filteredResults.map((result) => {
                const progressStyle: CSSProperties = {
                  background: `conic-gradient(var(--accent) ${Math.round(result.progressValue * 100)}%, rgba(210, 199, 184, 0.45) 0)`,
                };
                return (
                  <Link key={`${result.type}-${result.id}`} className="search-reference-row" to={result.detail_href}>
                    <div className="search-reference-cover">
                      {result.cover_url ? (
                        <img src={authUrl(result.cover_url)} alt={result.title} />
                      ) : (
                        <div className="search-reference-cover-fallback">{result.formatLabel}</div>
                      )}
                    </div>

                    <div className="search-reference-primary">
                      <h2>{result.title}</h2>
                      <p className="search-reference-subtitle">{result.subtitle || '作者未知'}</p>
                      <span className="search-reference-tag">{contentTypeLabels[result.type]}</span>
                      {result.library_name ? <span className="search-reference-library">{result.library_name}</span> : null}
                    </div>

                    <div className="search-reference-summary">
                      <p>{result.excerpt || result.meta || '打开详情查看更多信息。'}</p>
                      <span>{result.library_name || result.meta || contentTypeLabels[result.type]}</span>
                    </div>

                    <div className="search-reference-reading">
                      <div className="search-reference-progress" style={progressStyle}>
                        <span>{`${Math.round(result.progressValue * 100)}%`}</span>
                      </div>
                      <span>{result.statusLabel}</span>
                    </div>
                  </Link>
                );
              })
            ) : searched && hasActiveFilters ? (
              <EmptyState
                title="当前筛选没有结果"
                description="可以清空筛选，查看这次搜索的全部结果。"
                action={<button type="button" className="button button-secondary" onClick={clearFilters}>清空筛选</button>}
              />
            ) : searched ? (
              <EmptyState title="没有结果" description="换个关键词试试。" />
            ) : (
              <EmptyState title="开始搜索" description="输入关键词后显示结果。" />
            )}
          </div>
        </div>

        <aside className="search-reference-filters">
          <div className="search-filter-header">
            <h2>筛选</h2>
            <button type="button" className="search-filter-clear" onClick={clearFilters}>
              清空
            </button>
          </div>

          <section className="search-filter-section">
            <h3>内容类型</h3>
            <div className="search-filter-options">
              <SearchFilterOption label="书籍" count={summary.book} checked={selectedTypes.book} onChange={() => toggleType('book')} />
              <SearchFilterOption label="漫画" count={summary.manga} checked={selectedTypes.manga} onChange={() => toggleType('manga')} />
              <SearchFilterOption label="论文" count={summary.paper} checked={selectedTypes.paper} onChange={() => toggleType('paper')} />
            </div>
          </section>

          <section className="search-filter-section">
            <h3>状态</h3>
            <div className="search-filter-options">
              <SearchFilterOption label="在读" count={statusCounts.reading} checked={selectedStatuses.reading} onChange={() => toggleStatus('reading')} />
              <SearchFilterOption label="已读" count={statusCounts.finished} checked={selectedStatuses.finished} onChange={() => toggleStatus('finished')} />
              <SearchFilterOption label="未读" count={statusCounts.unread} checked={selectedStatuses.unread} onChange={() => toggleStatus('unread')} />
            </div>
          </section>

          <section className="search-filter-section">
            <h3>文件格式</h3>
            <div className="search-filter-options">
              {(Object.keys(formatLabels) as SearchFormatKey[]).map((format) => (
                <SearchFilterOption
                  key={format}
                  label={formatLabels[format]}
                  count={formatCounts[format]}
                  checked={selectedFormats[format]}
                  onChange={() => toggleFormat(format)}
                />
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
