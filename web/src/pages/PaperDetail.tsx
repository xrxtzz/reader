import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl, paperReadPath } from '../api/client';
import { ContentMetadataPanel } from '../components/ContentMetadataPanel';
import { ContentOrganizationPanel } from '../features/organization/ContentOrganizationPanel';
import type { Paper, PaperCitation } from '../api/client';
import { ReaderIcon } from '../components/icons';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';

export default function PaperDetail() {
  const { paperId } = useParams<{ paperId: string }>();
  const [paper, setPaper] = useState<Paper | null>(null);
  const [citations, setCitations] = useState<PaperCitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      if (!paperId) {
        return;
      }

      setLoading(true);
      setError('');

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
      } catch (err) {
        if (active) {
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
  }, [paperId]);

  if (loading) {
    return <div className="page-stack"><p className="muted-copy">正在载入论文…</p></div>;
  }

  if (!paper || !paperId) {
    return (
      <div className="page-stack">
        <EmptyState title="未找到论文" description="可能已移动，或需要重新扫描。" />
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    );
  }

  const streamUrl = authUrl(`/api/v1/papers/${paperId}/stream`);
  const fileUrl = authUrl(`/api/v1/papers/${paperId}/file`);

  return (
    <div className="page-stack">
      <PageHeader
        title={paper.title}
        description={paper.authors?.map((author) => author.name).join(', ') || '作者未知'}
        actions={
          <div className="inline-actions">
            <Link className="button button-primary" to={paperReadPath(paperId)}>
              <ReaderIcon name="play" size={16} />
              阅读论文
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
          </div>
          <p className="detail-text">{paper.abstract || '暂无摘要。'}</p>
          <dl className="detail-list">
            <div><dt>DOI</dt><dd>{paper.doi ? <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noreferrer">{paper.doi}</a> : '未记录'}</dd></div>
            <div><dt>arXiv</dt><dd>{paper.arxiv_id || '未记录'}</dd></div>
            <div><dt>年份</dt><dd>{paper.year || '未记录'}</dd></div>
            <div><dt>引用</dt><dd>{citations.length}</dd></div>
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

      <ContentOrganizationPanel key={paper.id} collectionId={paper.library_id} type="paper" id={paper.id} />

      <ContentMetadataPanel
        metadataSource={paper.metadata_source}
        resourceId={paperId}
        onRefresh={() => api.refreshPaperMetadata(paperId)}
      />

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
