import type { FormEvent } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';

type NavIconName = 'dashboard' | 'collections' | 'search' | 'workbench';

interface NavigationItem {
  to: string;
  label: string;
  icon: NavIconName;
  adminOnly?: boolean;
}

const navigation: Array<{ label: string; items: NavigationItem[] }> = [
  {
    label: '概览',
    items: [
      { to: '/', label: '概览', icon: 'dashboard' },
    ],
  },
  {
    label: '我的',
    items: [
      { to: '/collections', label: '书架', icon: 'collections' },
      { to: '/search', label: '发现', icon: 'search' },
    ],
  },
  {
    label: '管理',
    items: [
      { to: '/workbench', label: '工作台', icon: 'workbench', adminOnly: true },
    ],
  },
];

function ShellIcon({ name }: { name: NavIconName }) {
  if (name === 'dashboard') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5" />
        <rect x="13" y="3.5" width="7.5" height="4.5" rx="1.5" />
        <rect x="13" y="10" width="7.5" height="10.5" rx="1.5" />
        <rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5" />
      </svg>
    );
  }
  if (name === 'collections') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 6.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
        <path d="M8.25 4.5v15" />
      </svg>
    );
  }
  if (name === 'search') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="5.5" />
        <path d="m15 15 4 4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4.75 5.75 8v8L12 19.25 18.25 16V8z" />
      <path d="M5.75 8 12 11.25 18.25 8" />
      <path d="M12 11.25v8" />
    </svg>
  );
}

function ToolbarIcon({ name }: { name: 'bell' | 'help' | 'profile' }) {
  if (name === 'bell') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6.75 16.25h10.5" />
        <path d="M8.25 16.25V10a3.75 3.75 0 1 1 7.5 0v6.25" />
        <path d="M10 18.5a2 2 0 0 0 4 0" />
      </svg>
    );
  }
  if (name === 'help') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8.25" />
        <path d="M9.6 9.4a2.56 2.56 0 0 1 4.8 1.2c0 1.5-1.9 2-2.4 3.2" />
        <circle cx="12" cy="16.85" r="0.8" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8.3" r="3.2" />
      <path d="M6.8 18.2a5.2 5.2 0 0 1 10.4 0" />
    </svg>
  );
}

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
                      <ShellIcon name={item.icon} />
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
              {user?.username || 'unknown'} · {user?.role === 'admin' ? '管理员模式' : '阅读模式'}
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
                    <svg viewBox="0 0 24 24">
                      <circle cx="10.5" cy="10.5" r="5.5" />
                      <path d="m15 15 4 4" />
                    </svg>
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
                <button type="button" className="shell-icon-button" aria-label="Notifications">
                  <ToolbarIcon name="bell" />
                </button>
                <button type="button" className="shell-icon-button" aria-label="Help">
                  <ToolbarIcon name="help" />
                </button>
                <button type="button" className="shell-icon-button" aria-label="Profile">
                  <ToolbarIcon name="profile" />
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
