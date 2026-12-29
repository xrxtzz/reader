import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { authUrl } from '../../api/client';
import type { ContentSummary } from '../../api/organization';
import { ContentCover } from '../../components/ui';
import { detailPath, itemKey, organizationPath, summaryMeta } from './organization';

export function SummaryGrid<T>({
  items,
  summaryOf,
  actions,
}: {
  items: T[];
  summaryOf: (entry: T) => ContentSummary;
  actions?: (entry: T, index: number) => ReactNode;
}) {
  const dense = items.length > 0 && items.every((entry) => summaryOf(entry).type === 'paper');
  return (
    <div className={dense ? 'stack-list' : 'cover-shelf-grid'}>
      {items.map((entry, index) => {
        const item = summaryOf(entry);
        const tags = item.organization?.tags.slice(0, 3) ?? [];
        return (
          <div key={itemKey(item)} className="organization-item">
            {dense ? (
              <Link className="list-row interactive-row" to={detailPath(item)}>
                <div>
                  <h3>{item.title}</h3>
                  <p>{`${item.primary_text || '作者未知'} · ${summaryMeta(item)}`}</p>
                </div>
              </Link>
            ) : (
              <Link className="book-card shelf-book-card" to={detailPath(item)}>
                <div className="cover-frame">
                  <ContentCover
                    src={item.cover_url ? authUrl(item.cover_url) : undefined}
                    alt={item.title}
                    label={summaryMeta(item)}
                    kind={item.type}
                  />
                </div>
                <div className="card-copy">
                  <span>{summaryMeta(item)}</span>
                  <h3>{item.title}</h3>
                  <p>{item.primary_text || '作者未知'}</p>
                </div>
              </Link>
            )}
            {tags.length > 0 ? (
              <div className="organization-chips">
                {tags.map((tag) => (
                  <Link key={tag.id} className="organization-chip is-compact" to={organizationPath(item.collection_id, { tag: tag.id })}>
                    {tag.name}
                  </Link>
                ))}
              </div>
            ) : null}
            {actions ? <div className="organization-item-actions">{actions(entry, index)}</div> : null}
          </div>
        );
      })}
    </div>
  );
}
