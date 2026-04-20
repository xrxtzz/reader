import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book, ReadingProgress } from '../api/client';
import MetadataEditor from '../components/common/MetadataEditor';

const inputClass =
  'bg-gray-800 text-white border border-gray-700 rounded px-3 py-1.5 text-sm placeholder-gray-500 focus:border-gray-500 focus:outline-none';

export default function BookLibrary() {
  const { libraryId } = useParams<{ libraryId: string }>();
  const [books, setBooks] = useState<Book[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('');
  const [author, setAuthor] = useState('');
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<string, ReadingProgress>>({});

  useEffect(() => {
    if (!libraryId) return;
    api.getBooks({ library: libraryId, page, limit: 50, search, format, author }).then((res) => {
      setBooks(res.data);
      setTotal(res.total);
      if (res.data.length > 0) {
        api.getBatchProgress('book', res.data.map((b) => b.id)).then(setProgressMap).catch(() => {});
      }
    });
  }, [libraryId, page, search, format, author]);

  const reloadBooks = () =>
    api.getBooks({ library: libraryId, page, limit: 50, search, format, author }).then((res) => {
      setBooks(res.data);
      setTotal(res.total);
    });

  const handleSaveBook = async (data: Record<string, string>) => {
    if (!editingBook) return;
    await api.updateBook(editingBook.id, data);
    await reloadBooks();
  };

  const handleRefreshBook = async () => {
    if (!editingBook) return;
    setRefreshing(true);
    try {
      await api.refreshBookMetadata(editingBook.id);
      await reloadBooks();
      setEditingBook(null);
    } catch {}
    setRefreshing(false);
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">书籍</h1>
        <span className="text-gray-400">{total} 本</span>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="搜索标题..."
          className={`min-w-[10rem] flex-1 ${inputClass}`}
        />
        <select
          value={format}
          onChange={(e) => {
            setFormat(e.target.value);
            setPage(1);
          }}
          className={inputClass}
          aria-label="筛选格式"
        >
          <option value="">筛选格式</option>
          <option value="epub">epub</option>
          <option value="pdf">pdf</option>
          <option value="mobi">mobi</option>
          <option value="txt">txt</option>
        </select>
        <input
          type="search"
          value={author}
          onChange={(e) => {
            setAuthor(e.target.value);
            setPage(1);
          }}
          placeholder="搜索作者..."
          className={`min-w-[10rem] flex-1 ${inputClass}`}
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-4">
        {books.map((book) => (
          <div key={book.id} className="group relative">
            <Link to={`/book/${book.id}/read`}>
              <div className="aspect-[2/3] bg-gray-800 rounded-lg overflow-hidden mb-2 border border-gray-700 group-hover:border-gray-500 transition">
                {book.cover_url ? (
                  <img src={authUrl(book.cover_url!)} alt={book.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-500 p-2 text-center text-sm">
                    {book.title}
                  </div>
                )}
              </div>
              <p className="text-white text-sm truncate">{book.title}</p>
              {book.author && <p className="text-gray-400 text-xs truncate">{book.author}</p>}
              {progressMap[book.id] && progressMap[book.id].progress > 0 && (
                <div className="mt-1 flex items-center gap-1.5">
                  <div className="flex-1 h-1 bg-gray-700 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${progressMap[book.id].is_finished ? 'bg-green-500' : 'bg-blue-500'}`}
                      style={{ width: `${Math.round(progressMap[book.id].progress * 100)}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-gray-500">
                    {progressMap[book.id].is_finished ? '已读' : `${Math.round(progressMap[book.id].progress * 100)}%`}
                  </span>
                </div>
              )}
            </Link>
            <button
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setEditingBook(book); }}
              className="absolute top-2 right-2 w-7 h-7 bg-gray-900/80 text-gray-300 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition hover:bg-gray-700 text-xs"
              title="编辑元数据"
            >
              ⋯
            </button>
          </div>
        ))}
      </div>

      {total > 50 && (
        <div className="flex justify-center gap-2 mt-8">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="px-4 py-2 bg-gray-800 text-white rounded disabled:opacity-50"
          >
            上一页
          </button>
          <span className="px-4 py-2 text-gray-400">
            {page} / {Math.ceil(total / 50)}
          </span>
          <button
            onClick={() => setPage((p) => p + 1)}
            disabled={page * 50 >= total}
            className="px-4 py-2 bg-gray-800 text-white rounded disabled:opacity-50"
          >
            下一页
          </button>
        </div>
      )}
      {editingBook && (
        <MetadataEditor
          title="编辑书籍元数据"
          fields={[
            { key: 'title', label: '标题', value: editingBook.title },
            { key: 'author', label: '作者', value: editingBook.author || '' },
            { key: 'publisher', label: '出版社', value: editingBook.publisher || '' },
            { key: 'isbn', label: 'ISBN', value: editingBook.isbn || '' },
            { key: 'description', label: '简介', value: editingBook.description || '', type: 'textarea' },
          ]}
          onSave={handleSaveBook}
          onClose={() => setEditingBook(null)}
          onRefresh={handleRefreshBook}
          refreshing={refreshing}
        />
      )}
    </div>
  );
}
