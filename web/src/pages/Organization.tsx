import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { Library } from '../api/client';
import { organizationApi } from '../api/organization';
import type { OrganizationMigration, Shelf, Tag } from '../api/organization';
import { EmptyState, PageHeader, Panel } from '../components/ui';
import { organizationError, organizationPath, ownsShelf, shelfVisibilityLabels, tagScopeLabels } from '../features/organization/organization';
import { PendingMigrationPanel } from '../features/organization/PendingMigrationPanel';
import { useAuthStore } from '../store/auth';

interface Overview {
  libraries: Library[];
  shelves: Shelf[];
  tags: Tag[];
  migration: OrganizationMigration;
}

async function loadOverview(): Promise<Overview> {
  const [libraries, shelves, tags, migration] = await Promise.all([
    api.getLibraries(),
    organizationApi.allShelves(),
    organizationApi.allTags(),
    organizationApi.migration(),
  ]);
  return { libraries, shelves, tags, migration };
}

export default function Organization() {
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    loadOverview().then(
      (next) => { if (active) setOverview(next); },
      (err: unknown) => { if (active) setError(organizationError(err, '读取书架和标签失败')); },
    );
    return () => { active = false; };
  }, []);

  const groups = overview?.libraries
    .map((library) => ({
      library,
      shelves: overview.shelves.filter((shelf) => shelf.collection_id === library.id && ownsShelf(shelf, user)),
      tags: overview.tags.filter((tag) => tag.collection_id === library.id),
    }))
    .filter((group) => group.shelves.length > 0 || group.tags.length > 0) ?? [];

  return (
    <div className="page-stack">
      <PageHeader
        title="我的书架与标签"
        actions={overview && overview.libraries.length > 0 ? (
          <select className="select-input" aria-label="进入馆藏管理书架与标签" value="" onChange={(event) => event.target.value && navigate(organizationPath(event.target.value))}>
            <option value="">进入馆藏管理…</option>
            {overview.libraries.map((library) => <option key={library.id} value={library.id}>{library.name}</option>)}
          </select>
        ) : undefined}
      />

      {error ? <p className="form-error" role="alert">{error}</p> : !overview ? (
        <p className="muted-copy">正在载入书架和标签…</p>
      ) : (
        <>
          <PendingMigrationPanel migration={overview.migration} libraries={overview.libraries} onDone={async () => setOverview(await loadOverview())} />
          {groups.length === 0 ? (
            <EmptyState title="还没有书架或标签" description="选择一个馆藏，在其中创建书架或标签。" />
          ) : groups.map(({ library, shelves, tags }) => (
            <Panel
              key={library.id}
              title={library.name}
              action={<Link className="button button-secondary button-compact" to={organizationPath(library.id)}>管理</Link>}
            >
              <div className="organization-stack">
                {shelves.length > 0 ? (
                  <section className="organization-section" aria-label={`${library.name} 的书架`}>
                    <h4 className="organization-heading">书架</h4>
                    <div className="stack-list">
                      {shelves.map((shelf) => (
                        <Link key={shelf.id} className="list-row interactive-row" to={organizationPath(library.id, { shelf: shelf.id })}>
                          <div>
                            <h3>{shelf.name}</h3>
                            <p>{`${library.name} · ${shelf.item_count} 项 · ${shelfVisibilityLabels[shelf.visibility]}`}</p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </section>
                ) : null}
                {tags.length > 0 ? (
                  <section className="organization-section" aria-label={`${library.name} 的标签`}>
                    <h4 className="organization-heading">标签</h4>
                    <div className="organization-chips">
                      {tags.map((tag) => (
                        <Link key={tag.id} className="organization-chip" title={library.name} to={organizationPath(library.id, { tag: tag.id })}>
                          {tag.name}
                          <span>{`${library.name} · ${tagScopeLabels[tag.scope]}`}</span>
                        </Link>
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>
            </Panel>
          ))}
        </>
      )}
    </div>
  );
}
