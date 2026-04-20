import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Book } from '../api/client';
import EpubReader from '../components/readers/EpubReader';
import PdfReader from '../components/readers/PdfReader';
import TxtReader from '../components/readers/TxtReader';

export default function BookReader() {
  const { bookId } = useParams<{ bookId: string }>();
  const [book, setBook] = useState<Book | null>(null);

  useEffect(() => {
    if (!bookId) return;
    api.getBook(bookId).then(setBook);
  }, [bookId]);

  if (!book || !bookId) {
    return <div className="flex items-center justify-center h-screen bg-gray-900 text-gray-400">加载中...</div>;
  }

  const streamUrl = authUrl(`/api/v1/books/${bookId}/stream`);

  switch (book.format) {
    case 'epub':
      return <EpubReader bookId={bookId} streamUrl={streamUrl} title={book.title} />;
    case 'pdf':
      return <PdfReader contentType="book" contentId={bookId} streamUrl={streamUrl} title={book.title} />;
    case 'txt':
      return <TxtReader bookId={bookId} streamUrl={streamUrl} title={book.title} />;
    default:
      return (
        <div className="flex flex-col items-center justify-center h-screen bg-gray-900 text-gray-400">
          <p className="text-lg mb-4">暂不支持在线阅读 {book.format} 格式</p>
          <a
            href={authUrl(`/api/v1/books/${bookId}/file`)}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
          >
            下载文件
          </a>
        </div>
      );
  }
}
