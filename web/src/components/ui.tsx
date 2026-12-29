import type { PropsWithChildren, ReactNode } from 'react';
import { ReaderIcon } from './icons';
import type { ReaderIconName } from './icons';

type ContentCoverKind = 'book' | 'manga' | 'paper' | 'file';

const coverIconByKind: Record<ContentCoverKind, ReaderIconName> = {
  book: 'book',
  manga: 'library',
  paper: 'file',
  file: 'archive',
};

export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: PropsWithChildren<{
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
}>) {
  return (
    <section className={`panel ${className}`.trim()}>
      {(title || subtitle || action) && (
        <header className="panel-header">
          <div>
            {title ? <h3 className="panel-title">{title}</h3> : null}
            {subtitle ? <p className="panel-subtitle">{subtitle}</p> : null}
          </div>
          {action ? <div className="panel-action">{action}</div> : null}
        </header>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function StatCard({ label, value, meta }: { label: string; value: string | number; meta?: string }) {
  return (
    <div className="stat-card">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      {meta ? <p className="stat-meta">{meta}</p> : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{description}</p>
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="error-state" role="alert">
      <h3>{title}</h3>
      <p>{description}</p>
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  );
}

export function PartialNotice({
  children,
}: PropsWithChildren) {
  return (
    <p className="partial-notice" role="status">
      {children}
    </p>
  );
}

export function LoadingState({ label }: { label: string }) {
  return <p className="muted-copy loading-state">{label}</p>;
}

export function StatusBadge({
  tone = 'neutral',
  children,
}: PropsWithChildren<{ tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }>) {
  return <span className={`status-badge tone-${tone}`}>{children}</span>;
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        {description ? <p className="page-description">{description}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

export function ContentCover({
  src,
  alt,
  label,
  kind = 'file',
}: {
  src?: string;
  alt: string;
  label: string;
  kind?: ContentCoverKind;
}) {
  if (src) {
    return <img src={src} alt={alt} />;
  }

  return (
    <div className={`cover-fallback content-cover-fallback is-${kind}`}>
      <span className="content-cover-icon" aria-hidden="true">
        <ReaderIcon name={coverIconByKind[kind]} size={24} />
      </span>
      <span className="content-cover-label">{label}</span>
    </div>
  );
}
