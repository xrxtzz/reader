import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api/client';
import type { ShelfDetail as ShelfDetailType } from '../api/client';

export default function ShelfDetail() {
  const { shelfId } = useParams<{ shelfId: string }>();
  const [shelf, setShelf] = useState<ShelfDetailType | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!shelfId) return;
    api.getShelf(shelfId).then((data) => {
      setShelf(data);
      resolveNames(data.items || []);
    }).catch(() => {});
  }, [shelfId]);

  const resolveNames = async (items: { content_type: string; content_id: string }[]) => {
    const newTitles: Record<string, string> = {};
    await Promise.allSettled(
      items.map(async (item) => {
        try {
          if (item.content_type === 'book') {
            const b = await api.getBook(item.content_id);
            newTitles[item.content_id] = b.title;
          } else if (item.content_type === 'manga') {
            const m = await api.getManga(item.content_id);
            newTitles[item.content_id] = m.series.title;
          } else if (item.content_type === 'paper') {
            const p = await api.getPaper(item.content_id);
            newTitles[item.content_id] = p.title;
          }
        } catch {
          newTitles[item.content_id] = item.content_id;
        }
      }),
    );
    setTitles(newTitles);
  };

  const handleRemove = async (contentType: string, contentId: string) => {
    if (!shelfId) return;
    await api.removeShelfItem(shelfId, contentType, contentId);
    api.getShelf(shelfId).then(setShelf).catch(() => {});
  };

  const getLink = (type: string, id: string) => {
    if (type === 'book') return `/book/${id}/read`;
    if (type === 'manga') return `/manga/${id}`;
    if (type === 'paper') return `/paper/${id}/read`;
    return '/';
  };

  const typeLabels: Record<string, string> = { book: '书籍', manga: '漫画', paper: '论文' };

  if (!shelf) return <div className="p-6 text-gray-400">加载中...</div>;

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold text-white mb-2">{shelf.name}</h1>
      {shelf.description && <p className="text-gray-400 mb-6">{shelf.description}</p>}

      {!shelf.items?.length ? (
        <div className="text-gray-400 text-center py-16">
          <p>书架是空的</p>
          <p className="text-sm mt-1">在书籍、漫画、论文页面中添加内容到书架</p>
        </div>
      ) : (
        <div className="space-y-2">
          {shelf.items.map((item) => (
            <div key={`${item.content_type}-${item.content_id}`} className="flex items-center justify-between p-4 bg-gray-800 rounded-lg border border-gray-700">
              <Link to={getLink(item.content_type, item.content_id)} className="flex items-center gap-3 text-white hover:text-blue-400 transition flex-1">
                <span className="text-xs bg-gray-700 text-gray-400 px-2 py-0.5 rounded">{typeLabels[item.content_type] || item.content_type}</span>
                <span className="truncate">{titles[item.content_id] || item.content_id}</span>
              </Link>
              <button onClick={() => handleRemove(item.content_type, item.content_id)} className="text-gray-500 hover:text-red-400 text-sm ml-4">移除</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
