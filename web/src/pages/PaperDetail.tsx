import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl, paperReadPath } from '../api/client';
import { ContentMetadataPanel } from '../components/ContentMetadataPanel';
import type { Paper, PaperCitation, ReadingProgress } from '../api/client';
import { ReaderIcon } from '../components/icons';
import { EmptyState, ErrorState, PageHeader, Panel, PartialNotice, StatusBadge } from '../components/ui';
import { parsePdfPosition } from '../components/readers/book-reader';

function readerActionLabel(progress?: ReadingProgress | null) {
  if (progress?.is_finished) {
    return '再读一遍';
  }
  if (progress && (progress.progress > 0 || progress.position)) {
    return '继续阅读';
  }
  return '开始阅读';
}

export default function PaperDetail() {
  const { paperId } = useParams<{ paperId: string }>();
  const [paper, setPaper] = useState<Paper | null>(null);
  const [citations, setCitations] = useState<PaperCitation[]>([]);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progressError, setProgressError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!paperId) {
        return;
      }

      setLoading(true);
      setError('');
      setProgressError('');

      try {
        const [paperResponse, citationResponse] = await Promise.all([
          api.getPaper(paperId),
          api.getPaperCitations(paperId).catch(() => []),
        ]);
        if (!active) {
          return;
        }
        setPaper(paperResponse);
        setCitations(citationResponse);
        try {
          const progressResponse = await api.getProgress('paper', paperId);
          if (active) {
            setProgress(progressResponse);
          }
        } catch (progressErr) {
          if (active) {
            setProgress(null);
            setProgressError(progressErr instanceof Error ? progressErr.message : '读取阅读进度失败');
          }
        }
      } catch (err) {
        if (active) {
          setPaper(null);
          setError(err instanceof Error ? err.message : '读取论文失败');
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
  }, [paperId, reloadKey]);

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">正在载入论文…</p></div>;
  }

  if (error && !paper) {
    return (
      <div className="page-stack">
        <ErrorState
          title="无法读取论文"
          description={error}
          action={<button type="button" className="button button-primary" onClick={() => setReloadKey((value) => value + 1)}>重试</button>}
        />
      </div>
    );
  }

  if (!paper || !paperId) {
    return (
      <div className="page-stack">
        <EmptyState title="未找到论文" description="可能已移动，或需要重新扫描。" />
      </div>
    );
  }

  const streamUrl = authUrl(`/api/v1/papers/${paperId}/stream`);
  const fileUrl = authUrl(`/api/v1/papers/${paperId}/file`);
  const page = parsePdfPosition(progress?.position)?.page;
  const actionLabel = readerActionLabel(progress);

  return (
    <div className="page-stack">
      <PageHeader
        title={paper.title}
        description={paper.authors?.map((author) => author.name).join(', ') || '作者未知'}
        actions={
          <div className="inline-actions">
            <Link className="button button-primary" to={paperReadPath(paperId)}>
              <ReaderIcon name="play" size={16} />
              {actionLabel}
            </Link>
            <a className="button button-secondary" href={fileUrl}>
              <ReaderIcon name="download" size={16} />
              下载 PDF
            </a>
            <a className="button button-secondary" href={streamUrl} target="_blank" rel="noreferrer">
              <ReaderIcon name="file" size={16} />
              打开原文件
            </a>
          </div>
        }
      />

      <Panel title="概览">
        <div className="detail-copy standalone-copy">
          <div className="context-pill-row">
            {paper.year ? <StatusBadge tone="neutral">{paper.year}</StatusBadge> : null}
            {paper.venue ? <StatusBadge tone="neutral">{paper.venue}</StatusBadge> : null}
            {page ? <StatusBadge tone="info">{`读到第 ${page} 页`}</StatusBadge> : null}
          </div>
          <p className="detail-text">{paper.abstract || '暂无摘要。'}</p>
          <dl className="detail-list">
            <div><dt>DOI</dt><dd>{paper.doi ? <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noreferrer">{paper.doi}</a> : '未记录'}</dd></div>
            <div><dt>arXiv</dt><dd>{paper.arxiv_id || '未记录'}</dd></div>
            <div><dt>年份</dt><dd>{paper.year || '未记录'}</dd></div>
            <div><dt>引用</dt><dd>{citations.length}</dd></div>
            <div><dt>进度</dt><dd>{page ? `第 ${page} 页` : (progressError ? '进度暂不可用' : '尚未开始')}</dd></div>
          </dl>
        </div>
      </Panel>

      <Panel title="引用">
        {citations.length === 0 ? (
          <EmptyState title="暂无引用记录" description="当前没有可显示的引用信息。" />
        ) : (
          <div className="stack-list">
            {citations.map((citation, index) => (
              <div key={`${citation.cited_paper_doi}-${index}`} className="list-row">
                <div>
                  <h3>{citation.cited_paper_title || '未命名引用'}</h3>
                  <p>{citation.cited_paper_doi || '无 DOI'}</p>
                </div>
                {citation.cited_paper_doi ? (
                  <a href={`https://doi.org/${citation.cited_paper_doi}`} target="_blank" rel="noreferrer" className="button button-secondary button-compact">
                    打开 DOI
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <ContentMetadataPanel
        metadataSource={paper.metadata_source}
        resourceId={paperId}
        onRefresh={() => api.refreshPaperMetadata(paperId)}
      />

      {progressError ? <PartialNotice>进度暂不可用：{progressError}</PartialNotice> : null}
    </div>
  );
}
