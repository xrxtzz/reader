import { ApiError } from '../../api/client';
import type { CatalogItemRef, ContentSummary, Shelf, ShelfVisibility, Tag, TagScope } from '../../api/organization';

export const maxOrganizationName = 120;

export const shelfVisibilityLabels: Record<ShelfVisibility, string> = {
  private: '仅自己可见',
  collection_members: '馆藏成员可见',
};

export const tagScopeLabels: Record<TagScope, string> = {
  personal: '个人标签',
  collection_shared: '共享标签',
};

export function organizationPath(collectionId: string, target?: { shelf?: string; tag?: string }) {
  const base = `/organization/${encodeURIComponent(collectionId)}`;
  if (target?.shelf) return `${base}?shelf=${encodeURIComponent(target.shelf)}`;
  if (target?.tag) return `${base}?tag=${encodeURIComponent(target.tag)}`;
  return base;
}

export function detailPath(item: CatalogItemRef) {
  const prefix = { book: 'books', manga: 'manga', paper: 'papers' }[item.type];
  return `/${prefix}/${item.id}`;
}

type Viewer = { id: string; role: 'admin' | 'user' } | null | undefined;

export function ownsShelf(shelf: Pick<Shelf, 'owner_user_id'>, user: Viewer) {
  return Boolean(user && shelf.owner_user_id === user.id);
}

export function canManageTag(tag: Pick<Tag, 'scope' | 'owner_user_id'>, user: Viewer) {
  if (!user) return false;
  if (tag.scope === 'collection_shared') return user.role === 'admin';
  // TagRef omits owner_user_id, and the server only returns the caller's own personal tags.
  return tag.owner_user_id === undefined || tag.owner_user_id === user.id;
}

export function organizationError(err: unknown, fallback: string) {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return `输入无效，名称需为 1 到 ${maxOrganizationName} 个字符。`;
      case 403:
        return '没有权限执行此操作。';
      case 404:
        return '内容不存在或已被删除。';
      case 409:
        return '同名标签已存在，或内容已在该书架中。';
      case 422:
        return '书架和标签只能关联同一馆藏的内容，请刷新后重试。';
    }
    return fallback;
  }
  return err instanceof Error && err.message ? `${fallback}：${err.message}` : fallback;
}

export function summaryMeta(item: ContentSummary) {
  if (item.type === 'book') return (item.format || '书籍').toUpperCase();
  if (item.type === 'manga') return item.chapter_count != null ? `${item.chapter_count} 章` : '漫画';
  return [item.year, item.venue].filter(Boolean).join(' · ') || '论文';
}

export function itemKey(item: CatalogItemRef) {
  return `${item.type}:${item.id}`;
}
