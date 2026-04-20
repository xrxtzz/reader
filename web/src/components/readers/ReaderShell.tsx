import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Panel, StatusBadge } from '../ui';

interface ReaderShellAction {
  label: string;
  onTrigger: () => void | Promise<void>;
  tone?: 'primary' | 'secondary';
  disabled?: boolean;
}

export function ReaderShell({
  title,
  description,
  backTo,
  badges,
  sessionRows,
  readerSubtitle,
  readerLoadingCopy,
  readerContent,
  previousAction,
  nextAction,
}: {
  title: string;
  description: string;
  backTo: string;
  badges: string[];
  sessionRows: Array<{ label: string; value: string }>;
  readerSubtitle: string;
  readerLoadingCopy?: string;
  readerContent: ReactNode;
  previousAction?: ReaderShellAction;
  nextAction?: ReaderShellAction;
}) {
  return (
    <div className="page-stack">
      <PageHeader
        title={title}
        description={description}
        actions={
          <div className="inline-actions">
            <Link className="button button-secondary" to={backTo}>
              Back to detail
            </Link>
            {previousAction ? (
              <button
                type="button"
                className={`button ${previousAction.tone === 'primary' ? 'button-primary' : 'button-secondary'}`}
                onClick={() => void previousAction.onTrigger()}
                disabled={previousAction.disabled}
                aria-label={previousAction.label}
              >
                {previousAction.label}
              </button>
            ) : null}
            {nextAction ? (
              <button
                type="button"
                className={`button ${nextAction.tone === 'secondary' ? 'button-secondary' : 'button-primary'}`}
                onClick={() => void nextAction.onTrigger()}
                disabled={nextAction.disabled}
                aria-label={nextAction.label}
              >
                {nextAction.label}
              </button>
            ) : null}
          </div>
        }
      />

      <div className="reader-layout">
        <Panel title="Reader" subtitle={readerSubtitle} className="reader-panel">
          <div className="reader-stage-shell">
            {readerLoadingCopy ? <p className="muted-copy">{readerLoadingCopy}</p> : null}
            {readerContent}
          </div>
        </Panel>

        <Panel title="Session" subtitle="Resume and navigation state stay visible while the broader cross-format reader shell is still taking shape.">
          <div className="detail-copy standalone-copy">
            <div className="context-pill-row">
              {badges.map((badge) => (
                <StatusBadge key={badge} tone="info">
                  {badge}
                </StatusBadge>
              ))}
            </div>
            <dl className="detail-list">
              {sessionRows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Panel>
      </div>
    </div>
  );
}
