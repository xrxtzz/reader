import { useEffect, useState } from 'react';
import { api, authUrl } from '../api/client';
import { ContentMetadataPanel } from '../components/ContentMetadataPanel';
import { ContentOrganizationPanel } from '../features/organization/ContentOrganizationPanel';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';
import type { MangaChapter, MangaSeries } from '../api/client';
import { useParams } from 'react-router-dom';

export default function MangaDetail() {
  const { seriesId } = useParams<{ seriesId: string }>();
  const [series, setSeries] = useState<MangaSeries | null>(null);
  const [chapters, setChapters] = useState<MangaChapter[]>([]);
  const [selectedChapter, setSelectedChapter] = useState<MangaChapter | null>(null);
  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingPages, setLoadingPages] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadSeries() {
      if (!seriesId) {
        return;
      }

      setLoading(true);
      setError('');

      try {
        const response = await api.getManga(seriesId);
        if (!active) {
          return;
        }
        setSeries(response.series);
        setChapters(response.chapters);
        if (response.chapters.length > 0) {
          void loadPages(response.chapters[0], true);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '读取漫画失败');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    async function loadPages(chapter: MangaChapter, silent = false) {
      if (!seriesId) {
        return;
      }

      if (!silent) {
        setLoadingPages(true);
      }
      try {
        const response = await api.getMangaPages(seriesId, chapter.id);
        if (!active) {
          return;
        }
        setSelectedChapter(chapter);
        setPages(response.pages.map((page) => authUrl(page)));
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '读取章节页面失败');
        }
      } finally {
        if (active) {
          setLoadingPages(false);
        }
      }
    }

    void loadSeries();
    return () => {
      active = false;
    };
  }, [seriesId]);

  async function handleChapterSelect(chapter: MangaChapter) {
    if (!seriesId) {
      return;
    }
    setLoadingPages(true);
    setError('');
    try {
      const response = await api.getMangaPages(seriesId, chapter.id);
      setSelectedChapter(chapter);
      setPages(response.pages.map((page) => authUrl(page)));
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取章节页面失败');
    } finally {
      setLoadingPages(false);
    }
  }

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">正在载入漫画…</p></div>;
  }

  if (!series) {
    return (
      <div className="page-stack">
        <EmptyState title="未找到系列" description="可能已删除，或需要重新扫描。" />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title={series.title}
        description={series.author || series.artist || '作者未知'}
      />

      <div className="detail-grid detail-grid-wide">
        <Panel title="概览">
          <div className="detail-hero">
            <div className="detail-cover">
              {series.cover_url ? <img src={authUrl(series.cover_url)} alt={series.title} /> : <div className="cover-fallback">漫画</div>}
            </div>
            <div className="detail-copy">
              <div className="context-pill-row">
                <StatusBadge tone="neutral">{series.chapter_count} 章</StatusBadge>
                {series.status ? <StatusBadge tone="neutral">{series.status}</StatusBadge> : null}
              </div>
              <p className="detail-text">{series.description || '暂无简介。'}</p>
            </div>
          </div>
        </Panel>

        <Panel title="章节">
          {chapters.length === 0 ? (
            <EmptyState title="暂无章节" description="还没有可阅读的章节。" />
          ) : (
            <div className="chapter-list">
              {chapters.map((chapter) => (
                <button
                  key={chapter.id}
                  type="button"
                  className={`chapter-button${selectedChapter?.id === chapter.id ? ' is-active' : ''}`}
                  onClick={() => void handleChapterSelect(chapter)}
                >
                  <span>{chapter.title || `第 ${chapter.chapter_number} 章`}</span>
                  <span>{chapter.page_count} 页</span>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel title={selectedChapter ? selectedChapter.title || `第 ${selectedChapter.chapter_number} 章` : '页面预览'}>
        {loadingPages ? (
          <p className="muted-copy">正在载入页面…</p>
        ) : pages.length === 0 ? (
          <EmptyState title="暂无页面" description="选择章节后会显示在这里。" />
        ) : (
          <div className="page-strip">
            {pages.map((page, index) => (
              <img key={`${page}-${index}`} src={page} alt={`${selectedChapter?.title || '章节'}第 ${index + 1} 页`} className="page-image" />
            ))}
          </div>
        )}
      </Panel>

      <ContentOrganizationPanel key={series.id} collectionId={series.library_id} type="manga" id={series.id} />

      <ContentMetadataPanel
        metadataSource={series.metadata_source}
        resourceId={series.id}
        onRefresh={() => api.refreshMangaMetadata(series.id)}
      />

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
