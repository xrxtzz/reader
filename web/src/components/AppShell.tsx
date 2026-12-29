import type { FormEvent } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ReaderIcon, type ReaderIconName } from './icons';
import { useAuthStore } from '../store/auth';

interface NavigationItem {
  to: string;
  label: string;
  icon: ReaderIconName;
  adminOnly?: boolean;
}

const navigation: Array<{ label: string; items: NavigationItem[] }> = [
  {
    label: '概览',
    items: [
      { to: '/', label: '概览', icon: 'layout' },
    ],
  },
  {
    label: '我的',
    items: [
      { to: '/collections', label: '馆藏', icon: 'library' },
      { to: '/search', label: '搜索', icon: 'search' },
      { to: '/organization', label: '书架与标签', icon: 'bookmark' },
    ],
  },
  {
    label: '管理',
    items: [
      { to: '/workbench', label: '工作台', icon: 'settings', adminOnly: true },
    ],
  },
];

export default function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const shellQuery = location.pathname === '/search' ? new URLSearchParams(location.search).get('q') || '' : '';

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextQuery = String(formData.get('q') || '').trim();
    if (!nextQuery) {
      navigate('/search');
      return;
    }

    navigate(`/search?q=${encodeURIComponent(nextQuery)}`);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <span>XR</span>
            </div>
            <div className="brand-copy">
              <h1 className="sidebar-brand-title">xrxtzz_reader</h1>
              <p className="sidebar-brand-subtitle">个人数字书馆</p>
            </div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {navigation.map((section) => {
            const items = section.items.filter((item) => !item.adminOnly || user?.role === 'admin');
            if (items.length === 0) {
              return null;
            }
            return (
              <div key={section.label} className="nav-section">
                <p className="sidebar-section-label">{section.label}</p>
                {items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}
                  >
                    <span className="nav-link-icon">
                      <ReaderIcon name={item.icon} />
                    </span>
                    <span className="nav-link-copy">{item.label}</span>
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-footer-section">
            <p className="sidebar-footer-label">会话</p>
            <p className="sidebar-footer-copy">
              {user?.username || '未知用户'} · {user?.role === 'admin' ? '管理员模式' : '阅读模式'}
            </p>
          </div>
          <div className="sidebar-meter">
            <div className="sidebar-meter-bar" aria-hidden="true">
              <span />
            </div>
            <div className="sidebar-meter-meta">
              <span>工作台</span>
              <span>{user?.role === 'admin' ? '就绪' : '浏览中'}</span>
            </div>
          </div>
          <div className="sidebar-status">
            <span className="sidebar-status-dot" aria-hidden="true" />
            <span>{user?.email || '本地登录'}</span>
          </div>
          <button type="button" className="button button-secondary button-block" onClick={logout}>
            退出登录
          </button>
        </div>
      </aside>

      <div className="shell-main">
        <main className="workspace">
          <section className="workspace-surface">
            <header className="topbar topbar-compact">
              <form className="shell-search-form" onSubmit={handleSearchSubmit}>
                <label className="shell-search-field">
                  <span className="shell-search-icon" aria-hidden="true">
                    <ReaderIcon name="search" size={16} />
                  </span>
                  <input
                    className="shell-search-input"
                    key={`${location.pathname}:${location.search}`}
                    name="q"
                    defaultValue={shellQuery}
                    placeholder="搜索书名、作者、标签、ISBN..."
                    aria-label="全局搜索"
                  />
                </label>
                <button type="submit" className="shell-search-shortcut">
                  ⌘K
                </button>
              </form>
              <div className="shell-toolbar-actions">
                <button type="button" className="shell-icon-button" aria-label="通知">
                  <ReaderIcon name="bell" size={17} />
                </button>
                <button type="button" className="shell-icon-button" aria-label="帮助">
                  <ReaderIcon name="help" size={17} />
                </button>
                <button type="button" className="shell-icon-button" aria-label="账号">
                  <ReaderIcon name="user" size={17} />
                </button>
              </div>
            </header>

            <div className="page-scroll">
              <Outlet />
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
