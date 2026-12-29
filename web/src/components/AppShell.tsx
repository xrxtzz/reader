import { useEffect, useId, useRef, useState } from 'react';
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
    ],
  },
  {
    label: '管理',
    items: [
      { to: '/workbench', label: '工作台', icon: 'settings', adminOnly: true },
    ],
  },
];

function pageTitle(pathname: string) {
  if (pathname === '/') return '概览';
  if (pathname.startsWith('/collections')) return '馆藏';
  if (pathname.startsWith('/libraries/')) return '馆藏';
  if (pathname.startsWith('/search')) return '搜索';
  if (pathname.startsWith('/workbench')) return '工作台';
  if (pathname.startsWith('/books/')) return '书籍';
  if (pathname.startsWith('/papers/')) return '论文';
  if (pathname.startsWith('/manga/')) return '漫画';
  return 'xrxtzz_reader';
}

export default function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const shellQuery = location.pathname === '/search' ? new URLSearchParams(location.search).get('q') || '' : '';
  const locationKey = `${location.pathname}${location.search}`;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLocationKey, setDrawerLocationKey] = useState(locationKey);
  const drawerVisible = drawerOpen && drawerLocationKey === locationKey;
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const drawerTitleId = useId();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (event.key === 'Escape' && drawerVisible) {
        event.preventDefault();
        setDrawerOpen(false);
        menuButtonRef.current?.focus();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerVisible]);

  useEffect(() => {
    if (!drawerVisible) {
      return;
    }
    const firstLink = drawerRef.current?.querySelector<HTMLElement>('a, button');
    firstLink?.focus();
  }, [drawerVisible]);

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

  function openDrawer() {
    setDrawerLocationKey(locationKey);
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    menuButtonRef.current?.focus();
  }

  const nav = (
    <>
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
        <div className="sidebar-status">
          <span className="sidebar-status-dot" aria-hidden="true" />
          <span>{user?.email || '本地登录'}</span>
        </div>
        <button type="button" className="button button-secondary button-block" onClick={logout}>
          退出登录
        </button>
      </div>
    </>
  );

  return (
    <div className={`app-shell${drawerVisible ? ' is-drawer-open' : ''}`}>
      <header className="compact-bar">
        <button
          ref={menuButtonRef}
          type="button"
          className="shell-icon-button compact-bar-menu"
          aria-label="打开导航"
          aria-expanded={drawerVisible}
          aria-controls="app-nav-drawer"
          onClick={openDrawer}
        >
          <ReaderIcon name="menu" size={18} />
        </button>
        <p className="compact-bar-title">{pageTitle(location.pathname)}</p>
        <button
          type="button"
          className="shell-icon-button"
          aria-label="搜索"
          onClick={() => navigate('/search')}
        >
          <ReaderIcon name="search" size={17} />
        </button>
      </header>

      {drawerVisible ? (
        <button type="button" className="nav-drawer-backdrop" aria-label="关闭导航" onClick={closeDrawer} />
      ) : null}

      <aside
        id="app-nav-drawer"
        ref={drawerRef}
        className={`sidebar${drawerVisible ? ' is-open' : ''}`}
        aria-labelledby={drawerTitleId}
      >
        <div className="sidebar-drawer-head">
          <p id={drawerTitleId} className="sidebar-section-label">导航</p>
          <button type="button" className="shell-icon-button" aria-label="关闭导航" onClick={closeDrawer}>
            <ReaderIcon name="x" size={16} />
          </button>
        </div>
        {nav}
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
                    ref={searchInputRef}
                    className="shell-search-input"
                    key={`${location.pathname}:${location.search}`}
                    name="q"
                    defaultValue={shellQuery}
                    placeholder="搜索书名、作者、标签、ISBN..."
                    aria-label="全局搜索"
                  />
                </label>
                <button type="submit" className="shell-search-shortcut">
                  搜索
                </button>
              </form>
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
