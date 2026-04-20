import { useEffect } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Collections from './pages/Collections';
import LibraryView from './pages/LibraryView';
import BookDetail from './pages/BookDetail';
import BookRead from './pages/BookRead';
import PaperDetail from './pages/PaperDetail';
import MangaDetail from './pages/MangaDetail';
import Search from './pages/Search';
import Workbench from './pages/Workbench';
import { useAuthStore } from './store/auth';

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
          <h1>Checking session</h1>
          <p>Preparing your self-hosted reading workstation.</p>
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
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route index element={<Dashboard />} />
            <Route path="/collections" element={<Collections />} />
            <Route path="/libraries/:libraryId" element={<LibraryView />} />
            <Route path="/books/:bookId" element={<BookDetail />} />
            <Route path="/books/:bookId/read" element={<BookRead />} />
            <Route path="/papers/:paperId" element={<PaperDetail />} />
            <Route path="/manga/:seriesId" element={<MangaDetail />} />
            <Route path="/search" element={<Search />} />
            <Route path="/workbench" element={<Workbench />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
