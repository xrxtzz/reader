import { useEffect, useState } from 'react';
import { api, authUrl } from '../api/client';
import { ContentMetadataPanel } from '../components/ContentMetadataPanel';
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
          setError(err instanceof Error ? err.message : 'Failed to load manga');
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
          setError(err instanceof Error ? err.message : 'Failed to load chapter pages');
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
      setError(err instanceof Error ? err.message : 'Failed to load chapter pages');
    } finally {
      setLoadingPages(false);
    }
  }

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">Loading series…</p></div>;
  }

  if (!series) {
    return (
      <div className="page-stack">
        <EmptyState title="Series not found" description="This series may have been removed or the library may need another scan." />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title={series.title}
        description={series.author || series.artist || 'Unknown creators'}
      />

      <div className="detail-grid detail-grid-wide">
        <Panel title="Series overview" subtitle="Manga now gets a single stable detail surface with chapter context and page-strip reading.">
          <div className="detail-hero">
            <div className="detail-cover">
              {series.cover_url ? <img src={authUrl(series.cover_url)} alt={series.title} /> : <div className="cover-fallback">Manga</div>}
            </div>
            <div className="detail-copy">
              <div className="context-pill-row">
                <StatusBadge tone="neutral">{series.chapter_count} chapters</StatusBadge>
                {series.status ? <StatusBadge tone="neutral">{series.status}</StatusBadge> : null}
              </div>
              <p className="detail-text">{series.description || 'No description captured yet for this series.'}</p>
            </div>
          </div>
        </Panel>

        <Panel title="Chapters" subtitle="Select a chapter to load its page strip on the right.">
          {chapters.length === 0 ? (
            <EmptyState title="No chapters found" description="The scanner has not extracted any readable chapters yet." />
          ) : (
            <div className="chapter-list">
              {chapters.map((chapter) => (
                <button
                  key={chapter.id}
                  type="button"
                  className={`chapter-button${selectedChapter?.id === chapter.id ? ' is-active' : ''}`}
                  onClick={() => void handleChapterSelect(chapter)}
                >
                  <span>{chapter.title || `Chapter ${chapter.chapter_number}`}</span>
                  <span>{chapter.page_count} pages</span>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title={selectedChapter ? selectedChapter.title || `Chapter ${selectedChapter.chapter_number}` : 'Page preview'}
        subtitle="A minimal vertical page-strip reader replaces the previous custom manga route stack."
      >
        {loadingPages ? (
          <p className="muted-copy">Loading chapter pages…</p>
        ) : pages.length === 0 ? (
          <EmptyState title="No pages loaded" description="Select a chapter to render its page strip." />
        ) : (
          <div className="page-strip">
            {pages.map((page, index) => (
              <img key={`${page}-${index}`} src={page} alt={`${selectedChapter?.title || 'Chapter'} page ${index + 1}`} className="page-image" />
            ))}
          </div>
        )}
      </Panel>

      <ContentMetadataPanel
        metadataSource={series.metadata_source}
        resourceId={series.id}
        onRefresh={() => api.refreshMangaMetadata(series.id)}
      />

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
