import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../../api/client';
import type { Library } from '../../api/client';
import { organizationApi } from '../../api/organization';
import type { CatalogItemRef, Shelf, ShelfDetail, ShelfVisibility } from '../../api/organization';
import { EmptyState, Panel, StatusBadge } from '../../components/ui';
import { useAuthStore } from '../../store/auth';
import { itemKey, maxOrganizationName, organizationError, ownsShelf, shelfVisibilityLabels } from './organization';
import { SummaryGrid } from './SummaryGrid';

type Candidate = CatalogItemRef & { title: string };

async function findCandidates(library: Library, search: string): Promise<Candidate[]> {
  const params = { library: library.id, search };
  const list: Array<{ id: string; title: string; library_id: string }> =
    library.type === 'book' ? (await api.getBooks({ ...params, limit: 20 })).data
      : library.type === 'manga' ? await api.getMangaList(params)
        : await api.getPapers(params);
  return list
    .filter((entry) => entry.library_id === library.id)
    .slice(0, 20)
    .map((entry) => ({ type: library.type, id: entry.id, title: entry.title }));
}

export function ShelfDetailPanel({
  library,
  shelf,
  onChanged,
  onDeleted,
}: {
  library: Library;
  shelf: Shelf;
  onChanged: () => Promise<void>;
  onDeleted: () => Promise<void>;
}) {
  const user = useAuthStore((state) => state.user);
  const collectionId = library.id;
  const [detail, setDetail] = useState<ShelfDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(shelf.name);
  const [visibility, setVisibility] = useState<ShelfVisibility>(shelf.visibility);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);

  useEffect(() => {
    let active = true;
    organizationApi.shelf(collectionId, shelf.id).then(
      (next) => { if (active) setDetail(next); },
      (err: unknown) => { if (active) setError(organizationError(err, '读取书架失败')); },
    );
    return () => { active = false; };
  }, [collectionId, shelf.id]);

  async function run(action: () => Promise<void>, refreshShelf = true) {
    setBusy(true);
    setError('');
    try {
      await action();
      if (refreshShelf) {
        setDetail(await organizationApi.shelf(collectionId, shelf.id));
      }
      await onChanged();
    } catch (err) {
      setError(organizationError(err, '保存书架失败'));
    } finally {
      setBusy(false);
    }
  }

  async function search(next: string) {
    setError('');
    try {
      setCandidates(await findCandidates(library, next));
    } catch (err) {
      setCandidates(null);
      setError(organizationError(err, '读取馆藏内容失败'));
    }
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      await organizationApi.updateShelf(collectionId, shelf.id, { name: name.trim(), visibility });
      setEditing(false);
    });
  }

  async function handleDelete() {
    if (!window.confirm(`删除书架“${shelf.name}”？书架中的内容不会被删除。`)) return;
    setBusy(true);
    setError('');
    try {
      await organizationApi.deleteShelf(collectionId, shelf.id);
      await onDeleted();
    } catch (err) {
      setError(organizationError(err, '删除书架失败'));
      setBusy(false);
    }
  }

  function move(index: number, offset: number) {
    if (!detail) return;
    const order = detail.items.map(({ item }) => ({ type: item.type, id: item.id }));
    const [moved] = order.splice(index, 1);
    order.splice(index + offset, 0, moved);
    void run(async () => {
      setDetail(await organizationApi.reorderShelf(collectionId, shelf.id, order));
    }, false);
  }

  const current = detail?.shelf ?? shelf;
  const editable = ownsShelf(current, user);
  const present = new Set(detail?.items.map(({ item }) => itemKey(item)));
  const available = candidates?.filter((candidate) => !present.has(itemKey(candidate))) ?? [];

  return (
    <Panel
      title={current.name}
      action={editable ? (
        <div className="organization-toolbar">
          <button
            type="button"
            className="button button-secondary button-compact"
            aria-expanded={picking}
            onClick={() => {
              setPicking(!picking);
              if (!picking && candidates === null) void search('');
            }}
          >
            加入内容
          </button>
          <button
            type="button"
            className="button button-secondary button-compact"
            aria-expanded={editing}
            onClick={() => {
              setName(current.name);
              setVisibility(current.visibility);
              setEditing(!editing);
            }}
          >
            设置
          </button>
          <button type="button" className="button button-danger button-compact" disabled={busy} onClick={() => void handleDelete()}>
            删除书架
          </button>
        </div>
      ) : null}
    >
      <div className="organization-stack">
        <div className="organization-toolbar">
          <StatusBadge>{shelfVisibilityLabels[current.visibility]}</StatusBadge>
          <StatusBadge>{`${current.item_count} 项`}</StatusBadge>
        </div>
        {error ? <p className="form-error" role="alert">{error}</p> : null}

        {editing ? (
          <form className="organization-form" onSubmit={handleSave}>
            <input className="text-input" aria-label="书架名称" maxLength={maxOrganizationName} value={name} onChange={(event) => setName(event.target.value)} />
            <select className="select-input" aria-label="书架可见范围" value={visibility} onChange={(event) => setVisibility(event.target.value as ShelfVisibility)}>
              {Object.entries(shelfVisibilityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button type="submit" className="button button-primary" disabled={busy || !name.trim()}>保存</button>
          </form>
        ) : null}

        {picking ? (
          <section className="organization-section" aria-label="从本馆藏加入内容">
            <form className="organization-form" onSubmit={(event) => { event.preventDefault(); void search(query.trim()); }}>
              <input className="text-input" aria-label="查找本馆藏内容" placeholder="查找本馆藏内容" value={query} onChange={(event) => setQuery(event.target.value)} />
              <button type="submit" className="button button-secondary">查找</button>
            </form>
            {candidates === null ? (error ? null : <p className="muted-copy">正在载入内容…</p>) : available.length === 0 ? (
              <p className="muted-copy">没有可加入的内容。</p>
            ) : (
              <div className="organization-chips">
                {available.map((candidate) => (
                  <button
                    key={itemKey(candidate)}
                    type="button"
                    className="organization-chip"
                    aria-label={`加入 ${candidate.title}`}
                    disabled={busy}
                    onClick={() => void run(async () => {
                      await organizationApi.addShelfItem(collectionId, shelf.id, { type: candidate.type, id: candidate.id });
                    })}
                  >
                    + {candidate.title}
                  </button>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {!detail ? (error ? null : <p className="muted-copy">正在载入书架…</p>) : detail.items.length === 0 ? (
          <EmptyState title="书架还是空的" description={editable ? '点击“加入内容”，或在内容详情页把它加入此书架。' : '这个书架暂时没有内容。'} />
        ) : (
          <SummaryGrid
            items={detail.items}
            summaryOf={(entry) => entry.item}
            actions={editable ? ({ item }, index) => (
              <>
                <button type="button" className="button button-secondary button-compact" aria-label={`前移 ${item.title}`} disabled={busy || index === 0} onClick={() => move(index, -1)}>前移</button>
                <button type="button" className="button button-secondary button-compact" aria-label={`后移 ${item.title}`} disabled={busy || index === detail.items.length - 1} onClick={() => move(index, 1)}>后移</button>
                <button
                  type="button"
                  className="button button-secondary button-compact"
                  aria-label={`移出 ${item.title}`}
                  disabled={busy}
                  onClick={() => void run(() => organizationApi.removeShelfItem(collectionId, shelf.id, { type: item.type, id: item.id }))}
                >
                  移出
                </button>
              </>
            ) : undefined}
          />
        )}
      </div>
    </Panel>
  );
}
