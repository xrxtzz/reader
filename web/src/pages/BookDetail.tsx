import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl, bookReadPath } from '../api/client';
import type { Book, ReadingProgress } from '../api/client';
import { ContentMetadataPanel } from '../components/ContentMetadataPanel';
import { EmptyState, ErrorState, PageHeader, Panel, PartialNotice, StatusBadge } from '../components/ui';
import { ReaderIcon } from '../components/icons';
import {
  hasSavedReadingState,
  isSupportedBookReaderFormat,
  parsePdfPosition,
  parseTxtPosition,
} from '../components/readers/book-reader';

function fileSize(bytes: number) {
  if (!bytes) return '未知大小';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function readerActionLabel(progress?: ReadingProgress | null) {
  return hasSavedReadingState(progress) ? '继续阅读' : '开始阅读';
}

function readingStateLabel(progress?: ReadingProgress | null) {
  if (progress?.is_finished) {
    return '已读完';
  }

  if (hasSavedReadingState(progress)) {
    return '阅读中';
  }

  return '未开始';
}

function readingPositionLabel(book: Pick<Book, 'format'>, progress?: ReadingProgress | null) {
  if (!progress || !hasSavedReadingState(progress)) {
    return '';
  }

  if (book.format === 'pdf') {
    const position = parsePdfPosition(progress.position);
    if (position) {
      return `第 ${position.page} 页`;
    }
  }

  if (book.format === 'txt') {
    const position = parseTxtPosition(progress.position);
    if (position) {
      return `${Math.round(position.scroll_ratio * 100)}%`;
    }
  }

  if (progress.progress > 0) {
    return `${Math.round(progress.progress * 100)}%`;
  }

  return '已保存位置';
}

export default function BookDetail() {
  const { bookId } = useParams<{ bookId: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progressError, setProgressError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!bookId) {
        return;
      }

      setLoading(true);
      setError('');
      try {
        const response = await api.getBook(bookId);
        if (active) {
          setBook(response);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '读取书籍失败');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [bookId, reloadKey]);

  useEffect(() => {
    let active = true;

    async function loadProgress() {
      if (!bookId || !book || !isSupportedBookReaderFormat(book.format)) {
        if (active) {
          setProgress(null);
        }
        return;
      }

      try {
        const response = await api.getProgress('book', bookId);
        if (active) {
          setProgress(response);
          setProgressError('');
        }
      } catch (err) {
        if (active) {
          setProgress(null);
          setProgressError(err instanceof Error ? err.message : '读取阅读进度失败');
        }
      }
    }

    void loadProgress();
    return () => {
      active = false;
    };
  }, [book, bookId]);

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">正在载入书籍…</p></div>;
  }

  if (error && !book) {
    return (
      <div className="page-stack">
        <ErrorState
          title="无法读取书籍"
          description={error}
          action={<button type="button" className="button button-primary" onClick={() => setReloadKey((value) => value + 1)}>重试</button>}
        />
      </div>
    );
  }

  if (!book || !bookId) {
    return (
      <div className="page-stack">
        <EmptyState title="未找到书籍" description="可能已删除，或需要重新扫描。" />
      </div>
    );
  }

  const streamUrl = authUrl(`/api/v1/books/${bookId}/stream`);
  const fileUrl = authUrl(`/api/v1/books/${bookId}/file`);
  const supportsReader = isSupportedBookReaderFormat(book.format);
  const actionLabel = readerActionLabel(progress);
  const positionLabel = readingPositionLabel(book, progress);

  return (
    <div className="page-stack">
      <PageHeader
        title={book.title}
        description={book.author || '作者未知'}
        actions={
          <div className="inline-actions">
            {supportsReader ? (
              <Link className="button button-primary" to={bookReadPath(bookId)}>
                <ReaderIcon name="play" size={16} />
                {actionLabel}
              </Link>
            ) : (
              <a className="button button-primary" href={streamUrl} target="_blank" rel="noreferrer">
                <ReaderIcon name="file" size={16} />
                打开原文件
              </a>
            )}
            <a className="button button-secondary" href={fileUrl}>
              <ReaderIcon name="download" size={16} />
              下载文件
            </a>
          </div>
        }
      />

      <Panel title="概览">
        <div className="detail-hero">
          <div className="detail-cover">
            {book.cover_url ? <img src={authUrl(book.cover_url)} alt={book.title} /> : <div className="cover-fallback">{book.format.toUpperCase()}</div>}
          </div>
          <div className="detail-copy">
            <div className="context-pill-row">
              <StatusBadge tone="neutral">{book.format.toUpperCase()}</StatusBadge>
              {book.publisher ? <StatusBadge tone="neutral">{book.publisher}</StatusBadge> : null}
              {positionLabel ? <StatusBadge tone="info">{positionLabel}</StatusBadge> : null}
            </div>
            <p className="detail-text">{book.description || '暂无简介。'}</p>
            <dl className="detail-list">
              <div><dt>大小</dt><dd>{fileSize(book.file_size)}</dd></div>
              <div><dt>页数</dt><dd>{book.page_count || '未知'}</dd></div>
              <div><dt>评分</dt><dd>{book.rating_average ? `${book.rating_average.toFixed(1)} / 10${book.rating_count ? ` · ${book.rating_count} 人` : ''}` : '未记录'}</dd></div>
              <div><dt>ISBN</dt><dd>{book.isbn || '未记录'}</dd></div>
              <div><dt>进度</dt><dd>{positionLabel || readingStateLabel(progress)}</dd></div>
              <div><dt>馆藏</dt><dd><Link to={`/libraries/${book.library_id}`}>打开馆藏</Link></dd></div>
            </dl>
          </div>
        </div>
      </Panel>

      <ContentMetadataPanel
        metadataSource={book.metadata_source}
        resourceId={bookId}
        onRefresh={() => api.refreshBookMetadata(bookId)}
      />

      {progressError ? <PartialNotice>进度暂不可用：{progressError}</PartialNotice> : null}
    </div>
  );
}
