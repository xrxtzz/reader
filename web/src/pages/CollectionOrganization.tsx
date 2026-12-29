import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { Library } from '../api/client';
import { organizationApi } from '../api/organization';
import type { Shelf, Tag, TagScope } from '../api/organization';
import { PageHeader, Panel } from '../components/ui';
import { maxOrganizationName, organizationError, organizationPath, ownsShelf, tagScopeLabels } from '../features/organization/organization';
import { ShelfDetailPanel } from '../features/organization/ShelfDetailPanel';
import { TagItemsPanel } from '../features/organization/TagItemsPanel';
import { useAuthStore } from '../store/auth';

export default function CollectionOrganization() {
  const { collectionId } = useParams<{ collectionId: string }>();
  return collectionId ? <CollectionOrganizationView key={collectionId} collectionId={collectionId} /> : null;
}

function CollectionOrganizationView({ collectionId }: { collectionId: string }) {
  const user = useAuthStore((state) => state.user);
  const [params, setParams] = useSearchParams();
  const [library, setLibrary] = useState<Library | null>(null);
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shelfName, setShelfName] = useState('');
  const [tagName, setTagName] = useState('');
  const [tagScope, setTagScope] = useState<TagScope>('personal');

  useEffect(() => {
    let active = true;
    Promise.all([api.getLibrary(collectionId), organizationApi.shelves(collectionId), organizationApi.tags(collectionId)]).then(
      ([nextLibrary, nextShelves, nextTags]) => {
        if (!active) return;
        setLibrary(nextLibrary);
        setShelves(nextShelves);
        setTags(nextTags);
      },
      (err: unknown) => { if (active) setError(organizationError(err, '读取书架和标签失败')); },
    );
    return () => { active = false; };
  }, [collectionId]);

  async function refresh() {
    const [nextShelves, nextTags] = await Promise.all([organizationApi.shelves(collectionId), organizationApi.tags(collectionId)]);
    setShelves(nextShelves);
    setTags(nextTags);
  }

  async function afterDelete() {
    setParams({}, { replace: true });
    await refresh();
  }

  async function create(action: () => Promise<void>) {
    setBusy(true);
    setActionError('');
    try {
      await action();
      await refresh();
    } catch (err) {
      setActionError(organizationError(err, '创建失败'));
    } finally {
      setBusy(false);
    }
  }

  function handleCreateShelf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void create(async () => {
      const shelf = await organizationApi.createShelf(collectionId, { name: shelfName.trim() });
      setShelfName('');
      setParams({ shelf: shelf.id });
    });
  }

  function handleCreateTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void create(async () => {
      const tag = await organizationApi.createTag(collectionId, tagName.trim(), tagScope);
      setTagName('');
      setParams({ tag: tag.id });
    });
  }

  const tagId = params.get('tag');
  const shelfId = params.get('shelf');
  const selectedTag = tagId ? tags.find((tag) => tag.id === tagId) : undefined;
  const selectedShelf = tagId ? undefined : shelfId ? shelves.find((shelf) => shelf.id === shelfId) : shelves[0];
  const missing = (tagId && !selectedTag) || (shelfId && !selectedShelf);

  return (
    <div className="page-stack">
      <PageHeader
        title={library ? `${library.name} · 书架与标签` : '书架与标签'}
        actions={<Link className="button button-secondary" to={`/libraries/${collectionId}`}>返回馆藏</Link>}
      />

      {error ? <p className="form-error" role="alert">{error}</p> : !library ? (
        <p className="muted-copy">正在载入书架和标签…</p>
      ) : (
        <div className="editorial-layout">
          <div className="editorial-main">
            {actionError ? <p className="form-error" role="alert">{actionError}</p> : null}
            {selectedTag ? <TagItemsPanel key={selectedTag.id} tag={selectedTag} onDeleted={afterDelete} /> : null}
            {selectedShelf ? (
              <ShelfDetailPanel key={selectedShelf.id} library={library} shelf={selectedShelf} onChanged={refresh} onDeleted={afterDelete} />
            ) : null}
            {!selectedTag && !selectedShelf ? (
              <Panel>
                <p className="muted-copy">{missing && !busy ? '这个书架或标签不存在，或不属于当前馆藏。' : '新建一个书架，或选择一个标签来浏览内容。'}</p>
              </Panel>
            ) : null}
          </div>

          <aside className="editorial-rail">
            <Panel title="书架">
              <div className="organization-section">
                {shelves.length === 0 ? <p className="muted-copy">本馆藏还没有书架。</p> : (
                  <div className="stack-list">
                    {shelves.map((shelf) => (
                      <Link
                        key={shelf.id}
                        className={`list-row interactive-row${selectedShelf?.id === shelf.id ? ' is-selected' : ''}`}
                        aria-current={selectedShelf?.id === shelf.id ? 'true' : undefined}
                        to={organizationPath(collectionId, { shelf: shelf.id })}
                      >
                        <div>
                          <h3>{shelf.name}</h3>
                          <p>{`${shelf.item_count} 项`}{ownsShelf(shelf, user) ? '' : ' · 其他成员的书架'}</p>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
                <form className="organization-form" onSubmit={handleCreateShelf}>
                  <input className="text-input" aria-label="新书架名称" placeholder="新书架名称" maxLength={maxOrganizationName} value={shelfName} onChange={(event) => setShelfName(event.target.value)} />
                  <button type="submit" className="button button-primary" disabled={busy || !shelfName.trim()}>新建书架</button>
                </form>
              </div>
            </Panel>

            <Panel title="标签">
              <div className="organization-section">
                {tags.length === 0 ? <p className="muted-copy">本馆藏还没有标签。</p> : (['personal', 'collection_shared'] as const).map((scope) => {
                  const group = tags.filter((tag) => tag.scope === scope);
                  return group.length === 0 ? null : (
                    <section key={scope} className="organization-section" aria-label={tagScopeLabels[scope]}>
                      <h4 className="organization-heading">{tagScopeLabels[scope]}</h4>
                      <div className="organization-chips">
                        {group.map((tag) => (
                          <Link key={tag.id} className={`organization-chip${tag.id === tagId ? ' is-selected' : ''}`} to={organizationPath(collectionId, { tag: tag.id })}>
                            {tag.name}
                          </Link>
                        ))}
                      </div>
                    </section>
                  );
                })}
                <form className="organization-form" onSubmit={handleCreateTag}>
                  <input className="text-input" aria-label="新标签名称" placeholder="新标签名称" maxLength={maxOrganizationName} value={tagName} onChange={(event) => setTagName(event.target.value)} />
                  {user?.role === 'admin' ? (
                    <select className="select-input" aria-label="标签范围" value={tagScope} onChange={(event) => setTagScope(event.target.value as TagScope)}>
                      {Object.entries(tagScopeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  ) : null}
                  <button type="submit" className="button button-primary" disabled={busy || !tagName.trim()}>新建标签</button>
                </form>
              </div>
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
