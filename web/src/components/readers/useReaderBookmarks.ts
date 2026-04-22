import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { Bookmark, ReadingContentType } from '../../api/client';

export function formatReaderBookmarkTime(raw: string) {
  const value = new Date(raw);
  if (Number.isNaN(value.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}

export function useReaderBookmarks(contentType: ReadingContentType, contentId?: string) {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!contentId) {
        if (active) {
          setBookmarks([]);
          setError('');
        }
        return;
      }

      setLoading(true);
      setError('');
      try {
        const response = await api.getBookmarks(contentType, contentId);
        if (active) {
          setBookmarks(response);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '读取书签失败');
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
  }, [contentId, contentType]);

  async function addBookmark(position: string, note = '') {
    if (!contentId) {
      return null;
    }

    setSaving(true);
    setError('');
    try {
      const created = await api.createBookmark(contentType, contentId, {
        position,
        note,
      });
      setBookmarks((current) => [created, ...current]);
      return created;
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存书签失败');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function removeBookmark(id: string) {
    setError('');
    try {
      await api.deleteBookmark(id);
      setBookmarks((current) => current.filter((bookmark) => bookmark.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除书签失败');
    }
  }

  return {
    bookmarks,
    loading,
    saving,
    error,
    addBookmark,
    removeBookmark,
  };
}
