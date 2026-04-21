import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authUrl, paperReadPath } from '../api/client';
import { ContentMetadataPanel } from '../components/ContentMetadataPanel';
import type { Paper, PaperCitation } from '../api/client';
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
          setError(err instanceof Error ? err.message : 'Failed to load paper');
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
    return <div className="page-stack"><p className="muted-copy">Loading paper…</p></div>;
  }

  if (!paper || !paperId) {
    return (
      <div className="page-stack">
        <EmptyState title="Paper not found" description="The record may have moved or the library may need another scan." />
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
        description={paper.authors?.map((author) => author.name).join(', ') || 'Unknown authors'}
        actions={
          <div className="inline-actions">
            <Link className="button button-primary" to={paperReadPath(paperId)}>
              Read paper
            </Link>
            <a className="button button-secondary" href={fileUrl}>
              Download PDF
            </a>
          </div>
        }
      />

      <div className="detail-grid">
        <Panel title="Summary" subtitle="Paper detail stays focused on the record itself. The reading experience now lives on a separate route.">
          <div className="detail-copy standalone-copy">
            <div className="context-pill-row">
              {paper.year ? <StatusBadge tone="neutral">{paper.year}</StatusBadge> : null}
              {paper.venue ? <StatusBadge tone="neutral">{paper.venue}</StatusBadge> : null}
            </div>
            <p className="detail-text">{paper.abstract || 'No abstract captured yet for this paper.'}</p>
            <dl className="detail-list">
              <div><dt>DOI</dt><dd>{paper.doi ? <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noreferrer">{paper.doi}</a> : 'Not set'}</dd></div>
              <div><dt>arXiv</dt><dd>{paper.arxiv_id || 'Not set'}</dd></div>
              <div><dt>Citations</dt><dd>{citations.length}</dd></div>
            </dl>
          </div>
        </Panel>

        <Panel title="Access" subtitle="Reading, downloading, and raw file access stay available without collapsing detail into a browser PDF preview.">
          <div className="detail-copy standalone-copy">
            <div className="context-grid">
              <Link className="button button-primary" to={paperReadPath(paperId)}>
                Open dedicated reader
              </Link>
              <a className="button button-secondary" href={fileUrl}>
                Download PDF
              </a>
              <a className="button button-secondary" href={streamUrl} target="_blank" rel="noreferrer">
                Open original
              </a>
            </div>
            <dl className="detail-list">
              <div><dt>Reader route</dt><dd>Dedicated PDF reader</dd></div>
              <div><dt>Mode</dt><dd>Pagination and progress are controlled by the app, not the browser viewer.</dd></div>
              <div><dt>Research link</dt><dd>{paper.doi ? <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noreferrer">Open DOI</a> : 'No DOI available'}</dd></div>
            </dl>
          </div>
        </Panel>
      </div>

      <Panel title="Citations" subtitle="Citations remain a secondary research surface, not a dedicated page family.">
        {citations.length === 0 ? (
          <EmptyState title="No citations found" description="The current metadata pipeline did not return citation records for this paper." />
        ) : (
          <div className="stack-list">
            {citations.map((citation, index) => (
              <div key={`${citation.cited_paper_doi}-${index}`} className="list-row">
                <div>
                  <h3>{citation.cited_paper_title || 'Untitled citation'}</h3>
                  <p>{citation.cited_paper_doi || 'No DOI available'}</p>
                </div>
                {citation.cited_paper_doi ? (
                  <a href={`https://doi.org/${citation.cited_paper_doi}`} target="_blank" rel="noreferrer" className="button button-secondary button-compact">
                    Open DOI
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

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
