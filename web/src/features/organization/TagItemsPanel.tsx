import { useEffect, useState } from 'react';
import { organizationApi } from '../../api/organization';
import type { ContentSummary, Tag } from '../../api/organization';
import { EmptyState, Panel, StatusBadge } from '../../components/ui';
import { useAuthStore } from '../../store/auth';
import { canManageTag, organizationError, tagScopeLabels } from './organization';
import { SummaryGrid } from './SummaryGrid';

export function TagItemsPanel({ tag, onDeleted }: { tag: Tag; onDeleted: () => Promise<void> }) {
  const user = useAuthStore((state) => state.user);
  const [items, setItems] = useState<ContentSummary[] | null>(null);
  const [page, setPage] = useState({ page: 1, total: 0, hasMore: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { collection_id: collectionId, id } = tag;

  useEffect(() => {
    let active = true;
    organizationApi.tagItems(collectionId, id).then(
      (response) => {
        if (!active) return;
        setItems(response.data);
        setPage({ page: response.page.page, total: response.page.total, hasMore: response.page.has_more });
      },
      (err: unknown) => { if (active) setError(organizationError(err, '读取标签内容失败')); },
    );
    return () => { active = false; };
  }, [collectionId, id]);

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(organizationError(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  function loadMore() {
    void run(async () => {
      const response = await organizationApi.tagItems(collectionId, id, page.page + 1);
      setItems((current) => [...(current ?? []), ...response.data]);
      setPage({ page: response.page.page, total: response.page.total, hasMore: response.page.has_more });
    }, '读取标签内容失败');
  }

  function handleDelete() {
    if (!window.confirm(`删除标签“${tag.name}”？带有该标签的内容不会被删除。`)) return;
    void run(async () => {
      await organizationApi.deleteTag(collectionId, id);
      await onDeleted();
    }, '删除标签失败');
  }

  return (
    <Panel
      title={tag.name}
      action={canManageTag(tag, user) ? (
        <button type="button" className="button button-danger button-compact" disabled={busy} onClick={handleDelete}>删除标签</button>
      ) : null}
    >
      <div className="organization-stack">
        <div className="organization-toolbar">
          <StatusBadge>{tagScopeLabels[tag.scope]}</StatusBadge>
          {items ? <StatusBadge>{`${page.total} 项`}</StatusBadge> : null}
        </div>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {!items ? (error ? null : <p className="muted-copy">正在载入内容…</p>) : items.length === 0 ? (
          <EmptyState title="还没有内容使用这个标签" description="在本馆藏内容的详情页添加它。" />
        ) : (
          <SummaryGrid items={items} summaryOf={(item) => item} />
        )}
        {page.hasMore ? (
          <div>
            <button type="button" className="button button-secondary" disabled={busy} onClick={loadMore}>加载更多</button>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
