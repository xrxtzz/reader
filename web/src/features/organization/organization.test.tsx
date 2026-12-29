import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../../api/client';
import type { Library } from '../../api/client';
import { organizationApi } from '../../api/organization';
import type { ContentSummary, Shelf, ShelfDetail, Tag } from '../../api/organization';
import CollectionOrganization from '../../pages/CollectionOrganization';
import Organization from '../../pages/Organization';
import { useAuthStore } from '../../store/auth';
import { ContentOrganizationPanel } from './ContentOrganizationPanel';

const initialAuthState = useAuthStore.getState();
const now = '2026-12-29T00:00:00Z';

function library(id: string, name: string): Library {
  return {
    id, name, type: 'book', visibility: 'public', scan_mode: 'manual', writable: true, import_policy: 'copy',
    metadata_auto_fetch: false, metadata_provider_order: [], image_provider_order: [], metadata_apply_policy: 'fill_missing', created_at: now,
  };
}

function shelf(id: string, name: string, collection_id = 'c1', owner_user_id = 'u1'): Shelf {
  return { id, name, collection_id, owner_user_id, visibility: 'private', item_count: 2, created_at: now, updated_at: now };
}

function tag(id: string, name: string, collection_id = 'c1', scope: Tag['scope'] = 'personal'): Tag {
  return { id, name, collection_id, scope, owner_user_id: scope === 'personal' ? 'u1' : undefined, created_at: now, updated_at: now };
}

function summary(id: string, title: string): ContentSummary {
  return { id, title, collection_id: 'c1', type: 'book', format: 'epub', primary_text: 'Author', added_at: now, updated_at: now };
}

function detail(s: Shelf, items: ContentSummary[]): ShelfDetail {
  return { shelf: s, items: items.map((item, index) => ({ shelf_id: s.id, item, position: index + 1, added_at: now })) };
}

function renderAt(path: string, element?: ReactNode) {
  render(
    <MemoryRouter initialEntries={[path]}>
      {element ?? (
        <Routes>
          <Route path="/organization" element={<Organization />} />
          <Route path="/organization/:collectionId" element={<CollectionOrganization />} />
        </Routes>
      )}
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useAuthStore.setState({ ...initialAuthState, isAuthenticated: true, isReady: true, user: { id: 'u1', username: 'reader', role: 'user', created_at: now } });
});

afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.setState(initialAuthState);
});

describe('ContentOrganizationPanel', () => {
  it('organizes content only with shelves and tags from its collection', async () => {
    const item = vi.spyOn(organizationApi, 'item').mockResolvedValue({ shelves: [], tags: [{ id: 't2', collection_id: 'c1', scope: 'collection_shared', name: '馆方推荐' }] });
    const shelves = vi.spyOn(organizationApi, 'shelves').mockResolvedValue([shelf('s1', '周末'), shelf('s9', '别人的', 'c1', 'u2')]);
    const tags = vi.spyOn(organizationApi, 'tags').mockResolvedValue([tag('t1', '科幻'), tag('t2', '馆方推荐', 'c1', 'collection_shared')]);
    const add = vi.spyOn(organizationApi, 'addShelfItem').mockResolvedValue({ status: 'ok' });
    const createTag = vi.spyOn(organizationApi, 'createTag').mockResolvedValue(tag('t3', '新标签'));
    const assign = vi.spyOn(organizationApi, 'assignTag').mockResolvedValue({ tag_id: 't3' });

    renderAt('/', <ContentOrganizationPanel collectionId="c1" type="manga" id="m1" />);

    fireEvent.click(await screen.findByRole('button', { name: '周末' }));
    await waitFor(() => expect(add).toHaveBeenCalledWith('c1', 's1', { type: 'manga', id: 'm1' }));
    expect(item).toHaveBeenCalledWith('c1', { type: 'manga', id: 'm1' });
    expect(shelves).toHaveBeenCalledWith('c1');
    expect(tags).toHaveBeenCalledWith('c1');
    expect(screen.queryByText('别人的')).not.toBeInTheDocument();

    await waitFor(() => expect(screen.getByRole('button', { name: '周末' })).toBeEnabled());
    const sharedChip = screen.getByRole('link', { name: /馆方推荐/ });
    expect(sharedChip).toHaveAttribute('href', '/organization/c1?tag=t2');

    fireEvent.change(screen.getByLabelText('新个人标签'), { target: { value: '新标签' } });
    fireEvent.click(screen.getByRole('button', { name: '添加标签' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('c1', { type: 'manga', id: 'm1' }, 't3'));
    expect(createTag).toHaveBeenCalledWith('c1', '新标签', 'personal');
  });

  it('shows a load failure with retry', async () => {
    const item = vi.spyOn(organizationApi, 'item').mockRejectedValueOnce(new ApiError('boom', 500)).mockResolvedValue({ shelves: [], tags: [] });
    vi.spyOn(organizationApi, 'shelves').mockResolvedValue([]);
    vi.spyOn(organizationApi, 'tags').mockResolvedValue([]);

    renderAt('/', <ContentOrganizationPanel collectionId="c1" type="book" id="b1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('读取书架和标签失败');
    expect(screen.queryByText('本馆藏还没有你的书架。')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('本馆藏还没有你的书架。')).toBeInTheDocument();
    expect(item).toHaveBeenCalledTimes(2);
  });
});

describe('Organization overview', () => {
  it('aggregates shelves and tags grouped by collection without write forms', async () => {
    vi.spyOn(api, 'getLibraries').mockResolvedValue([library('c1', '小说'), library('c2', '论文集')]);
    vi.spyOn(organizationApi, 'allShelves').mockResolvedValue([shelf('s1', '待读'), shelf('s2', '在研', 'c2')]);
    vi.spyOn(organizationApi, 'allTags').mockResolvedValue([tag('t1', '必读', 'c2')]);
    vi.spyOn(organizationApi, 'migration').mockResolvedValue({ shelves: [], tags: [] });

    renderAt('/organization');

    expect(await screen.findByRole('link', { name: /待读/ })).toHaveAttribute('href', '/organization/c1?shelf=s1');
    expect(within(screen.getByRole('region', { name: '论文集 的标签' })).getByRole('link', { name: /必读/ })).toHaveTextContent('论文集');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('assigns a pending shelf to an explicitly chosen collection', async () => {
    vi.spyOn(api, 'getLibraries').mockResolvedValue([library('c1', '小说')]);
    vi.spyOn(organizationApi, 'allShelves').mockResolvedValue([]);
    vi.spyOn(organizationApi, 'allTags').mockResolvedValue([]);
    vi.spyOn(organizationApi, 'migration')
      .mockResolvedValueOnce({ shelves: [{ id: 'old', name: '旧书架', status: 'needs_owner_choice' }], tags: [] })
      .mockResolvedValue({ shelves: [], tags: [] });
    const resolve = vi.spyOn(organizationApi, 'resolveMigration').mockResolvedValue({});

    renderAt('/organization');
    const submit = await screen.findByRole('button', { name: '归入馆藏' });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText('书架 旧书架 的目标馆藏'), { target: { value: 'c1' } });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByText('旧书架')).not.toBeInTheDocument());
    expect(resolve).toHaveBeenCalledWith('shelves', 'old', 'c1');
  });
});

describe('CollectionOrganization', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getLibrary').mockResolvedValue(library('c1', '小说'));
  });

  it('shows shelf summaries and reorders them without per-item requests', async () => {
    const s1 = shelf('s1', '待读');
    const a = summary('b1', 'Alpha');
    const b = summary('b2', 'Beta');
    vi.spyOn(organizationApi, 'shelves').mockResolvedValue([s1]);
    vi.spyOn(organizationApi, 'tags').mockResolvedValue([]);
    vi.spyOn(organizationApi, 'shelf').mockResolvedValue(detail(s1, [a, b]));
    const reorder = vi.spyOn(organizationApi, 'reorderShelf').mockResolvedValue(detail(s1, [b, a]));
    const getBook = vi.spyOn(api, 'getBook');

    renderAt('/organization/c1?shelf=s1');
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '后移 Alpha' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '前移 Beta' })).toBeDisabled());
    expect(reorder).toHaveBeenCalledWith('c1', 's1', [{ type: 'book', id: 'b2' }, { type: 'book', id: 'b1' }]);
    expect(getBook).not.toHaveBeenCalled();
  });

  it('offers only content of the same collection when adding to a shelf', async () => {
    const s1 = shelf('s1', '待读');
    vi.spyOn(organizationApi, 'shelves').mockResolvedValue([s1]);
    vi.spyOn(organizationApi, 'tags').mockResolvedValue([]);
    vi.spyOn(organizationApi, 'shelf').mockResolvedValue(detail(s1, []));
    const base = { format: 'epub', file_size: 1, added_at: now };
    const getBooks = vi.spyOn(api, 'getBooks').mockResolvedValue({
      data: [{ ...base, id: 'b1', library_id: 'c1', title: 'Mine' }, { ...base, id: 'b9', library_id: 'c2', title: 'Other' }],
      total: 2, page: 1, limit: 20,
    });
    const add = vi.spyOn(organizationApi, 'addShelfItem').mockResolvedValue({ status: 'ok' });

    renderAt('/organization/c1');
    fireEvent.click(await screen.findByRole('button', { name: '加入内容' }));
    fireEvent.click(await screen.findByRole('button', { name: '加入 Mine' }));
    expect(getBooks).toHaveBeenCalledWith(expect.objectContaining({ library: 'c1' }));
    expect(screen.queryByRole('button', { name: '加入 Other' })).not.toBeInTheDocument();
    await waitFor(() => expect(add).toHaveBeenCalledWith('c1', 's1', { type: 'book', id: 'b1' }));
  });

  it('browses tag items and hides delete for shared tags from readers', async () => {
    vi.spyOn(organizationApi, 'shelves').mockResolvedValue([]);
    vi.spyOn(organizationApi, 'tags').mockResolvedValue([tag('t1', '推荐', 'c1', 'collection_shared')]);
    vi.spyOn(organizationApi, 'tagItems').mockResolvedValue({ data: [summary('b1', 'Alpha')], page: { page: 1, limit: 48, total: 1, has_more: false } });

    renderAt('/organization/c1?tag=t1');
    expect((await screen.findByRole('heading', { name: 'Alpha' })).closest('a')).toHaveAttribute('href', '/books/b1');
    expect(screen.queryByRole('button', { name: '删除标签' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('标签范围')).not.toBeInTheDocument();
  });
});
