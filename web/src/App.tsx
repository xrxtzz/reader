import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';

import AppShell from './components/AppShell';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Collections from './pages/Collections';
import LibraryView from './pages/LibraryView';
import BookDetail from './pages/BookDetail';
import PaperDetail from './pages/PaperDetail';
import MangaDetail from './pages/MangaDetail';
import Search from './pages/Search';
import Workbench from './pages/Workbench';
import RouteErrorBoundary from './components/RouteErrorBoundary';
import { useAuthStore } from './store/auth';

const MangaRead = lazy(() => import('./pages/MangaRead'));

const BookRead = lazy(() => import('./pages/BookRead'));
const PaperRead = lazy(() => import('./pages/PaperRead'));

function RequireAuth() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isReady = useAuthStore((state) => state.isReady);
  const checkAuth = useAuthStore((state) => state.checkAuth);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  if (!isReady) {
    return (
      <div className="app-loading-screen">
        <div className="loading-card">
          <p className="eyebrow">xrxtzz_reader</p>
          <h1>正在恢复会话</h1>
          <p>正在确认登录状态。</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense
        fallback={(
          <div className="app-loading-screen">
            <div className="loading-card">
              <p className="eyebrow">xrxtzz_reader</p>
              <h1>正在打开阅读器</h1>
              <p>正在准备阅读界面。</p>
            </div>
          </div>
        )}
      >
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<RequireAuth />}>
            <Route path="/books/:bookId/read" element={<BookRead />} />
            <Route path="/papers/:paperId/read" element={<PaperRead />} />
            <Route path="/manga/:seriesId/chapters/:chapterId/read" element={<MangaRead />} />
            <Route element={<AppShell />}>
              <Route element={<RouteErrorBoundary><Outlet /></RouteErrorBoundary>}>
                <Route index element={<Dashboard />} />
                <Route path="/collections" element={<Collections />} />
                <Route path="/libraries/:libraryId" element={<LibraryView />} />
                <Route path="/books/:bookId" element={<BookDetail />} />
                <Route path="/papers/:paperId" element={<PaperDetail />} />
                <Route path="/manga/:seriesId" element={<MangaDetail />} />
                <Route path="/search" element={<Search />} />
                <Route path="/workbench" element={<Workbench />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
