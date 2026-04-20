const BASE = '/api/v1';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = localStorage.getItem('access_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE}${path}`, { ...options, headers });

  if (res.status === 401) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      headers['Authorization'] = `Bearer ${localStorage.getItem('access_token')}`;
      const retry = await fetch(`${BASE}${path}`, { ...options, headers });
      if (!retry.ok) throw new Error(`API error: ${retry.status}`);
      return retry.json();
    }
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    window.location.href = '/login';
    throw new Error('Unauthorized');
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `API error: ${res.status}`);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

async function tryRefresh(): Promise<boolean> {
  const refreshToken = localStorage.getItem('refresh_token');
  if (!refreshToken) return false;

  try {
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    localStorage.setItem('access_token', data.access_token);
    localStorage.setItem('refresh_token', data.refresh_token);
    return true;
  } catch {
    return false;
  }
}

export const api = {
  // Auth
  login: (username: string, password: string) =>
    request<{ access_token: string; refresh_token: string; expires_in: number }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  // Libraries
  getLibraries: () => request<Library[]>('/libraries'),
  getLibrarySources: () => request<LibrarySource[]>('/libraries/sources'),
  getLibraryDirectories: (path: string) =>
    request<LibraryDirectoryListing>(`/libraries/directories?path=${encodeURIComponent(path)}`),
  createLibrary: (data: { name: string; type: string; path: string; writable?: boolean; import_policy?: ImportPolicy }) =>
    request<Library>('/libraries', { method: 'POST', body: JSON.stringify(data) }),
  scanLibrary: (id: string) =>
    request<{ status: string; job_id: string; resource_id: string }>(`/libraries/${id}/scan`, { method: 'POST' }),

  // Books
  getBooks: (params?: {
    library?: string;
    page?: number;
    limit?: number;
    search?: string;
    format?: string;
    author?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.library) qs.set('library', params.library);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.format?.trim()) qs.set('format', params.format.trim());
    if (params?.author?.trim()) qs.set('author', params.author.trim());
    return request<PaginatedResponse<Book>>(`/books?${qs}`);
  },
  getBook: (id: string) => request<Book>(`/books/${id}`),

  // Manga
  getMangaList: (params?: { library?: string; search?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.library) qs.set('library', params.library);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.status?.trim()) qs.set('status', params.status.trim());
    return request<MangaSeries[]>(`/manga?${qs}`);
  },
  getManga: (id: string) => request<{ series: MangaSeries; chapters: MangaChapter[] }>(`/manga/${id}`),
  getMangaPages: (seriesId: string, chapterId: string) =>
    request<{ page_count: number; pages: string[] }>(`/manga/${seriesId}/chapters/${chapterId}/pages`),

  // Papers
  getPapers: (params?: { library?: string; search?: string; year?: number }) => {
    const qs = new URLSearchParams();
    if (params?.library) qs.set('library', params.library);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.year != null && !Number.isNaN(params.year)) qs.set('year', String(params.year));
    return request<Paper[]>(`/papers?${qs}`);
  },
  getPaper: (id: string) => request<Paper>(`/papers/${id}`),

  // Metadata
  updateBook: (id: string, data: Partial<Book>) =>
    request<Book>(`/books/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  updateManga: (id: string, data: Partial<MangaSeries>) =>
    request<MangaSeries>(`/manga/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  updatePaper: (id: string, data: Partial<Paper>) =>
    request<Paper>(`/papers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  refreshBookMetadata: (id: string) =>
    request<{ source: string; title: string }>(`/books/${id}/metadata/refresh`, { method: 'POST' }),
  refreshMangaMetadata: (id: string) =>
    request<{ source: string; title: string }>(`/manga/${id}/metadata/refresh`, { method: 'POST' }),
  refreshPaperMetadata: (id: string) =>
    request<{ source: string; title: string }>(`/papers/${id}/metadata/refresh`, { method: 'POST' }),

  // Progress
  getProgress: (contentType: string, contentId: string) =>
    request<ReadingProgress>(`/progress/${contentType}/${contentId}`),
  updateProgress: (contentType: string, contentId: string, data: { progress: number; position: string; is_finished: boolean }) =>
    request(`/progress/${contentType}/${contentId}`, { method: 'PUT', body: JSON.stringify(data) }),
  getBatchProgress: (contentType: string, ids: string[]) =>
    request<Record<string, ReadingProgress>>(`/progress/batch/${contentType}?ids=${ids.join(',')}`),

  // Search
  search: (params: { q: string; type?: string; limit?: number; page?: number }) => {
    const qs = new URLSearchParams();
    qs.set('q', params.q);
    if (params.type) qs.set('type', params.type);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.page) qs.set('page', String(params.page));
    return request<{ query: string; results: { id: string; type: 'book' | 'manga' | 'paper'; score: number }[]; total: number }>(`/search?${qs}`);
  },

  // Auth (additional)
  getMe: () => request<User>('/auth/me'),

  // Libraries (complete)
  getLibrary: (id: string) => request<Library>(`/libraries/${id}`),
  updateLibrary: (id: string, data: Partial<Library>) =>
    request<Library>(`/libraries/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteLibrary: (id: string) =>
    request<void>(`/libraries/${id}`, { method: 'DELETE' }),

  // Users
  getUsers: () => request<User[]>('/users'),
  createUser: (data: { username: string; password: string; email?: string; role?: string }) =>
    request<User>('/users', { method: 'POST', body: JSON.stringify(data) }),
  getUser: (id: string) => request<User>(`/users/${id}`),
  updateUser: (id: string, data: Partial<User>) =>
    request<User>(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteUser: (id: string) =>
    request<void>(`/users/${id}`, { method: 'DELETE' }),

  // Tags
  getTags: () => request<Tag[]>('/tags'),
  createTag: (name: string) =>
    request<Tag>('/tags', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteTag: (id: string) =>
    request<void>(`/tags/${id}`, { method: 'DELETE' }),
  getContentTags: (contentType: string, contentId: string) =>
    request<Tag[]>(`/tags/${contentType}/${contentId}`),
  tagContent: (contentType: string, contentId: string, tagId: string) =>
    request<void>(`/tags/${contentType}/${contentId}`, { method: 'POST', body: JSON.stringify({ tag_id: tagId }) }),
  untagContent: (contentType: string, contentId: string, tagId: string) =>
    request<void>(`/tags/${contentType}/${contentId}/${tagId}`, { method: 'DELETE' }),

  // Shelves
  getShelves: () => request<Shelf[]>('/shelves'),
  createShelf: (data: { name: string; description?: string; is_public?: boolean }) =>
    request<Shelf>('/shelves', { method: 'POST', body: JSON.stringify(data) }),
  getShelf: (id: string) => request<ShelfDetail>(`/shelves/${id}`),
  updateShelf: (id: string, data: Partial<Shelf>) =>
    request<Shelf>(`/shelves/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteShelf: (id: string) =>
    request<void>(`/shelves/${id}`, { method: 'DELETE' }),
  addShelfItem: (shelfId: string, contentType: string, contentId: string) =>
    request<void>(`/shelves/${shelfId}/items`, { method: 'POST', body: JSON.stringify({ content_type: contentType, content_id: contentId }) }),
  removeShelfItem: (shelfId: string, contentType: string, contentId: string) =>
    request<void>(`/shelves/${shelfId}/items/${contentType}/${contentId}`, { method: 'DELETE' }),

  // Bookmarks
  getBookmarks: (contentType: string, contentId: string) =>
    request<Bookmark[]>(`/bookmarks/${contentType}/${contentId}`),
  createBookmark: (contentType: string, contentId: string, data: { position: string; note?: string }) =>
    request<Bookmark>(`/bookmarks/${contentType}/${contentId}`, { method: 'POST', body: JSON.stringify(data) }),
  deleteBookmark: (id: string) =>
    request<void>(`/bookmarks/${id}`, { method: 'DELETE' }),

  // Citations
  getPaperCitations: (paperId: string) =>
    request<PaperCitation[]>(`/papers/${paperId}/citations`),
};

// Types
export interface Library {
  id: string;
  name: string;
  type: 'book' | 'manga' | 'paper';
  path: string;
  scan_mode: string;
  writable: boolean;
  import_policy: ImportPolicy;
  created_at: string;
}

export type ImportPolicy = 'reference' | 'copy' | 'move' | 'hardlink';

export interface LibrarySource {
  path: string;
  exists: boolean;
}

export interface LibraryDirectoryListing {
  path: string;
  directories: {
    name: string;
    path: string;
  }[];
}

export interface Book {
  id: string;
  library_id: string;
  title: string;
  author?: string;
  publisher?: string;
  isbn?: string;
  description?: string;
  format: string;
  file_size: number;
  cover_url?: string;
  page_count?: number;
  added_at: string;
  metadata_source?: string;
}

export interface MangaSeries {
  id: string;
  title: string;
  title_original?: string;
  author?: string;
  artist?: string;
  description?: string;
  status?: string;
  cover_url?: string;
  chapter_count: number;
  metadata_source?: string;
}

export interface MangaChapter {
  id: string;
  series_id: string;
  title?: string;
  chapter_number: number;
  volume_number?: number;
  source_type: string;
  page_count: number;
}

export interface Paper {
  id: string;
  title: string;
  abstract?: string;
  doi?: string;
  arxiv_id?: string;
  year?: number;
  venue?: string;
  cover_url?: string;
  authors?: { name: string; affiliation?: string }[];
  metadata_source?: string;
}

export interface ReadingProgress {
  progress: number;
  position?: string;
  is_finished: boolean;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

export interface User {
  id: string;
  username: string;
  email?: string;
  role: 'admin' | 'user';
  created_at: string;
}

export interface Tag {
  id: string;
  name: string;
}

export interface Shelf {
  id: string;
  user_id: string;
  name: string;
  description?: string;
  is_public: boolean;
  created_at: string;
}

export interface ShelfDetail extends Shelf {
  items?: { content_type: string; content_id: string; position: number }[];
}

export interface Bookmark {
  id: string;
  content_type: string;
  content_id: string;
  position: string;
  note?: string;
  created_at: string;
}

export interface PaperCitation {
  paper_id: string;
  cited_paper_doi: string;
  cited_paper_title: string;
}

export function authUrl(path: string): string {
  const token = localStorage.getItem('access_token');
  const sep = path.includes('?') ? '&' : '?';
  return token ? `${path}${sep}token=${token}` : path;
}
