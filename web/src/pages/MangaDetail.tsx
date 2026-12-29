import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl, mangaChapterReadPath } from '../api/client';
import { ContentMetadataPanel } from '../components/ContentMetadataPanel';
import { EmptyState, ErrorState, PageHeader, Panel, PartialNotice, StatusBadge } from '../components/ui';
import type { MangaChapter, MangaSeries, ReadingProgress } from '../api/client';
import { ReaderIcon } from '../components/icons';

function parseMangaPosition(position?: string) {
  if (!position) {
    return null;
  }
  try {
    const parsed = JSON.parse(position) as { chapter_id?: string; page?: number };
    if (!parsed.chapter_id) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export default function MangaDetail() {
  const { seriesId } = useParams<{ seriesId: string }>();
  const [series, setSeries] = useState<MangaSeries | null>(null);
  const [chapters, setChapters] = useState<MangaChapter[]>([]);
  const [resumeChapter, setResumeChapter] = useState<MangaChapter | null>(null);
  const [resumePage, setResumePage] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progressError, setProgressError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadSeries() {
      if (!seriesId) {
        return;
      }

      setLoading(true);
      setError('');
      setProgressError('');

      try {
        const response = await api.getManga(seriesId);
        if (!active) {
          return;
        }
        setSeries(response.series);
        setChapters(response.chapters);

        let latest: { chapter: MangaChapter; progress: ReadingProgress } | null = null;
        for (const chapter of response.chapters) {
          try {
            const progress = await api.getProgress('manga_chapter', chapter.id);
            if (!(progress.progress > 0 || progress.position || progress.is_finished)) {
              continue;
            }
            if (!latest || new Date(progress.updated_at || 0).getTime() >= new Date(latest.progress.updated_at || 0).getTime()) {
              latest = { chapter, progress };
            }
          } catch (progressErr) {
            if (active) {
              setProgressError(progressErr instanceof Error ? progressErr.message : '读取阅读进度失败');
            }
          }
        }

        if (!active) {
          return;
        }

        if (latest) {
          setResumeChapter(latest.chapter);
          setResumePage(parseMangaPosition(latest.progress.position)?.page ?? null);
        } else {
          setResumeChapter(response.chapters[0] || null);
          setResumePage(null);
        }
      } catch (err) {
        if (active) {
          setSeries(null);
          setError(err instanceof Error ? err.message : '读取漫画失败');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadSeries();
    return () => {
      active = false;
    };
  }, [seriesId, reloadKey]);

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">正在载入漫画…</p></div>;
  }

  if (error && !series) {
    return (
      <div className="page-stack">
        <ErrorState
          title="无法读取漫画"
          description={error}
          action={<button type="button" className="button button-primary" onClick={() => setReloadKey((value) => value + 1)}>重试</button>}
        />
      </div>
    );
  }

  if (!series || !seriesId) {
    return (
      <div className="page-stack">
        <EmptyState title="未找到系列" description="可能已删除，或需要重新扫描。" />
      </div>
    );
  }

  const resumeHref = resumeChapter ? mangaChapterReadPath(seriesId, resumeChapter.id) : undefined;
  const resumeLabel = resumePage != null || (resumeChapter && chapters[0] && resumeChapter.id !== chapters[0].id)
    ? '继续阅读'
    : '开始阅读';

  return (
    <div className="page-stack">
      <PageHeader
        title={series.title}
        description={series.author || series.artist || '作者未知'}
        actions={resumeHref ? (
          <Link className="button button-primary" to={resumeHref}>
            <ReaderIcon name="play" size={16} />
            {resumeLabel}
          </Link>
        ) : null}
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
                {resumeChapter ? <StatusBadge tone="info">{resumeChapter.title || `第 ${resumeChapter.chapter_number} 章`}</StatusBadge> : null}
              </div>
              <p className="detail-text">{series.description || '暂无简介。'}</p>
              {resumeChapter ? (
                <p className="muted-copy">
                  上次读到 {resumeChapter.title || `第 ${resumeChapter.chapter_number} 章`}
                  {resumePage != null ? ` · 第 ${resumePage + 1} 页` : ''}
                </p>
              ) : null}
            </div>
          </div>
        </Panel>

        <Panel title="章节">
          {chapters.length === 0 ? (
            <EmptyState title="暂无章节" description="还没有可阅读的章节。" />
          ) : (
            <div className="chapter-list">
              {chapters.map((chapter) => (
                <Link
                  key={chapter.id}
                  className={`chapter-button${resumeChapter?.id === chapter.id ? ' is-active' : ''}`}
                  to={mangaChapterReadPath(seriesId, chapter.id)}
                >
                  <span>{chapter.title || `第 ${chapter.chapter_number} 章`}</span>
                  <span>{chapter.page_count} 页 · 阅读</span>
                </Link>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <ContentMetadataPanel
        metadataSource={series.metadata_source}
        resourceId={series.id}
        onRefresh={() => api.refreshMangaMetadata(series.id)}
      />

      {progressError ? <PartialNotice>进度暂不可用：{progressError}</PartialNotice> : null}
    </div>
  );
}
