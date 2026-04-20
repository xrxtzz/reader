import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/auth';

export default function Layout({ children }: { children: React.ReactNode }) {
  const logout = useAuthStore((s) => s.logout);
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const { user, fetchUser } = useAuthStore.getState();
    if (!user) fetchUser();
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
      setSearchQuery('');
    }
  };

  return (
    <div className="min-h-screen bg-gray-900">
      <nav className="bg-gray-800 border-b border-gray-700 px-6 py-3 flex items-center justify-between gap-4">
        <Link to="/" className="text-xl font-bold text-white hover:text-blue-400 transition flex-shrink-0">
          Reader
        </Link>
        <Link to="/shelves" className="text-gray-400 hover:text-white text-sm transition flex-shrink-0">
          书架
        </Link>
        <form onSubmit={handleSearch} className="flex-1 max-w-md">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索..."
            className="w-full bg-gray-700 text-white border border-gray-600 rounded-lg px-3 py-1.5 text-sm placeholder-gray-400 focus:border-blue-500 focus:outline-none"
          />
        </form>
        {user?.role === 'admin' && (
          <Link to="/admin" className="text-gray-400 hover:text-white text-sm transition flex-shrink-0">
            管理
          </Link>
        )}
        <button
          onClick={handleLogout}
          className="text-gray-400 hover:text-white text-sm transition flex-shrink-0"
        >
          退出
        </button>
      </nav>
      <main>{children}</main>
    </div>
  );
}
