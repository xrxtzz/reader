import { Outlet, NavLink, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { StatusBadge } from './ui';

const navigation = [
  { to: '/', label: 'Dashboard' },
  { to: '/collections', label: 'Collections' },
  { to: '/search', label: 'Search' },
  { to: '/workbench', label: 'Workbench', adminOnly: true },
];

const titles: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'Reading Workstation',
    description: 'A clean baseline for the self-hosted web reference client.',
  },
  '/collections': {
    title: 'Collections',
    description: 'Browse libraries before deeper detail and reader flows are rebuilt.',
  },
  '/search': {
    title: 'Search',
    description: 'Cross-library lookup against the current server search baseline.',
  },
  '/workbench': {
    title: 'Workbench',
    description: 'Mounted sources, libraries, jobs, and runtime-facing controls.',
  },
};

function currentPageMeta(pathname: string) {
  if (pathname.startsWith('/libraries/')) {
    return {
      title: 'Library View',
      description: 'A content-specific browse surface for one mounted library.',
    };
  }
  if (pathname.startsWith('/books/')) {
    return {
      title: 'Book Detail',
      description: 'Summary, file actions, and lightweight preview.',
    };
  }
  if (pathname.startsWith('/papers/')) {
    return {
      title: 'Paper Detail',
      description: 'Summary, citations, and inline PDF preview.',
    };
  }
  if (pathname.startsWith('/manga/')) {
    return {
      title: 'Manga Detail',
      description: 'Series overview, chapter list, and page-strip reading baseline.',
    };
  }
  return titles[pathname] || titles['/'];
}

export default function AppShell() {
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const pageMeta = currentPageMeta(location.pathname);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <p className="eyebrow">Quiet Workstation</p>
          <h1>xrxtzz_reader</h1>
          <p className="sidebar-copy">Self-hosted reading service. User-owned content. Clean web baseline.</p>
        </div>

        <nav className="sidebar-nav">
          {navigation
            .filter((item) => !item.adminOnly || user?.role === 'admin')
            .map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
        </nav>

        <div className="sidebar-footer">
          <div className="identity-card">
            <div>
              <p className="identity-name">{user?.username || 'Unknown user'}</p>
              <p className="identity-meta">{user?.email || 'No email set'}</p>
            </div>
            <StatusBadge tone={user?.role === 'admin' ? 'info' : 'neutral'}>
              {user?.role || 'guest'}
            </StatusBadge>
          </div>
          <button type="button" className="button button-secondary button-block" onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div>
            <p className="eyebrow">Web reference client</p>
            <h2>{pageMeta.title}</h2>
            <p className="topbar-copy">{pageMeta.description}</p>
          </div>
        </header>

        <main className="workspace">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
