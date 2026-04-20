import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { MangaSeries, MangaChapter, ReadingProgress } from '../api/client';
import MetadataEditor from '../components/common/MetadataEditor';

export default function MangaDetail() {
  const { seriesId } = useParams<{ seriesId: string }>();
  const [series, setSeries] = useState<MangaSeries | null>(null);
  const [chapters, setChapters] = useState<MangaChapter[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, ReadingProgress>>({});
  const [continueChapterId, setContinueChapterId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!seriesId) return;
    api.getManga(seriesId).then((data) => {
      setSeries(data.series);
      const chs = data.chapters || [];
      setChapters(chs);

      if (chs.length > 0) {
        const ids = chs.map((c) => c.id);
        api.getBatchProgress('manga_chapter', ids).then((pm) => {
          setProgressMap(pm);

          // Find the chapter to continue: first unfinished with progress, or first after last finished
          let lastFinishedIdx = -1;
          let inProgressId: string | null = null;
          for (let i = 0; i < chs.length; i++) {
            const p = pm[chs[i].id];
            if (p?.is_finished) {
              lastFinishedIdx = i;
            } else if (p?.progress > 0 && !inProgressId) {
              inProgressId = chs[i].id;
            }
          }

          if (inProgressId) {
            setContinueChapterId(inProgressId);
          } else if (lastFinishedIdx >= 0 && lastFinishedIdx < chs.length - 1) {
            setContinueChapterId(chs[lastFinishedIdx + 1].id);
          } else if (lastFinishedIdx === -1 && chs.length > 0) {
            setContinueChapterId(chs[0].id);
          }
        }).catch(() => {});
      }
    });
  }, [seriesId]);

  const handleRefresh = async () => {
    if (!seriesId) return;
    setRefreshing(true);
    try {
      await api.refreshMangaMetadata(seriesId);
      const data = await api.getManga(seriesId);
      setSeries(data.series);
    } catch {}
    setRefreshing(false);
  };

  const handleSave = async (data: Record<string, string>) => {
    if (!seriesId) return;
    await api.updateManga(seriesId, data);
    const fresh = await api.getManga(seriesId);
    setSeries(fresh.series);
  };

  if (!series) return <div className="p-6 text-gray-400">加载中...</div>;

  const getChapterStatus = (chId: string) => {
    const p = progressMap[chId];
    if (!p) return null;
    if (p.is_finished) return 'finished';
    if (p.progress > 0) return 'reading';
    return null;
  };

  return (
    <div className="p-6">
      <div className="flex gap-6 mb-8">
        <div className="w-48 flex-shrink-0">
          <div className="aspect-[2/3] bg-gray-800 rounded-lg overflow-hidden border border-gray-700">
            {series.cover_url ? (
              <img src={authUrl(series.cover_url!)} alt={series.title} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-gray-500 text-sm">
                {series.title}
              </div>
            )}
          </div>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white mb-2">{series.title}</h1>
          {series.title_original && (
            <p className="text-gray-400 mb-2">{series.title_original}</p>
          )}
          {series.author && <p className="text-gray-300 text-sm mb-1">作者: {series.author}</p>}
          {series.artist && <p className="text-gray-300 text-sm mb-1">作画: {series.artist}</p>}
          {series.status && <p className="text-gray-300 text-sm mb-1">状态: {series.status}</p>}
          {series.description && (
            <p className="text-gray-400 text-sm mt-4 max-w-2xl">{series.description}</p>
          )}
          {continueChapterId && (
            <Link
              to={`/manga/${seriesId}/read/${continueChapterId}`}
              className="inline-block mt-4 px-5 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition text-sm font-medium"
            >
              {Object.values(progressMap).some((p) => p.progress > 0) ? '继续阅读' : '开始阅读'}
            </Link>
          )}
          <button onClick={() => setEditOpen(true)} className="inline-block mt-4 ml-2 px-4 py-2 bg-gray-700 text-gray-300 rounded-lg hover:bg-gray-600 transition text-sm">
            编辑元数据
          </button>
          <button onClick={handleRefresh} disabled={refreshing} className="inline-block mt-4 ml-2 px-4 py-2 bg-green-700 text-white rounded-lg hover:bg-green-600 transition text-sm disabled:opacity-50">
            {refreshing ? '抓取中...' : '刷新元数据'}
          </button>
        </div>
      </div>

      <h2 className="text-xl font-semibold text-white mb-4">章节列表 ({chapters.length})</h2>
      <div className="space-y-1">
        {chapters.map((ch) => {
          const status = getChapterStatus(ch.id);
          return (
            <Link
              key={ch.id}
              to={`/manga/${seriesId}/read/${ch.id}`}
              className={`flex items-center justify-between p-3 rounded transition border ${
                status === 'finished'
                  ? 'bg-gray-800/60 border-gray-700/50 hover:border-gray-600'
                  : status === 'reading'
                    ? 'bg-blue-900/20 border-blue-800/50 hover:border-blue-700'
                    : 'bg-gray-800 border-gray-700 hover:border-gray-600'
              }`}
            >
              <span className={status === 'finished' ? 'text-gray-500' : 'text-white'}>
                {ch.volume_number ? `Vol.${ch.volume_number} ` : ''}
                {ch.title || `第 ${ch.chapter_number} 话`}
              </span>
              <div className="flex items-center gap-3">
                {status === 'finished' && <span className="text-green-500 text-xs">已读</span>}
                {status === 'reading' && (
                  <span className="text-blue-400 text-xs">
                    {Math.round((progressMap[ch.id]?.progress ?? 0) * 100)}%
                  </span>
                )}
                <span className="text-gray-400 text-sm">
                  {ch.page_count > 0 ? `${ch.page_count} 页` : ''}
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      {editOpen && series && (
        <MetadataEditor
          title="编辑漫画元数据"
          fields={[
            { key: 'title', label: '标题', value: series.title },
            { key: 'title_original', label: '原名', value: series.title_original || '' },
            { key: 'author', label: '作者', value: series.author || '' },
            { key: 'artist', label: '作画', value: series.artist || '' },
            { key: 'description', label: '简介', value: series.description || '', type: 'textarea' },
            { key: 'status', label: '状态', value: series.status || '' },
          ]}
          onSave={handleSave}
          onClose={() => setEditOpen(false)}
          onRefresh={handleRefresh}
          refreshing={refreshing}
          metadataSource={series.metadata_source}
        />
      )}
    </div>
  );
}
