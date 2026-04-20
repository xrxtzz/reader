import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/auth';
import { api } from '../api/client';
import type { User, Library, LibrarySource, ImportPolicy } from '../api/client';

export default function Admin() {
  const user = useAuthStore((s) => s.user);
  const [tab, setTab] = useState<'users' | 'libraries'>('libraries');

  if (user?.role !== 'admin') {
    return <div className="p-6 text-gray-400">无权限访问此页面</div>;
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold text-white mb-6">管理面板</h1>
      <div className="flex gap-2 mb-6">
        {(['libraries', 'users'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              tab === t ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            }`}
          >
            {t === 'libraries' ? '书库管理' : '用户管理'}
          </button>
        ))}
      </div>
      {tab === 'libraries' ? <LibraryManager /> : <UserManager />}
    </div>
  );
}

function LibraryManager() {
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [sources, setSources] = useState<LibrarySource[]>([]);
  const [directories, setDirectories] = useState<{ name: string; path: string }[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [loadingDirectories, setLoadingDirectories] = useState(false);
  const [browserRoot, setBrowserRoot] = useState('');
  const [browserPath, setBrowserPath] = useState('');
  const [form, setForm] = useState({
    name: '',
    type: 'book',
    path: '',
    writable: false,
    import_policy: 'reference' as ImportPolicy,
  });
  const [scanning, setScanning] = useState<Record<string, boolean>>({});

  const load = async () => {
    const [nextLibraries, nextSources] = await Promise.all([
      api.getLibraries(),
      api.getLibrarySources().catch(() => []),
    ]);
    setLibraries(nextLibraries);
    setSources(nextSources.filter((source) => source.exists));
  };
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!showCreate || sources.length === 0 || browserRoot) return;
    const firstRoot = sources[0]?.path;
    if (!firstRoot) return;
    setBrowserRoot(firstRoot);
    void browseDirectories(firstRoot, firstRoot);
  }, [showCreate, sources, browserRoot]);

  const browseDirectories = async (path: string, root = browserRoot) => {
    setLoadingDirectories(true);
    try {
      const listing = await api.getLibraryDirectories(path);
      setBrowserRoot(root || path);
      setBrowserPath(listing.path);
      setDirectories(listing.directories);
      setForm((prev) => ({ ...prev, path: listing.path }));
    } finally {
      setLoadingDirectories(false);
    }
  };

  const handleCreate = async () => {
    if (!form.name || !form.path) return;
    await api.createLibrary(form);
    setForm({ name: '', type: 'book', path: '', writable: false, import_policy: 'reference' });
    setBrowserPath('');
    setBrowserRoot('');
    setDirectories([]);
    setShowCreate(false);
    load();
  };

  const handleDelete = async (id: string) => {
    if (!confirm('确定删除此书库？')) return;
    await api.deleteLibrary(id);
    load();
  };

  const handleScan = async (id: string) => {
    setScanning((s) => ({ ...s, [id]: true }));
    try { await api.scanLibrary(id); } catch {}
    setScanning((s) => ({ ...s, [id]: false }));
  };

  const inputClass = 'w-full bg-gray-700 text-white border border-gray-600 rounded px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none';
  const currentRoot = browserRoot || sources[0]?.path || '';
  const canGoUp = !!browserPath && !!currentRoot && browserPath !== currentRoot && browserPath.startsWith(currentRoot);
  const parentPath = canGoUp
    ? browserPath.slice(0, Math.max(browserPath.lastIndexOf('/'), currentRoot.length)) || currentRoot
    : currentRoot;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-white">书库列表</h2>
        <button onClick={() => setShowCreate(!showCreate)} className="px-4 py-1.5 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 transition">
          {showCreate ? '取消' : '添加书库'}
        </button>
      </div>

      {showCreate && (
        <div className="bg-gray-800 rounded-lg p-4 mb-4 border border-gray-700 space-y-3">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="书库名称" className={inputClass} />
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={inputClass}>
            <option value="book">书籍</option>
            <option value="manga">漫画</option>
            <option value="paper">论文</option>
          </select>
          {sources.length > 0 && (
            <div className="space-y-3 rounded-lg border border-gray-700 bg-gray-900/60 p-3">
              <div>
                <div className="text-xs uppercase tracking-wide text-gray-500 mb-2">已挂载目录</div>
                <select
                  value={currentRoot}
                  onChange={(e) => {
                    const nextRoot = e.target.value;
                    setBrowserRoot(nextRoot);
                    void browseDirectories(nextRoot, nextRoot);
                  }}
                  className={inputClass}
                >
                  {sources.map((source) => (
                    <option key={source.path} value={source.path}>{source.path}</option>
                  ))}
                </select>
              </div>
              <div className="rounded-lg border border-gray-700 bg-gray-950/60 p-3">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div className="text-sm text-gray-300 truncate">{browserPath || currentRoot}</div>
                  <button
                    onClick={() => canGoUp && void browseDirectories(parentPath, currentRoot)}
                    disabled={!canGoUp || loadingDirectories}
                    className="px-3 py-1 bg-gray-700 text-gray-300 rounded text-xs hover:bg-gray-600 transition disabled:opacity-50"
                  >
                    上一级
                  </button>
                </div>
                <div className="space-y-2 max-h-48 overflow-auto">
                  {directories.map((directory) => (
                    <button
                      key={directory.path}
                      onClick={() => void browseDirectories(directory.path, currentRoot)}
                      className="w-full text-left px-3 py-2 rounded bg-gray-800 text-sm text-gray-200 hover:bg-gray-700 transition"
                    >
                      {directory.name}
                    </button>
                  ))}
                  {!loadingDirectories && directories.length === 0 && (
                    <div className="px-3 py-2 text-sm text-gray-500">当前目录下没有子目录</div>
                  )}
                  {loadingDirectories && (
                    <div className="px-3 py-2 text-sm text-gray-500">读取目录中...</div>
                  )}
                </div>
              </div>
            </div>
          )}
          <input value={form.path} onChange={(e) => setForm({ ...form, path: e.target.value })} placeholder="容器内路径 (如 /libraries/books)" className={inputClass} />
          <label className="flex items-center gap-2 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={form.writable}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  writable: e.target.checked,
                  import_policy: e.target.checked ? prev.import_policy : 'reference',
                }))
              }
            />
            允许导入时写入此目录
          </label>
          <select
            value={form.import_policy}
            onChange={(e) => setForm({ ...form, import_policy: e.target.value as ImportPolicy })}
            className={inputClass}
            disabled={!form.writable}
          >
            <option value="reference">reference</option>
            <option value="copy">copy</option>
            <option value="move">move</option>
            <option value="hardlink">hardlink</option>
          </select>
          <button onClick={handleCreate} className="px-4 py-1.5 bg-green-600 text-white rounded text-sm hover:bg-green-700 transition">创建</button>
        </div>
      )}

      <div className="space-y-2">
        {libraries.map((lib) => (
          <div key={lib.id} className="flex items-center justify-between p-4 bg-gray-800 rounded-lg border border-gray-700">
            <div>
              <span className="text-white font-medium">{lib.name}</span>
              <span className="text-gray-500 text-sm ml-3">{lib.type === 'book' ? '书籍' : lib.type === 'manga' ? '漫画' : '论文'}</span>
              <span className="text-gray-600 text-xs ml-3">{lib.path}</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => handleScan(lib.id)}
                disabled={scanning[lib.id]}
                className="px-3 py-1 bg-gray-700 text-gray-300 rounded text-xs hover:bg-gray-600 transition disabled:opacity-50"
              >
                {scanning[lib.id] ? '扫描中...' : '扫描'}
              </button>
              <button onClick={() => handleDelete(lib.id)} className="px-3 py-1 bg-red-900/50 text-red-400 rounded text-xs hover:bg-red-900 transition">
                删除
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function UserManager() {
  const [users, setUsers] = useState<User[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ username: '', password: '', email: '', role: 'user' });

  const load = () => api.getUsers().then(setUsers);
  useEffect(() => { load(); }, []);

  const handleCreate = async () => {
    if (!form.username || !form.password) return;
    await api.createUser(form);
    setForm({ username: '', password: '', email: '', role: 'user' });
    setShowCreate(false);
    load();
  };

  const handleDelete = async (id: string) => {
    if (!confirm('确定删除此用户？')) return;
    await api.deleteUser(id);
    load();
  };

  const handleToggleRole = async (u: User) => {
    await api.updateUser(u.id, { role: u.role === 'admin' ? 'user' : 'admin' } as Partial<User>);
    load();
  };

  const inputClass = 'w-full bg-gray-700 text-white border border-gray-600 rounded px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none';

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-white">用户列表</h2>
        <button onClick={() => setShowCreate(!showCreate)} className="px-4 py-1.5 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 transition">
          {showCreate ? '取消' : '添加用户'}
        </button>
      </div>

      {showCreate && (
        <div className="bg-gray-800 rounded-lg p-4 mb-4 border border-gray-700 space-y-3">
          <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="用户名" className={inputClass} />
          <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="密码" className={inputClass} />
          <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="邮箱 (可选)" className={inputClass} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputClass}>
            <option value="user">普通用户</option>
            <option value="admin">管理员</option>
          </select>
          <button onClick={handleCreate} className="px-4 py-1.5 bg-green-600 text-white rounded text-sm hover:bg-green-700 transition">创建</button>
        </div>
      )}

      <div className="space-y-2">
        {users.map((u) => (
          <div key={u.id} className="flex items-center justify-between p-4 bg-gray-800 rounded-lg border border-gray-700">
            <div>
              <span className="text-white font-medium">{u.username}</span>
              <span className={`ml-3 text-xs px-2 py-0.5 rounded ${u.role === 'admin' ? 'bg-yellow-900/50 text-yellow-400' : 'bg-gray-700 text-gray-400'}`}>
                {u.role === 'admin' ? '管理员' : '用户'}
              </span>
              {u.email && <span className="text-gray-500 text-xs ml-3">{u.email}</span>}
            </div>
            <div className="flex gap-2">
              <button onClick={() => handleToggleRole(u)} className="px-3 py-1 bg-gray-700 text-gray-300 rounded text-xs hover:bg-gray-600 transition">
                {u.role === 'admin' ? '降为用户' : '升为管理员'}
              </button>
              <button onClick={() => handleDelete(u.id)} className="px-3 py-1 bg-red-900/50 text-red-400 rounded text-xs hover:bg-red-900 transition">
                删除
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
