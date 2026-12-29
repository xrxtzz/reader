const BASE = '/api/v1';

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    Object.setPrototypeOf(this, ApiError.prototype);
    this.status = status;
    this.body = body;
  }
}

function accessToken(): string | null {
  return typeof window === 'undefined' ? null : localStorage.getItem('access_token');
}

function isFormDataBody(body: BodyInit | null | undefined): body is FormData {
  return typeof FormData !== 'undefined' && body instanceof FormData;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  const token = accessToken();

  if (options?.body && !isFormDataBody(options.body) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${BASE}${path}`, { ...options, headers });

  if (response.status === 401) {
    if (path === '/auth/login') {
      const failure = await extractError(response);
      throw new ApiError(failure.message || '用户名或密码不正确', 401, failure.body);
    }

    const refreshed = await tryRefresh();
    if (refreshed) {
      const retryHeaders = new Headers(options?.headers);
      if (options?.body && !isFormDataBody(options.body) && !retryHeaders.has('Content-Type')) {
        retryHeaders.set('Content-Type', 'application/json');
      }
      const freshToken = accessToken();
      if (freshToken) {
        retryHeaders.set('Authorization', `Bearer ${freshToken}`);
      }
      const retryResponse = await fetch(`${BASE}${path}`, { ...options, headers: retryHeaders });
      if (!retryResponse.ok) {
        const failure = await extractError(retryResponse);
        throw new ApiError(failure.message, retryResponse.status, failure.body);
      }
      if (retryResponse.status === 204) {
        return undefined as T;
      }
      return retryResponse.json();
    }

    clearTokens();
    if (typeof window !== 'undefined') {
      window.location.href = '/login';
    }
    throw new Error('Unauthorized');
  }

  if (!response.ok) {
    const failure = await extractError(response);
    throw new ApiError(failure.message, response.status, failure.body);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return response.json();
}

async function extractError(response: Response): Promise<{ message: string; body?: unknown }> {
  const body = await response.json().catch(() => undefined);
  if (body && typeof body === 'object') {
    const error = (body as { error?: unknown }).error;
    if (typeof error === 'string') {
      return { message: error, body };
    }
  }
  return { message: `API error: ${response.status}`, body };
}

async function tryRefresh(): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false;
  }

  const refreshToken = localStorage.getItem('refresh_token');
  if (!refreshToken) {
    return false;
  }

  try {
    const response = await fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!response.ok) {
      return false;
    }

    const data = await response.json();
    localStorage.setItem('access_token', data.access_token);
    localStorage.setItem('refresh_token', data.refresh_token);
    return true;
  } catch {
    return false;
  }
}

export function clearTokens() {
  if (typeof window === 'undefined') {
    return;
  }
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
}

export type LibraryType = 'book' | 'manga' | 'paper';
export type ImportPolicy = 'reference' | 'copy' | 'move' | 'hardlink';
export type ScanMode = 'auto' | 'manual';
export type UserRole = 'admin' | 'user';
export type JobType = 'scan' | 'upload' | 'manual_import' | 'metadata_refresh' | 'thumbnail' | 'text_extract';
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';
export type JobStage = 'accepted' | 'staged' | 'importing' | 'scanning' | 'refreshing_metadata' | 'applying_metadata' | 'generating_thumbnail' | 'extracting_text' | 'published' | 'failed';
export type JobSourceType = 'library_scan_request' | 'watch_folder' | 'upload' | 'scheduler' | 'manual_import' | 'metadata_refresh_request' | 'processing_sweep';
export type SearchResultType = 'book' | 'manga' | 'paper';
export type LibrarySourceStatus = 'available' | 'missing' | 'invalid' | 'inaccessible';
export type ReadingContentType = 'book' | 'manga' | 'paper' | 'manga_chapter';

export interface Library {
  id: string;
  name: string;
  type: LibraryType;
  path: string;
  scan_mode: ScanMode;
  writable: boolean;
  import_policy: ImportPolicy;
  metadata_auto_fetch: boolean;
  metadata_provider_order: string[];
  image_provider_order: string[];
  created_at: string;
}

export interface MetadataProviderOption {
  name: string;
  label: string;
}

export interface MetadataProviderCatalogEntry {
  type: LibraryType;
  metadata_downloaders: MetadataProviderOption[];
  image_fetchers: MetadataProviderOption[];
}

export interface MetadataProviderCatalog {
  auto_fetch_default: boolean;
  libraries: MetadataProviderCatalogEntry[];
}

export interface LibraryPathConflict {
  id: string;
  name: string;
  type: LibraryType;
  path: string;
}

export interface LibraryConflictErrorBody {
  error: string;
  conflict: LibraryPathConflict;
}

export interface LibrarySource {
  path: string;
  exists: boolean;
  is_directory: boolean;
  accessible: boolean;
  status: LibrarySourceStatus;
  error?: string;
}

export interface LibraryDirectoryListing {
  path: string;
  directories: Array<{
    name: string;
    path: string;
  }>;
  files: Array<{
    name: string;
    path: string;
    size: number;
  }>;
}

export interface Job {
  id: string;
  type: JobType;
  status: JobStatus;
  stage?: JobStage;
  progress?: number;
  resource_id?: string;
  library_id?: string;
  source_type?: JobSourceType;
  source_path?: string;
  target_path?: string;
  quarantine_path?: string;
  message?: string;
  error_code?: string;
  retryable?: boolean;
  attempt?: number;
  retry_of_job_id?: string;
  created_at: string;
  updated_at: string;
}

export type JobListResponse = Job[];

export interface QuarantineEntry {
  job_id: string;
  job_type: JobType;
  library_id?: string;
  library_name?: string;
  source_path?: string;
  target_path?: string;
  quarantine_path: string;
  message?: string;
  error_code?: string;
  retryable?: boolean;
  attempt?: number;
  exists: boolean;
  is_directory: boolean;
  size_bytes?: number;
  file_count?: number;
  created_at: string;
  updated_at: string;
}

export interface JobAck {
  status: 'queued' | 'accepted';
  job_id?: string;
  resource_id?: string;
}

export interface ScanLibraryAck extends JobAck {
  resource_id: string;
}

export interface ImportLibraryAck extends JobAck {
  resource_id: string;
}

export interface UploadLibraryAck extends JobAck {
  resource_id: string;
  upload_id: string;
}

export interface MetadataRefreshAck extends JobAck {
  resource_id: string;
}

export interface ReadingProgress {
  id?: string;
  user_id?: string;
  content_type: ReadingContentType;
  content_id: string;
  progress: number;
  position?: string;
  is_finished: boolean;
  started_at?: string;
  finished_at?: string;
  updated_at?: string;
}

export type BatchReadingProgressMap = Record<string, ReadingProgress>;

export interface Bookmark {
  id: string;
  user_id?: string;
  content_type: ReadingContentType;
  content_id: string;
  position: string;
  note?: string;
  created_at: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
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
  metadata_ref?: string;
  rating_average?: number;
  rating_count?: number;
}

export interface MangaSeries {
  id: string;
  library_id?: string;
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

export interface PaperAuthor {
  name: string;
  affiliation?: string;
}

export interface Paper {
  id: string;
  library_id?: string;
  title: string;
  abstract?: string;
  doi?: string;
  arxiv_id?: string;
  year?: number;
  venue?: string;
  cover_url?: string;
  authors?: PaperAuthor[];
  metadata_source?: string;
}

export interface PaperCitation {
  paper_id: string;
  cited_paper_doi: string;
  cited_paper_title: string;
}

export interface User {
  id: string;
  username: string;
  email?: string;
  role: UserRole;
  created_at: string;
}

export interface ContentSummary {
  id: string;
  type: SearchResultType;
  title: string;
  subtitle?: string;
  excerpt?: string;
  library_id?: string;
  library_name?: string;
  format?: string;
  cover_url?: string;
  meta?: string;
  year?: number;
  venue?: string;
  chapter_count?: number;
  added_at?: string;
  resume_href: string;
  detail_href: string;
  progress?: ReadingProgress | null;
  score?: number;
}

export interface SearchResponse {
  query: string;
  results: Array<ContentSummary & {
    id: string;
    type: SearchResultType;
    score: number;
  }>;
  total: number;
  summaries?: boolean;
}

export interface DashboardResponse {
  continue_reading: ContentSummary[];
  recent_additions: ContentSummary[];
  recent_opened: ContentSummary[];
  totals: Record<'book' | 'manga' | 'paper', number>;
  active_count: number;
  finished_count: number;
}

export const api = {
  login: (username: string, password: string) =>
    request<{ access_token: string; refresh_token: string; expires_in: number }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  getMe: () => request<User>('/auth/me'),
  getUsers: () => request<User[]>('/users'),
  createUser: (data: { username: string; password: string; role?: UserRole }) =>
    request<User>('/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (id: string, data: { password?: string; role?: UserRole }) =>
    request<User>(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getDashboard: () => request<DashboardResponse>('/dashboard'),
  getContinueReading: (limit = 8) => request<ContentSummary[]>(`/progress/continue?limit=${limit}`),

  getLibraries: () => request<Library[]>('/libraries'),
  getLibrary: (id: string) => request<Library>(`/libraries/${id}`),
  getLibrarySources: () => request<LibrarySource[]>('/libraries/sources'),
  getMetadataProviders: () => request<MetadataProviderCatalog>('/metadata/providers'),
  getLibraryDirectories: (path: string) =>
    request<LibraryDirectoryListing>(`/libraries/directories?path=${encodeURIComponent(path)}`),
  createLibrary: (data: {
    name: string;
    type: LibraryType;
    path: string;
    scan_mode?: ScanMode;
    writable?: boolean;
    import_policy?: ImportPolicy;
    metadata_auto_fetch?: boolean;
    metadata_provider_order?: string[];
    image_provider_order?: string[];
  }) =>
    request<Library>('/libraries', { method: 'POST', body: JSON.stringify(data) }),
  updateLibrary: (id: string, data: {
    name?: string;
    path?: string;
    scan_mode?: ScanMode;
    writable?: boolean;
    import_policy?: ImportPolicy;
    metadata_auto_fetch?: boolean;
    metadata_provider_order?: string[];
    image_provider_order?: string[];
  }) =>
    request<Library>(`/libraries/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteLibrary: (id: string) => request<void>(`/libraries/${id}`, { method: 'DELETE' }),
  scanLibrary: (id: string) =>
    request<ScanLibraryAck>(`/libraries/${id}/scan`, { method: 'POST' }),
  importLibrary: (id: string, data: { source_path: string }) =>
    request<ImportLibraryAck>(`/libraries/${id}/import`, { method: 'POST', body: JSON.stringify(data) }),
  uploadLibrary: (id: string, file: File) => {
    const form = new FormData();
    form.set('file', file);
    return request<UploadLibraryAck>(`/libraries/${id}/upload`, { method: 'POST', body: form });
  },
  retryJob: (id: string) =>
    request<JobAck>(`/jobs/${id}/retry`, { method: 'POST' }),
  getQuarantineEntries: (libraryId?: string) => {
    const qs = new URLSearchParams();
    if (libraryId) qs.set('library_id', libraryId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<QuarantineEntry[]>(`/quarantine${suffix}`);
  },

  getJobs: (params?: { type?: JobType; status?: JobStatus; libraryId?: string; resourceId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.type) qs.set('type', params.type);
    if (params?.status) qs.set('status', params.status);
    if (params?.libraryId) qs.set('library_id', params.libraryId);
    if (params?.resourceId) qs.set('resource_id', params.resourceId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<JobListResponse>(`/jobs${suffix}`);
  },

  getProgress: (contentType: ReadingContentType, contentId: string) =>
    request<ReadingProgress>(`/progress/${contentType}/${contentId}`),
  getBatchProgress: (contentType: ReadingContentType, ids: string[]) => {
    const qs = new URLSearchParams();
    if (ids.length > 0) {
      qs.set('ids', ids.join(','));
    }
    return request<BatchReadingProgressMap>(`/progress/batch/${contentType}?${qs.toString()}`);
  },
  updateProgress: (
    contentType: ReadingContentType,
    contentId: string,
    data: { progress: number; position?: string; is_finished?: boolean },
  ) =>
    request<{ status: string }>(`/progress/${contentType}/${contentId}`, {
      method: 'PUT',
      body: JSON.stringify({
        progress: data.progress,
        position: data.position ?? '',
        is_finished: data.is_finished ?? false,
      }),
    }),
  getBookmarks: (contentType: ReadingContentType, contentId: string) =>
    request<Bookmark[]>(`/bookmarks/${contentType}/${contentId}`),
  createBookmark: (
    contentType: ReadingContentType,
    contentId: string,
    data: { position: string; note?: string },
  ) =>
    request<Bookmark>(`/bookmarks/${contentType}/${contentId}`, {
      method: 'POST',
      body: JSON.stringify({
        position: data.position,
        note: data.note ?? '',
      }),
    }),
  deleteBookmark: (id: string) => request<void>(`/bookmarks/${id}`, { method: 'DELETE' }),

  getBooks: (params?: { library?: string; page?: number; limit?: number; search?: string; format?: string; author?: string }) => {
    const qs = new URLSearchParams();
    if (params?.library) qs.set('library', params.library);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.format?.trim()) qs.set('format', params.format.trim());
    if (params?.author?.trim()) qs.set('author', params.author.trim());
    return request<PaginatedResponse<Book>>(`/books?${qs.toString()}`);
  },
  getBook: (id: string) => request<Book>(`/books/${id}`),
  refreshBookMetadata: (id: string) =>
    request<MetadataRefreshAck>(`/books/${id}/metadata/refresh`, { method: 'POST' }),

  getMangaList: (params?: { library?: string; search?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.library) qs.set('library', params.library);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.status?.trim()) qs.set('status', params.status.trim());
    return request<MangaSeries[]>(`/manga?${qs.toString()}`);
  },
  getManga: (id: string) => request<{ series: MangaSeries; chapters: MangaChapter[] }>(`/manga/${id}`),
  refreshMangaMetadata: (id: string) =>
    request<MetadataRefreshAck>(`/manga/${id}/metadata/refresh`, { method: 'POST' }),
  getMangaPages: (seriesId: string, chapterId: string) =>
    request<{ page_count: number; pages: string[] }>(`/manga/${seriesId}/chapters/${chapterId}/pages`),

  getPapers: (params?: { library?: string; search?: string; year?: number }) => {
    const qs = new URLSearchParams();
    if (params?.library) qs.set('library', params.library);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.year != null && !Number.isNaN(params.year)) qs.set('year', String(params.year));
    return request<Paper[]>(`/papers?${qs.toString()}`);
  },
  getPaper: (id: string) => request<Paper>(`/papers/${id}`),
  refreshPaperMetadata: (paperId: string) =>
    request<MetadataRefreshAck>(`/papers/${paperId}/metadata/refresh`, { method: 'POST' }),
  getPaperCitations: (paperId: string) => request<PaperCitation[]>(`/papers/${paperId}/citations`),

  search: (params: { q: string; type?: SearchResultType; limit?: number; page?: number }) => {
    const qs = new URLSearchParams();
    qs.set('q', params.q);
    if (params.type) qs.set('type', params.type);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.page) qs.set('page', String(params.page));
    return request<SearchResponse>(`/search?${qs.toString()}`);
  },
};

export function authUrl(path: string): string {
  const token = accessToken();
  const separator = path.includes('?') ? '&' : '?';
  return token ? `${path}${separator}token=${token}` : path;
}

export function bookReadPath(bookId: string): string {
  return `/books/${bookId}/read`;
}

export function paperReadPath(paperId: string): string {
  return `/papers/${paperId}/read`;
}

export function mangaChapterReadPath(seriesId: string, chapterId: string): string {
  return `/manga/${seriesId}/chapters/${chapterId}/read`;
}
