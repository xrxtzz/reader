import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { organizationApi } from '../../api/organization';
import type { CatalogItemType, OrganizationSummary, Shelf, Tag } from '../../api/organization';
import { Panel } from '../../components/ui';
import { useAuthStore } from '../../store/auth';
import { canManageTag, maxOrganizationName, organizationError, organizationPath, ownsShelf, tagScopeLabels } from './organization';

interface PanelState {
  item: OrganizationSummary;
  shelves: Shelf[];
  tags: Tag[];
}

async function loadPanel(collectionId: string, type: CatalogItemType, id: string): Promise<PanelState> {
  const [item, shelves, tags] = await Promise.all([
    organizationApi.item(collectionId, { type, id }),
    organizationApi.shelves(collectionId),
    organizationApi.tags(collectionId),
  ]);
  return { item, shelves, tags };
}

export function ContentOrganizationPanel({ collectionId, type, id }: { collectionId: string; type: CatalogItemType; id: string }) {
  const user = useAuthStore((state) => state.user);
  const [state, setState] = useState<PanelState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shelfName, setShelfName] = useState('');
  const [tagName, setTagName] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    loadPanel(collectionId, type, id).then(
      (next) => {
        if (!active) return;
        setState(next);
        setError('');
      },
      (err: unknown) => {
        if (!active) return;
        setState(null);
        setError(organizationError(err, '读取书架和标签失败'));
      },
    );
    return () => {
      active = false;
    };
  }, [collectionId, type, id, attempt]);

  async function mutate(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    let failure = '';
    try {
      await action();
    } catch (err) {
      failure = organizationError(err, '保存失败');
    }
    // Reload even after a failure: a create may have succeeded before the attach failed.
    try {
      setState(await loadPanel(collectionId, type, id));
    } catch (err) {
      failure ||= organizationError(err, '读取书架和标签失败');
    }
    setError(failure);
    setBusy(false);
  }

  const item = { type, id };

  function handleCreateShelf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = shelfName.trim();
    if (!name) return;
    void mutate(async () => {
      const shelf = await organizationApi.createShelf(collectionId, { name });
      setShelfName('');
      await organizationApi.addShelfItem(collectionId, shelf.id, item);
    });
  }

  function handleCreateTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = tagName.trim();
    if (!name) return;
    void mutate(async () => {
      const tag = await organizationApi.createTag(collectionId, name, 'personal');
      setTagName('');
      await organizationApi.assignTag(collectionId, item, tag.id);
    });
  }

  const shelves = state?.shelves.filter((shelf) => ownsShelf(shelf, user) || state.item.shelves.some((entry) => entry.id === shelf.id)) ?? [];
  const tags = state?.tags.filter((tag) => canManageTag(tag, user) || state.item.tags.some((entry) => entry.id === tag.id)) ?? [];

  return (
    <Panel
      title="书架与标签"
      action={<Link className="button button-secondary button-compact" to={organizationPath(collectionId)}>管理本馆藏</Link>}
    >
      <div className="organization-stack">
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {!state && error ? (
          <div>
            <button type="button" className="button button-secondary button-compact" onClick={() => { setError(''); setAttempt((n) => n + 1); }}>
              重试
            </button>
          </div>
        ) : null}
        {!state && !error ? <p className="muted-copy">正在载入书架和标签…</p> : null}
        {state ? (
          <>
            <section className="organization-section" aria-label="加入书架">
              <h4 className="organization-heading">书架</h4>
              {shelves.length === 0 ? <p className="muted-copy">本馆藏还没有你的书架。</p> : (
                <div className="organization-chips">
                  {shelves.map((shelf) => {
                    const selected = state.item.shelves.some((entry) => entry.id === shelf.id);
                    if (!ownsShelf(shelf, user)) {
                      return (
                        <Link key={shelf.id} className="organization-chip is-selected" to={organizationPath(collectionId, { shelf: shelf.id })}>
                          {shelf.name}
                        </Link>
                      );
                    }
                    return (
                      <button
                        key={shelf.id}
                        type="button"
                        aria-pressed={selected}
                        className={`organization-chip${selected ? ' is-selected' : ''}`}
                        disabled={busy}
                        onClick={() => void mutate(() => selected
                          ? organizationApi.removeShelfItem(collectionId, shelf.id, item)
                          : organizationApi.addShelfItem(collectionId, shelf.id, item))}
                      >
                        {shelf.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <form className="organization-form" onSubmit={handleCreateShelf}>
                <input className="text-input" aria-label="新书架名称" placeholder="新书架名称" maxLength={maxOrganizationName} value={shelfName} onChange={(event) => setShelfName(event.target.value)} />
                <button type="submit" className="button button-secondary" disabled={busy || !shelfName.trim()}>创建并加入</button>
              </form>
            </section>

            <section className="organization-section" aria-label="内容标签">
              <h4 className="organization-heading">标签</h4>
              {tags.length === 0 ? <p className="muted-copy">本馆藏还没有可用标签。</p> : (
                <div className="organization-chips">
                  {tags.map((tag) => {
                    const selected = state.item.tags.some((entry) => entry.id === tag.id);
                    const label = (
                      <>
                        {tag.name}
                        {tag.scope === 'collection_shared' ? <span>{tagScopeLabels[tag.scope]}</span> : null}
                      </>
                    );
                    if (!canManageTag(tag, user)) {
                      return (
                        <Link key={tag.id} className="organization-chip is-selected" to={organizationPath(collectionId, { tag: tag.id })}>
                          {label}
                        </Link>
                      );
                    }
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        aria-pressed={selected}
                        className={`organization-chip${selected ? ' is-selected' : ''}`}
                        disabled={busy}
                        onClick={() => void mutate(() => selected
                          ? organizationApi.unassignTag(collectionId, item, tag.id)
                          : organizationApi.assignTag(collectionId, item, tag.id))}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
              <form className="organization-form" onSubmit={handleCreateTag}>
                <input className="text-input" aria-label="新个人标签" placeholder="新个人标签" maxLength={maxOrganizationName} value={tagName} onChange={(event) => setTagName(event.target.value)} />
                <button type="submit" className="button button-secondary" disabled={busy || !tagName.trim()}>添加标签</button>
              </form>
            </section>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
