# Interface Schema Draft

> 状态：Draft v0
>
> 这份文档是 `docs/platform-contract.md` 的配套 schema 草稿。
>
> 它回答的问题不是“当前 handler 返回了什么”，而是：
>
> - 平台对客户端应该暴露什么 payload 结构
> - 各类资源应该长什么样
> - 请求/响应 envelope 应该如何统一

这不是 OpenAPI，也不是最终代码生成源。它是当前项目内部用来统一 backend、web 和未来客户端设计的接口 schema 草稿。

---

## 1. 使用原则

- 先定义目标 schema，再约束实现逐步靠拢
- 尽量做新增兼容，不随意改旧字段语义
- 优先表达领域对象，而不是数据库表结构
- 区分 catalog item、reading unit、reading state
- Web 专属实现不能反向绑死平台 schema

---

## 2. 基础类型

```ts
type ID = string
type Timestamp = string // RFC3339
type URLPath = string   // server-relative or absolute URL

type LibraryType = 'book' | 'manga' | 'paper'
type CatalogItemType = 'book' | 'manga' | 'paper'
type ReadingUnitType = 'book' | 'manga_chapter' | 'paper'

type UserRole = 'admin' | 'user'

type StreamMode = 'inline' | 'page_list' | 'download_only'
type TransportProtocol = 'rest' | 'opds'
type SourceMode = 'watch_folder' | 'upload' | 'manual_import'
type ImportPolicy = 'reference' | 'copy' | 'move' | 'hardlink'
type JobType = 'scan' | 'upload' | 'manual_import' | 'metadata_refresh' | 'thumbnail' | 'text_extract'
type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'partial'
type JobStage =
  | 'accepted'
  | 'staged'
  | 'importing'
  | 'scanning'
  | 'refreshing_metadata'
  | 'applying_metadata'
  | 'generating_thumbnail'
  | 'extracting_text'
  | 'published'
  | 'failed'
type ContentOriginKind = 'user_supplied'
```

---

## 3. 通用 Envelope

### 3.1 ErrorResponse

```ts
interface ErrorResponse {
  error: string
}
```

### 3.2 ListResponse

目标上，所有列表接口都应统一：

```ts
interface ListResponse<T> {
  data: T[]
  total: number
  page: number
  limit: number
}
```

### 3.3 ActionAck

```ts
interface ActionAck {
  status: string
}
```

### 3.4 JobAck

未来扫描、上传、导入、metadata refresh 等动作推荐统一：

```ts
interface JobAck {
  status: 'queued' | 'accepted'
  job_id?: ID
  resource_id?: ID
}
```

---

## 4. 通用拼装块

这些 block 用于 detail / summary / search / shelf 等 payload 复用。

### 4.1 AccessCapabilities

```ts
interface AccessCapabilities {
  can_read: boolean
  can_download: boolean
  stream_mode: StreamMode
  protocols: TransportProtocol[]
}
```

### 4.2 ContentLinks

```ts
interface ContentLinks {
  detail?: URLPath
  cover?: URLPath
  download?: URLPath
  stream?: URLPath
  pages?: URLPath
  citations?: URLPath
  opds?: URLPath
}
```

### 4.3 ResumeState

```ts
interface ResumeState {
  progress: number
  is_finished: boolean
  position?: string
  updated_at?: Timestamp
}
```

### 4.4 MetadataState

```ts
interface MetadataState {
  source?: string
  locked: boolean
  external_ids?: Record<string, string>
  rating_average?: number
  rating_count?: number
  rating_scale?: number
  last_refreshed_at?: Timestamp
}
```

### 4.5 OrganizationSummary

```ts
interface OrganizationSummary {
  tags?: Tag[]
  shelves?: Pick<Shelf, 'id' | 'name'>[]
}
```

### 4.6 Person

```ts
interface Person {
  id?: ID
  name: string
  affiliation?: string
  position?: number
}
```

### 4.7 ContentOrigin

```ts
interface ContentOrigin {
  kind: ContentOriginKind
  ingestion_mode?: SourceMode
  is_managed_copy?: boolean
  imported_at?: Timestamp
}
```

---

## 5. 身份与权限

### 5.1 AuthLoginRequest

```ts
interface AuthLoginRequest {
  username: string
  password: string
}
```

### 5.2 AuthRefreshRequest

```ts
interface AuthRefreshRequest {
  refresh_token: string
}
```

### 5.3 TokenPair

```ts
interface TokenPair {
  access_token: string
  refresh_token: string
  expires_in: number
}
```

### 5.4 CurrentUser

```ts
interface CurrentUser {
  id: ID
  username: string
  email?: string
  role: UserRole
  created_at: Timestamp
}
```

---

## 6. Library Schema

### 6.1 LibrarySummary

```ts
interface LibrarySummary {
  id: ID
  name: string
  type: LibraryType
  scan_mode: string
  created_at: Timestamp
}
```

### 6.2 LibraryAdminDetail

只建议 admin / ops 使用：

```ts
interface LibraryAdminDetail extends LibrarySummary {
  path: string // container-visible absolute path
  writable?: boolean
  import_policy?: ImportPolicy
  metadata_auto_fetch?: boolean
  metadata_provider_order?: string[]
  image_provider_order?: string[]
  item_count?: number
  last_scan_at?: Timestamp
  scan_status?: 'idle' | 'running' | 'failed' | 'unknown'
}
```

### 6.3 CreateLibraryRequest

```ts
interface CreateLibraryRequest {
  name: string
  type: LibraryType
  path: string // container-visible absolute path
  writable?: boolean
  import_policy?: ImportPolicy
  metadata_auto_fetch?: boolean
  metadata_provider_order?: string[]
  image_provider_order?: string[]
}
```

library update 使用 partial update 语义：

```ts
interface UpdateLibraryRequest {
  name?: string
  path?: string // container-visible absolute path
  writable?: boolean
  import_policy?: ImportPolicy
  metadata_auto_fetch?: boolean
  metadata_provider_order?: string[]
  image_provider_order?: string[]
}
```

当前基线还增加了一个 admin-only provider catalog 端点，供 Workbench 生成 Jellyfin-style 的 library 配置表单：

```ts
interface MetadataProviderCatalog {
  auto_fetch_default: boolean
  libraries: Array<{
    type: LibraryType
    metadata_downloaders: Array<{
      name: string
      label: string
    }>
    image_fetchers: Array<{
      name: string
      label: string
    }>
  }>
}
```

### 6.4 ScanLibraryAck

```ts
interface ScanLibraryAck extends JobAck {
  resource_id: ID
}
```

### 6.5 MetadataRefreshAck

```ts
interface MetadataRefreshAck extends JobAck {
  resource_id: ID
}
```

### 6.6 JobListResponse

```ts
type JobListResponse = JobState[]
```

当前 `jobs list` 接口支持可选查询参数：

```ts
interface JobListQuery {
  type?: JobType
  status?: JobStatus
  library_id?: ID
  resource_id?: ID
}
```

### 6.7 LibraryStorageConfig

只建议 admin / ops 使用：

```ts
interface LibraryStorageConfig {
  library_id: ID
  root_path: string // container-visible absolute path
  writable: boolean
  import_policy: ImportPolicy
  staging_root?: string
}
```

### 6.8 IngestionSource

```ts
interface IngestionSource {
  id: ID
  library_id: ID
  mode: SourceMode
  root_path?: string // admin-only
  writable: boolean
  import_policy?: ImportPolicy
  watch_enabled?: boolean
}
```

### 6.9 LibrarySourceHealth

用于 admin / ops 查看已配置 media roots 的运行状态：

```ts
interface LibrarySourceHealth {
  path: string // container-visible absolute path
  exists: boolean
  is_directory: boolean
  accessible: boolean
  status: 'available' | 'missing' | 'invalid' | 'inaccessible'
  error?: string
}
```

### 6.10 LibraryPathConflict

用于 library create / update 在路径冲突时返回可诊断信息：

```ts
interface LibraryPathConflict {
  error: string
  conflict: {
    id: ID
    name: string
    type: LibraryType
    path: string
  }
}
```

### 6.11 UploadSessionRequest

```ts
interface UploadSessionRequest {
  library_id: ID
  filename: string
  content_type?: string
  size?: number
}
```

### 6.12 UploadSessionAck

```ts
interface UploadSessionAck extends JobAck {
  upload_id: ID
  upload_url?: URLPath
}
```

当前 Web baseline 在完整 upload session 协议前，先实现了 `POST /libraries/{id}/upload` 的单文件直传；它同样返回 `job_id + upload_id`，并让文件先落到 `staging/uploads`。

### 6.13 JobState

```ts
interface JobState {
  id: ID
  type: JobType
  status: JobStatus
  stage?: JobStage
  progress?: number // 0..1
  resource_id?: ID
  library_id?: ID
  source_type?: SourceMode | 'library_scan_request' | 'scheduler' | 'metadata_refresh_request' | 'processing_sweep'
  source_path?: string // admin-only
  target_path?: string // admin-only
  quarantine_path?: string // admin-only
  message?: string
  error_code?: string
  retryable?: boolean
  attempt?: number
  retry_of_job_id?: ID
  created_at: Timestamp
  updated_at: Timestamp
}
```

### 6.14 QuarantineEntry

```ts
interface QuarantineEntry {
  job_id: ID
  job_type: JobType
  library_id?: ID
  library_name?: string
  source_path?: string // admin-only
  target_path?: string // admin-only
  quarantine_path: string // admin-only
  message?: string
  error_code?: string
  retryable?: boolean
  attempt?: number
  exists: boolean
  is_directory: boolean
  size_bytes?: number
  file_count?: number
  created_at: Timestamp
  updated_at: Timestamp
}
```

---

## 7. Catalog Schema

### 7.1 ContentSummaryBase

```ts
interface ContentSummaryBase {
  id: ID
  type: CatalogItemType
  library_id: ID
  title: string
  cover_url?: URLPath
  primary_text?: string
  secondary_text?: string
  resume?: ResumeState
  origin?: ContentOrigin
  metadata?: MetadataState
  access?: AccessCapabilities
}
```

### 7.2 BookSummary

```ts
interface BookSummary extends ContentSummaryBase {
  type: 'book'
  format: string
  author?: string
  page_count?: number
  rating_average?: number
  rating_count?: number
  file_size: number
}
```

### 7.3 MangaSeriesSummary

```ts
interface MangaSeriesSummary extends ContentSummaryBase {
  type: 'manga'
  title_original?: string
  author?: string
  artist?: string
  status?: string
  chapter_count: number
}
```

### 7.4 PaperSummary

```ts
interface PaperSummary extends ContentSummaryBase {
  type: 'paper'
  year?: number
  venue?: string
  doi?: string
  page_count?: number
}
```

---

## 8. Detail Schema

### 8.1 BookDetail

```ts
interface BookCore {
  id: ID
  library_id: ID
  title: string
  author?: string
  publisher?: string
  isbn?: string
  description?: string
  format: string
  file_size: number
  cover_url?: URLPath
  page_count?: number
  publish_date?: string
  language?: string
  rating_average?: number
  rating_count?: number
  added_at: Timestamp
  updated_at: Timestamp
}

interface BookDetail {
  core: BookCore
  links: ContentLinks
  resume?: ResumeState
  origin?: ContentOrigin
  metadata: MetadataState
  organization?: OrganizationSummary
  access: AccessCapabilities
}
```

### 8.2 MangaDetail

```ts
interface MangaChapterSummary {
  id: ID
  series_id: ID
  title?: string
  chapter_number: number
  volume_number?: number
  source_type: string
  page_count: number
  resume?: ResumeState
}

interface MangaSeriesCore {
  id: ID
  library_id: ID
  title: string
  title_original?: string
  author?: string
  artist?: string
  description?: string
  status?: string
  cover_url?: URLPath
  chapter_count: number
  added_at?: Timestamp
  updated_at?: Timestamp
}

interface MangaDetail {
  series: MangaSeriesCore
  chapters: MangaChapterSummary[]
  links: ContentLinks
  origin?: ContentOrigin
  metadata: MetadataState
  organization?: OrganizationSummary
  access: AccessCapabilities
}
```

### 8.3 PaperDetail

```ts
interface PaperCitation {
  paper_id: ID
  cited_paper_doi?: string
  cited_paper_title: string
}

interface PaperCore {
  id: ID
  library_id: ID
  title: string
  abstract?: string
  doi?: string
  arxiv_id?: string
  year?: number
  venue?: string
  cover_url?: URLPath
  page_count?: number
  authors?: Person[]
  citations_count?: number
  added_at: Timestamp
  updated_at: Timestamp
}

interface PaperDetail {
  core: PaperCore
  links: ContentLinks
  resume?: ResumeState
  origin?: ContentOrigin
  metadata: MetadataState
  organization?: OrganizationSummary
  access: AccessCapabilities
}
```

---

## 9. Reading Continuity Schema

### 9.1 ReadingState

```ts
interface ReadingState {
  content_type: ReadingUnitType
  content_id: ID
  progress: number
  position?: string
  is_finished: boolean
  started_at?: Timestamp
  finished_at?: Timestamp
  updated_at?: Timestamp
}
```

规则：

- 如果没有记录，返回空 `ReadingState`，而不是 404
- `position` 的 transport 当前仍是 string，内部承载 JSON

### 9.2 BatchReadingStateMap

```ts
type BatchReadingStateMap = Record<ID, ReadingState>
```

### 9.3 UpdateReadingStateRequest

```ts
interface UpdateReadingStateRequest {
  progress: number
  position: string
  is_finished: boolean
}
```

### 9.4 Bookmark

```ts
interface Bookmark {
  id: ID
  content_type: ReadingUnitType
  content_id: ID
  position: string
  note?: string
  created_at: Timestamp
}
```

### 9.5 CreateBookmarkRequest

```ts
interface CreateBookmarkRequest {
  position: string
  note?: string
}
```

---

## 10. Organization Schema

### 10.1 Tag

```ts
interface Tag {
  id: ID
  name: string
}
```

### 10.2 Shelf

```ts
interface Shelf {
  id: ID
  user_id: ID
  name: string
  description?: string
  is_public: boolean
  created_at: Timestamp
}
```

### 10.3 ShelfItem

```ts
interface ShelfItem {
  content_type: CatalogItemType
  content_id: ID
  position: number
}
```

### 10.4 ShelfDetail

```ts
interface ShelfDetail {
  shelf: Shelf
  items: ShelfItem[]
}
```

### 10.5 AddShelfItemRequest

```ts
interface AddShelfItemRequest {
  content_type: CatalogItemType
  content_id: ID
}
```

---

## 11. Discovery Schema

### 11.1 SearchQuery

```ts
interface SearchQuery {
  q: string
  type?: CatalogItemType
  page?: number
  limit?: number
}
```

### 11.2 SearchResultSummary

```ts
interface SearchResultSummary {
  title: string
  primary_text?: string
  secondary_text?: string
  cover_url?: URLPath
}
```

### 11.3 SearchResultItem

```ts
interface SearchResultItem {
  id: ID
  type: CatalogItemType
  score: number
  summary: SearchResultSummary
}
```

### 11.4 SearchResponse

```ts
interface SearchResponse {
  query: string
  results: SearchResultItem[]
  total: number
  page: number
  limit: number
}
```

---

## 12. 二进制资源与读取 Schema

### 12.1 MangaPagesResponse

```ts
interface MangaPagesResponse {
  page_count: number
  pages: URLPath[]
}
```

### 12.2 Binary / Storage 约束

- 普通客户端依赖 `links` 和 content ids，不依赖磁盘路径
- `path`、`root_path` 只属于 admin / ops 语义
- library path 必须始终是 server / container 可见路径
- 上传文件先进入 staging，再进入 publish / catalog
- 派生资源应落在 app-managed data root，而不是直接写入用户原始挂载目录

### 12.3 ContentLinks 约束

按内容类型推荐的最小 links：

- book
  - `detail`
  - `cover`
  - `download`
  - `stream`
- manga
  - `detail`
  - `cover`
  - `pages`
- paper
  - `detail`
  - `cover`
  - `download`
  - `stream`
  - `citations`

---

## 13. Position Schema Draft

> 注意：这里定义的是 `position` 字符串内部承载的 JSON 语义。

### 13.1 EPUB

```ts
interface EpubPosition {
  kind?: 'epub_cfi'
  cfi: string
  href?: string
  location?: number
  percentage?: number
  displayed?: {
    page: number
    total: number
  }
}
```

### 13.2 PDF

```ts
interface PdfPosition {
  kind?: 'pdf_page'
  page: number
}
```

### 13.3 TXT

```ts
interface TxtPosition {
  kind?: 'scroll_ratio'
  scroll_ratio: number
}
```

### 13.4 Manga Chapter

```ts
interface MangaPagePosition {
  kind?: 'page_index'
  page_index: number
}
```

规则：

- 同一 `ReadingUnitType + format` 组合的 position schema 必须稳定
- 将来如果补 `kind`，必须兼容当前无 `kind` 的载荷

---

## 14. 实现映射与主要差距

### 已经有雏形的部分

- auth / refresh / me
- books 分页列表
- manga detail 中的 `series + chapters`
- progress / bookmark 基础读写
- shelves / tags 基础能力
- OPDS baseline
- library create / update 的 storage、scan mode、metadata provider 配置
- upload / manual import / scan / metadata refresh / thumbnail / text extract 的 `JobState`
- quarantine entry 列表与 retry baseline

### 当前最主要的 schema 差距

1. 列表分页不统一  
   `books` 已分页，`manga` / `papers` 还没有统一 envelope

2. search result 过薄  
   仍接近 `{ id, type, score }`，没有稳定 summary block

3. detail payload 缺通用块  
   `links / resume / metadata / organization / access` 还没有系统嵌入

4. shelf detail 已经是 `{ shelf, items }`，但前端模型还没完全统一

5. progress / bookmark 的 position schema 已在书籍 EPUB / PDF / TXT 上开始落到显式约定，但其他内容类型和更多客户端仍未完全收敛

6. library payload 夹带了 admin / ops 信息，普通客户端边界不够清晰

7. 当前返回很多仍更像表结构投影，而不是平台视图对象

8. 上传 / 导入 / processing 已有真实 job schema 和 Workbench 接入，但还不是完整 intake pipeline
   仍缺 cancel、resumable / batch upload、batch progress、staging cleanup、derived asset cleanup 和更结构化的失败摘要

---

## 15. 推荐落地顺序

1. 先统一分页 envelope
2. 再让 search result 自带 summary
3. 再给 detail payload 补通用块
4. 再把 library / ingest / job 的 admin schema 从 baseline 收敛到可长期兼容
5. 再把 reading continuity schema 扩到 manga chapter 和更多客户端
6. 最后再围绕原生客户端和阅读器平台做能力裁剪

---

## 16. 与其他文档的关系

- 产品边界与平台职责：见 `docs/core-design.md`
- 领域模型与能力面：见 `docs/platform-contract.md`
- 服务端运行时与存储布局：见 `docs/server-architecture.md`
- 里程碑排序：见 `docs/roadmap.md`
- 当前 backlog：见 `docs/todo.md`
