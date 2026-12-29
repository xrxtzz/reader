import { useState } from 'react';
import type { Library } from '../../api/client';
import { organizationApi } from '../../api/organization';
import type { OrganizationMigration, PendingOrganization } from '../../api/organization';
import { Panel } from '../../components/ui';
import { organizationError } from './organization';

type Kind = 'shelves' | 'tags';

const kindLabels: Record<Kind, string> = { shelves: '书架', tags: '共享标签' };

function PendingRow({
  kind,
  entry,
  libraries,
  onDone,
}: {
  kind: Kind;
  entry: PendingOrganization;
  libraries: Library[];
  onDone: () => Promise<void>;
}) {
  const conflict = entry.status === 'access_conflict';
  const choices = conflict ? libraries.filter((library) => library.id === entry.library_id) : libraries;
  const [choice, setChoice] = useState(conflict && choices[0] ? choices[0].id : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const label = `${kindLabels[kind]} ${entry.name}`;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await onDone();
    } catch (err) {
      setError(organizationError(err, '处理失败'));
      setBusy(false);
    }
  }

  return (
    <div className="organization-section">
      <div className="list-row">
        <div>
          <h3>{entry.name}</h3>
          <p>{conflict ? '内容所属馆藏暂时无法访问。恢复访问权限后可以启用，也可以删除这个书架。' : `${kindLabels[kind]} · 尚未归属馆藏`}</p>
        </div>
        <div className="organization-toolbar">
          {choices.length > 0 ? (
            <>
              <select className="select-input" aria-label={`${label} 的目标馆藏`} value={choice} onChange={(event) => setChoice(event.target.value)}>
                <option value="">选择馆藏</option>
                {choices.map((library) => <option key={library.id} value={library.id}>{library.name}</option>)}
              </select>
              <button type="button" className="button button-primary button-compact" disabled={busy || !choice} onClick={() => void run(() => organizationApi.resolveMigration(kind, entry.id, choice))}>
                归入馆藏
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="button button-danger button-compact"
            aria-label={`删除 ${label}`}
            disabled={busy}
            onClick={() => {
              if (window.confirm(`删除${label}？`)) void run(() => organizationApi.discardMigration(kind, entry.id));
            }}
          >
            删除
          </button>
        </div>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </div>
  );
}

export function PendingMigrationPanel({
  migration,
  libraries,
  onDone,
}: {
  migration: OrganizationMigration;
  libraries: Library[];
  onDone: () => Promise<void>;
}) {
  const orphans = migration.orphans?.length ?? 0;
  if (migration.shelves.length === 0 && migration.tags.length === 0) return null;

  return (
    <Panel title="升级后待处理的数据">
      <div className="stack-list">
        {migration.shelves.map((entry) => <PendingRow key={entry.id} kind="shelves" entry={entry} libraries={libraries} onDone={onDone} />)}
        {migration.tags.map((entry) => <PendingRow key={entry.id} kind="tags" entry={entry} libraries={libraries} onDone={onDone} />)}
        {orphans > 0 ? <p className="muted-copy">{`${orphans} 条旧关联指向已不存在的内容，已隔离保留在数据库中。`}</p> : null}
      </div>
    </Panel>
  );
}
