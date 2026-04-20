import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { api } from '../api/client';

interface SearchResult {
  id: string;
  type: 'book' | 'manga' | 'paper';
  score: number;
}

export default function Search() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQ = searchParams.get('q') || '';
  const initialType = searchParams.get('type') || '';
  const [query, setQuery] = useState(initialQ);
  const [typeFilter, setTypeFilter] = useState(initialType);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [titles, setTitles] = useState<Record<string, string>>({});

  const doSearch = (q: string, type: string) => {
    if (!q.trim()) {
      setResults([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    api.search({ q: q.trim(), type: type || undefined, limit: 50 })
      .then((data) => {
        setResults(data.results || []);
        setTotal(data.total || 0);
        resolveNames(data.results || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  const resolveNames = async (items: SearchResult[]) => {
    const newTitles: Record<string, string> = {};

    await Promise.allSettled(
      items.map(async (item) => {
        try {
          if (item.type === 'book') {
            const data = await api.getBook(item.id);
            newTitles[item.id] = data.title || item.id;
          } else if (item.type === 'manga') {
            const data = await api.getManga(item.id);
            newTitles[item.id] = data.series?.title || item.id;
          } else if (item.type === 'paper') {
            const data = await api.getPaper(item.id);
            newTitles[item.id] = data.title || item.id;
          }
        } catch {
          newTitles[item.id] = item.id;
        }
      }),
    );
    setTitles((prev) => ({ ...prev, ...newTitles }));
  };

  useEffect(() => {
    if (initialQ) doSearch(initialQ, initialType);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchParams(query ? { q: query, ...(typeFilter ? { type: typeFilter } : {}) } : {});
    doSearch(query, typeFilter);
  };

  const typeLabels: Record<string, string> = { book: '书籍', manga: '漫画', paper: '论文' };
  const typeColors: Record<string, string> = {
    book: 'bg-blue-600',
    manga: 'bg-purple-600',
    paper: 'bg-green-600',
  };

  const getLink = (item: SearchResult) => {
    if (item.type === 'book') return `/book/${item.id}/read`;
    if (item.type === 'manga') return `/manga/${item.id}`;
    if (item.type === 'paper') return `/paper/${item.id}/read`;
    return '/';
  };

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold text-white mb-6">搜索</h1>

      <form onSubmit={handleSubmit} className="flex gap-3 mb-6">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索书籍、漫画、论文..."
          className="flex-1 bg-gray-800 text-white border border-gray-700 rounded-lg px-4 py-2 placeholder-gray-500 focus:border-blue-500 focus:outline-none"
          autoFocus
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="bg-gray-800 text-white border border-gray-700 rounded-lg px-3 py-2 text-sm focus:border-gray-500 focus:outline-none"
        >
          <option value="">全部类型</option>
          <option value="book">书籍</option>
          <option value="manga">漫画</option>
          <option value="paper">论文</option>
        </select>
        <button
          type="submit"
          className="px-5 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition text-sm font-medium"
        >
          搜索
        </button>
      </form>

      {loading && <p className="text-gray-400">搜索中...</p>}

      {!loading && results.length > 0 && (
        <>
          <p className="text-gray-400 text-sm mb-4">找到 {total} 个结果</p>
          <div className="space-y-2">
            {results.map((item) => (
              <Link
                key={`${item.type}-${item.id}`}
                to={getLink(item)}
                className="flex items-center gap-4 p-4 bg-gray-800 rounded-lg border border-gray-700 hover:border-gray-600 transition"
              >
                <span className={`${typeColors[item.type]} text-white text-xs px-2 py-0.5 rounded font-medium`}>
                  {typeLabels[item.type]}
                </span>
                <span className="text-white flex-1 truncate">
                  {titles[item.id] || item.id}
                </span>
                <span className="text-gray-500 text-xs">
                  相关度 {Math.round(item.score * 100) / 100}
                </span>
              </Link>
            ))}
          </div>
        </>
      )}

      {!loading && query && results.length === 0 && (
        <div className="text-gray-400 text-center py-16">
          <p className="text-lg mb-2">没有找到结果</p>
          <p className="text-sm">试试其他关键词</p>
        </div>
      )}
    </div>
  );
}
