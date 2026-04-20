import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { Tag } from '../../api/client';

interface Props {
  contentType: string;
  contentId: string;
}

export default function TagManager({ contentType, contentId }: Props) {
  const [contentTags, setContentTags] = useState<Tag[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [showPicker, setShowPicker] = useState(false);
  const [newTag, setNewTag] = useState('');

  const load = () => {
    api.getContentTags(contentType, contentId).then(setContentTags).catch(() => {});
    api.getTags().then(setAllTags).catch(() => {});
  };
  useEffect(() => { load(); }, [contentType, contentId]);

  const handleAdd = async (tagId: string) => {
    await api.tagContent(contentType, contentId, tagId);
    load();
  };

  const handleRemove = async (tagId: string) => {
    await api.untagContent(contentType, contentId, tagId);
    load();
  };

  const handleCreate = async () => {
    if (!newTag.trim()) return;
    const tag = await api.createTag(newTag.trim());
    setNewTag('');
    await api.tagContent(contentType, contentId, tag.id);
    load();
  };

  const availableTags = allTags.filter((t) => !contentTags.some((ct) => ct.id === t.id));

  return (
    <div className="relative flex flex-wrap items-center gap-1.5">
      {contentTags.map((tag) => (
        <span key={tag.id} className="inline-flex items-center gap-1 bg-blue-900/40 text-blue-300 text-xs px-2 py-0.5 rounded">
          {tag.name}
          <button onClick={() => handleRemove(tag.id)} className="text-blue-400 hover:text-white">&times;</button>
        </span>
      ))}
      <button onClick={() => setShowPicker(!showPicker)} className="text-gray-500 hover:text-gray-300 text-xs px-1.5 py-0.5 border border-gray-700 rounded hover:border-gray-500 transition">
        + 标签
      </button>
      {showPicker && (
        <div className="absolute mt-8 bg-gray-800 border border-gray-700 rounded-lg p-2 shadow-xl z-20 min-w-[200px]">
          <div className="flex gap-1 mb-2">
            <input
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              placeholder="新建标签..."
              className="flex-1 bg-gray-700 text-white text-xs px-2 py-1 rounded border border-gray-600 focus:outline-none"
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
            />
            <button onClick={handleCreate} className="text-xs bg-blue-600 text-white px-2 py-1 rounded">创建</button>
          </div>
          {availableTags.length > 0 && (
            <div className="max-h-32 overflow-y-auto space-y-0.5">
              {availableTags.map((tag) => (
                <button
                  key={tag.id}
                  onClick={() => { handleAdd(tag.id); setShowPicker(false); }}
                  className="block w-full text-left text-xs text-gray-300 px-2 py-1 rounded hover:bg-gray-700 transition"
                >
                  {tag.name}
                </button>
              ))}
            </div>
          )}
          <button onClick={() => setShowPicker(false)} className="text-gray-500 text-xs mt-1">关闭</button>
        </div>
      )}
    </div>
  );
}
