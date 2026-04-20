import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Shelf } from '../api/client';

export default function Shelves() {
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', is_public: false });

  const load = () => api.getShelves().then(setShelves).catch(() => {});
  useEffect(() => { load(); }, []);

  const handleCreate = async () => {
    if (!form.name.trim()) return;
    await api.createShelf(form);
    setForm({ name: '', description: '', is_public: false });
    setShowCreate(false);
    load();
  };

  const handleDelete = async (id: string) => {
    if (!confirm('确定删除此书架？')) return;
    await api.deleteShelf(id);
    load();
  };

  const inputClass = 'w-full bg-gray-700 text-white border border-gray-600 rounded px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none';

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">我的书架</h1>
        <button onClick={() => setShowCreate(!showCreate)} className="px-4 py-1.5 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 transition">
          {showCreate ? '取消' : '新建书架'}
        </button>
      </div>

      {showCreate && (
        <div className="bg-gray-800 rounded-lg p-4 mb-6 border border-gray-700 space-y-3">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="书架名称" className={inputClass} />
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="描述 (可选)" className={inputClass} />
          <label className="flex items-center gap-2 text-gray-300 text-sm">
            <input type="checkbox" checked={form.is_public} onChange={(e) => setForm({ ...form, is_public: e.target.checked })} />
            公开书架
          </label>
          <button onClick={handleCreate} className="px-4 py-1.5 bg-green-600 text-white rounded text-sm hover:bg-green-700 transition">创建</button>
        </div>
      )}

      {shelves.length === 0 && !showCreate ? (
        <div className="text-gray-400 text-center py-16">
          <p className="text-lg mb-2">还没有书架</p>
          <p className="text-sm">创建书架来收藏你喜欢的内容</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {shelves.map((shelf) => (
            <div key={shelf.id} className="bg-gray-800 rounded-lg p-5 border border-gray-700 hover:border-gray-600 transition">
              <div className="flex items-start justify-between">
                <div>
                  <Link to={`/shelf/${shelf.id}`} className="text-white font-medium hover:text-blue-400 transition">
                    {shelf.name}
                  </Link>
                  {shelf.is_public && <span className="ml-2 text-xs text-green-400">公开</span>}
                  {shelf.description && <p className="text-gray-400 text-sm mt-1">{shelf.description}</p>}
                </div>
                <button onClick={() => handleDelete(shelf.id)} className="text-gray-600 hover:text-red-400 text-sm transition">删除</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
