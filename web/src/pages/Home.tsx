import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Library } from '../api/client';
import { useAuthStore } from '../store/auth';

export default function Home() {
  const user = useAuthStore((s) => s.user);
  const [libraries, setLibraries] = useState<Library[]>([]);

  useEffect(() => {
    api.getLibraries().then(setLibraries).catch(console.error);
  }, []);

  const typeLabels: Record<string, string> = {
    book: '书籍',
    manga: '漫画',
    paper: '论文',
  };

  const typeIcons: Record<string, string> = {
    book: '📚',
    manga: '🖼️',
    paper: '📄',
  };

  return (
    <div className="p-6">
      <h1 className="text-3xl font-bold text-white mb-8">我的书库</h1>

      {libraries.length === 0 ? (
        <div className="text-gray-400 text-center py-20">
          <p className="text-lg mb-2">还没有书库</p>
          {user?.role === 'admin' ? (
            <Link to="/admin" className="mt-3 inline-block px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition text-sm">
              添加书库
            </Link>
          ) : (
            <p className="text-sm">请管理员在设置中添加书库</p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {libraries.map((lib) => (
            <Link
              key={lib.id}
              to={`/library/${lib.type}/${lib.id}`}
              className="bg-gray-800 rounded-lg p-6 hover:bg-gray-750 transition border border-gray-700 hover:border-gray-600"
            >
              <div className="text-4xl mb-3">{typeIcons[lib.type]}</div>
              <h2 className="text-xl font-semibold text-white mb-1">{lib.name}</h2>
              <p className="text-gray-400 text-sm">{typeLabels[lib.type]}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
