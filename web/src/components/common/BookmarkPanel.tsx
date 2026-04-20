import { useState, useEffect } from 'react';
import { api } from '../../api/client';
import type { Bookmark } from '../../api/client';

interface Props {
  contentType: string;
  contentId: string;
  currentPosition: string;
  onGoToPosition?: (position: string) => void;
}

export default function BookmarkPanel({ contentType, contentId, currentPosition, onGoToPosition }: Props) {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);

  const load = () => {
    api.getBookmarks(contentType, contentId).then(setBookmarks).catch(() => {});
  };
  useEffect(() => { load(); }, [contentType, contentId]);

  const handleAdd = async () => {
    await api.createBookmark(contentType, contentId, { position: currentPosition, note: note || undefined });
    setNote('');
    load();
  };

  const handleDelete = async (id: string) => {
    await api.deleteBookmark(id);
    load();
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-gray-400 hover:text-white text-sm px-2"
        title="书签"
      >
        &#x1F516; {bookmarks.length > 0 && <span className="text-xs">({bookmarks.length})</span>}
      </button>
    );
  }

  return (
    <div className="fixed right-0 top-12 bottom-0 w-72 bg-gray-800 border-l border-gray-700 z-20 flex flex-col shadow-xl">
      <div className="flex items-center justify-between p-3 border-b border-gray-700">
        <span className="text-white text-sm font-medium">书签</span>
        <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-white">&times;</button>
      </div>

      <div className="p-3 border-b border-gray-700 space-y-2">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="备注 (可选)"
          className="w-full bg-gray-700 text-white text-xs px-2 py-1.5 rounded border border-gray-600 focus:outline-none"
        />
        <button onClick={handleAdd} className="w-full text-xs bg-blue-600 text-white py-1.5 rounded hover:bg-blue-700 transition">
          添加当前位置
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {bookmarks.length === 0 ? (
          <p className="text-gray-500 text-xs text-center py-6">暂无书签</p>
        ) : (
          <div className="space-y-1 p-2">
            {bookmarks.map((bm) => (
              <div key={bm.id} className="bg-gray-900/50 rounded p-2 hover:bg-gray-700 transition group">
                <div className="flex items-start justify-between">
                  <button
                    onClick={() => onGoToPosition?.(bm.position)}
                    className="text-xs text-blue-400 hover:text-blue-300 text-left flex-1"
                  >
                    {bm.note || '书签'}
                  </button>
                  <button onClick={() => handleDelete(bm.id)} className="text-gray-600 hover:text-red-400 text-xs opacity-0 group-hover:opacity-100 transition">
                    删除
                  </button>
                </div>
                <p className="text-gray-600 text-[10px] mt-0.5">{new Date(bm.created_at).toLocaleString('zh-CN')}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
