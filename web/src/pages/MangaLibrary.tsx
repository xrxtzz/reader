import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { MangaSeries } from '../api/client';

const inputClass =
  'bg-gray-800 text-white border border-gray-700 rounded px-3 py-1.5 text-sm placeholder-gray-500 focus:border-gray-500 focus:outline-none';

export default function MangaLibrary() {
  const { libraryId } = useParams<{ libraryId: string }>();
  const [series, setSeries] = useState<MangaSeries[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!libraryId) return;
    api.getMangaList({ library: libraryId, search, status }).then(setSeries);
  }, [libraryId, search, status]);

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">漫画</h1>
        <span className="text-gray-400">{series.length} 部</span>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索标题..."
          className={`min-w-[12rem] flex-1 ${inputClass}`}
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className={inputClass}
          aria-label="筛选状态"
        >
          <option value="">筛选状态</option>
          <option value="ongoing">连载中</option>
          <option value="completed">已完结</option>
          <option value="hiatus">休刊</option>
        </select>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-4">
        {series.map((s) => (
          <Link key={s.id} to={`/manga/${s.id}`} className="group">
            <div className="aspect-[2/3] bg-gray-800 rounded-lg overflow-hidden mb-2 border border-gray-700 group-hover:border-gray-500 transition">
              {s.cover_url ? (
                <img src={authUrl(s.cover_url!)} alt={s.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-gray-500 p-2 text-center text-sm">
                  {s.title}
                </div>
              )}
            </div>
            <p className="text-white text-sm truncate">{s.title}</p>
            <p className="text-gray-400 text-xs">{s.chapter_count} 话</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
