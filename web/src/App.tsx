import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/auth';
import Layout from './components/common/Layout';
import Login from './pages/Login';
import Home from './pages/Home';
import BookLibrary from './pages/BookLibrary';
import MangaLibrary from './pages/MangaLibrary';
import MangaDetail from './pages/MangaDetail';
import PaperLibrary from './pages/PaperLibrary';
import BookReader from './pages/BookReader';
import PaperReader from './pages/PaperReader';
import MangaReaderPage from './pages/MangaReaderPage';
import Search from './pages/Search';
import Admin from './pages/Admin';
import Shelves from './pages/Shelves';
import ShelfDetail from './pages/ShelfDetail';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />

        {/* Full-screen readers (no Layout) */}
        <Route path="/book/:bookId/read" element={<ProtectedRoute><BookReader /></ProtectedRoute>} />
        <Route path="/paper/:paperId/read" element={<ProtectedRoute><PaperReader /></ProtectedRoute>} />
        <Route path="/manga/:seriesId/read/:chapterId" element={<ProtectedRoute><MangaReaderPage /></ProtectedRoute>} />

        {/* Pages with Layout */}
        <Route
          path="/*"
          element={
            <ProtectedRoute>
              <Layout>
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/library/book/:libraryId" element={<BookLibrary />} />
                  <Route path="/library/manga/:libraryId" element={<MangaLibrary />} />
                  <Route path="/library/paper/:libraryId" element={<PaperLibrary />} />
                  <Route path="/manga/:seriesId" element={<MangaDetail />} />
                  <Route path="/shelves" element={<Shelves />} />
                  <Route path="/shelf/:shelfId" element={<ShelfDetail />} />
                  <Route path="/search" element={<Search />} />
                  <Route path="/admin" element={<Admin />} />
                </Routes>
              </Layout>
            </ProtectedRoute>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
