import { request, requestV2 } from './client';
import type { ReadingContentType } from './client';

export type CatalogItemType = ReadingContentType;
export type ShelfVisibility = 'private' | 'collection_members';
export type TagScope = 'personal' | 'collection_shared';

export interface CatalogItemRef {
  type: CatalogItemType;
  id: string;
}

export interface Shelf {
  id: string;
  collection_id: string;
  owner_user_id: string;
  name: string;
  description?: string;
  visibility: ShelfVisibility;
  item_count: number;
  created_at: string;
  updated_at: string;
}

export interface Tag {
  id: string;
  collection_id: string;
  scope: TagScope;
  owner_user_id?: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export type TagRef = Pick<Tag, 'id' | 'collection_id' | 'scope' | 'name'>;
export type ShelfRef = Pick<Shelf, 'id' | 'collection_id' | 'owner_user_id' | 'name'>;

export interface OrganizationSummary {
  tags: TagRef[];
  shelves: ShelfRef[];
}

export interface ContentSummary {
  id: string;
  collection_id: string;
  type: CatalogItemType;
  title: string;
  cover_url?: string;
  primary_text?: string;
  secondary_text?: string;
  added_at: string;
  updated_at: string;
  organization?: OrganizationSummary;
  format?: string;
  author?: string;
  artist?: string;
  chapter_count?: number;
  year?: number;
  venue?: string;
}

export interface ShelfItemSummary {
  shelf_id: string;
  item: ContentSummary;
  position: number;
  added_at: string;
}

export interface ShelfDetail {
  shelf: Shelf;
  items: ShelfItemSummary[];
}

export interface ListResponse<T> {
  data: T[];
  page: { page: number; limit: number; total: number; has_more: boolean };
}

export interface PendingOrganization {
  id: string;
  name: string;
  status: 'needs_owner_choice' | 'access_conflict' | 'needs_scope_choice';
  library_id?: string;
}

export interface OrganizationMigration {
  shelves: PendingOrganization[];
  tags: PendingOrganization[];
  orphans?: Array<{ kind: 'shelf' | 'tag'; legacy_id: string; content_type: string; content_id: string }>;
}

const collection = (collectionId: string) => `/collections/${encodeURIComponent(collectionId)}`;
const itemPath = (collectionId: string, item: CatalogItemRef) =>
  `${collection(collectionId)}/items/${item.type}/${encodeURIComponent(item.id)}`;
const shelfPath = (collectionId: string, shelfId: string) => `${collection(collectionId)}/shelves/${encodeURIComponent(shelfId)}`;
const tagPath = (collectionId: string, tagId: string) => `${collection(collectionId)}/tags/${encodeURIComponent(tagId)}`;

function write<T>(method: 'POST' | 'PUT', path: string, body: unknown) {
  return requestV2<T>(path, { method, body: JSON.stringify(body) });
}

function remove(path: string) {
  return requestV2<void>(path, { method: 'DELETE' });
}

async function listAll<T>(path: string): Promise<T[]> {
  const result: T[] = [];
  for (let page = 1; ; page += 1) {
    const response = await requestV2<ListResponse<T>>(`${path}?page=${page}&limit=100`);
    result.push(...response.data);
    if (!response.page.has_more) {
      return result;
    }
  }
}

export const organizationApi = {
  allShelves: () => listAll<Shelf>('/organization/shelves'),
  allTags: () => listAll<Tag>('/organization/tags'),

  shelves: (collectionId: string) => listAll<Shelf>(`${collection(collectionId)}/shelves`),
  shelf: (collectionId: string, shelfId: string) => requestV2<ShelfDetail>(shelfPath(collectionId, shelfId)),
  createShelf: (collectionId: string, data: { name: string; description?: string; visibility?: ShelfVisibility }) =>
    write<Shelf>('POST', `${collection(collectionId)}/shelves`, data),
  updateShelf: (collectionId: string, shelfId: string, data: { name?: string; description?: string; visibility?: ShelfVisibility }) =>
    write<Shelf>('PUT', shelfPath(collectionId, shelfId), data),
  deleteShelf: (collectionId: string, shelfId: string) => remove(shelfPath(collectionId, shelfId)),
  addShelfItem: (collectionId: string, shelfId: string, item: CatalogItemRef) =>
    write<{ status: string }>('POST', `${shelfPath(collectionId, shelfId)}/items`, { item }),
  removeShelfItem: (collectionId: string, shelfId: string, item: CatalogItemRef) =>
    remove(`${shelfPath(collectionId, shelfId)}/items/${item.type}/${encodeURIComponent(item.id)}`),
  reorderShelf: (collectionId: string, shelfId: string, items: CatalogItemRef[]) =>
    write<ShelfDetail>('PUT', `${shelfPath(collectionId, shelfId)}/order`, { ordered_items: items }),

  tags: (collectionId: string) => listAll<Tag>(`${collection(collectionId)}/tags`),
  createTag: (collectionId: string, name: string, scope: TagScope = 'personal') =>
    write<Tag>('POST', `${collection(collectionId)}/tags`, { name, scope }),
  deleteTag: (collectionId: string, tagId: string) => remove(tagPath(collectionId, tagId)),
  tagItems: (collectionId: string, tagId: string, page = 1) =>
    requestV2<ListResponse<ContentSummary>>(`${tagPath(collectionId, tagId)}/items?page=${page}&limit=48`),
  assignTag: (collectionId: string, item: CatalogItemRef, tagId: string) =>
    write<{ tag_id: string }>('POST', `${itemPath(collectionId, item)}/tags`, { tag_id: tagId }),
  unassignTag: (collectionId: string, item: CatalogItemRef, tagId: string) =>
    remove(`${itemPath(collectionId, item)}/tags/${encodeURIComponent(tagId)}`),
  item: (collectionId: string, item: CatalogItemRef) => requestV2<OrganizationSummary>(`${itemPath(collectionId, item)}/organization`),

  migration: () => request<OrganizationMigration>('/organization/migration'),
  resolveMigration: (kind: 'shelves' | 'tags', id: string, collectionId: string) =>
    request<unknown>(`/organization/migration/${kind}/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({ library_id: collectionId }),
    }),
  discardMigration: (kind: 'shelves' | 'tags', id: string) =>
    request<void>(`/organization/migration/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
