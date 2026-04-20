import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Paper } from '../api/client';
import MetadataEditor from '../components/common/MetadataEditor';

const inputClass =
  'bg-gray-800 text-white border border-gray-700 rounded px-3 py-1.5 text-sm placeholder-gray-500 focus:border-gray-500 focus:outline-none';

export default function PaperLibrary() {
  const { libraryId } = useParams<{ libraryId: string }>();
  const [papers, setPapers] = useState<Paper[]>([]);
  const [search, setSearch] = useState('');
  const [year, setYear] = useState<number | ''>('');
  const [editingPaper, setEditingPaper] = useState<Paper | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadPapers = () => {
    if (!libraryId) return;
    api
      .getPapers({
        library: libraryId,
        search,
        ...(year !== '' && !Number.isNaN(year) ? { year } : {}),
      })
      .then(setPapers);
  };

  useEffect(() => {
    loadPapers();
  }, [libraryId, search, year]);

  const handleSavePaper = async (data: Record<string, string>) => {
    if (!editingPaper) return;
    await api.updatePaper(editingPaper.id, {
      ...data,
      year: data.year ? Number(data.year) : undefined,
    } as Partial<Paper>);
    loadPapers();
  };

  const handleRefreshPaper = async () => {
    if (!editingPaper) return;
    setRefreshing(true);
    try {
      await api.refreshPaperMetadata(editingPaper.id);
      loadPapers();
      setEditingPaper(null);
    } catch {}
    setRefreshing(false);
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">论文</h1>
        <span className="text-gray-400">{papers.length} 篇</span>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索标题..."
          className={`min-w-[12rem] flex-1 ${inputClass}`}
        />
        <input
          type="number"
          value={year === '' ? '' : year}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '') setYear('');
            else {
              const n = Number(v);
              setYear(Number.isNaN(n) ? '' : n);
            }
          }}
          placeholder="筛选年份"
          className={`w-28 ${inputClass}`}
          min={1900}
          max={2100}
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-gray-700 text-gray-400 text-sm">
              <th className="pb-3 pr-4">标题</th>
              <th className="pb-3 pr-4 w-48">作者</th>
              <th className="pb-3 pr-4 w-20">年份</th>
              <th className="pb-3 pr-4 w-40">期刊/会议</th>
              <th className="pb-3 pr-4 w-32">DOI</th>
              <th className="pb-3 w-16"></th>
            </tr>
          </thead>
          <tbody>
            {papers.map((p) => (
              <tr key={p.id} className="border-b border-gray-800 hover:bg-gray-800/50 transition">
                <td className="py-3 pr-4">
                  <Link to={`/paper/${p.id}/read`} className="text-white hover:text-blue-400 transition">
                    {p.title}
                  </Link>
                </td>
                <td className="py-3 pr-4 text-gray-400 text-sm">
                  {p.authors?.map((a) => a.name).join(', ') || '-'}
                </td>
                <td className="py-3 pr-4 text-gray-400 text-sm">{p.year || '-'}</td>
                <td className="py-3 pr-4 text-gray-400 text-sm truncate">{p.venue || '-'}</td>
                <td className="py-3 pr-4 text-gray-500 text-xs font-mono truncate">{p.doi || '-'}</td>
                <td className="py-3">
                  <button
                    onClick={() => setEditingPaper(p)}
                    className="text-gray-500 hover:text-white text-sm transition"
                    title="编辑元数据"
                  >
                    &#x22EF;
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editingPaper && (
        <MetadataEditor
          title="编辑论文元数据"
          fields={[
            { key: 'title', label: '标题', value: editingPaper.title },
            { key: 'abstract', label: '摘要', value: editingPaper.abstract || '', type: 'textarea' },
            { key: 'doi', label: 'DOI', value: editingPaper.doi || '' },
            { key: 'arxiv_id', label: 'arXiv ID', value: editingPaper.arxiv_id || '' },
            { key: 'year', label: '年份', value: String(editingPaper.year || ''), type: 'number' },
            { key: 'venue', label: '期刊/会议', value: editingPaper.venue || '' },
          ]}
          onSave={handleSavePaper}
          onClose={() => setEditingPaper(null)}
          onRefresh={handleRefreshPaper}
          refreshing={refreshing}
          metadataSource={editingPaper.metadata_source}
        />
      )}
    </div>
  );
}
