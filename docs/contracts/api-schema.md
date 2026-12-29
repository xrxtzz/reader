---
status: normative
scope: target
owner: platform
last_verified: "2026-12-29"
supersedes:
  - docs/interface-schema.md
---

# Target API Schema

本文定义 backend、Web 与未来独立客户端共同收敛的目标 transport schema。示例采用 TypeScript notation，便于表达字段、union 和 optionality；它不是已经生成的 OpenAPI，也不是当前 handler 返回值的逐字记录。

> 状态边界：本文路径与 payload 均为 **Target `/api/v2`**，是否已实现及其过渡差异只由 [Legacy Compatibility](./legacy-compatibility.md) 说明。Current v1 接口与迁移事实也只在那里维护。

## 1. 设计规则

- 正式容器名称是 `Collection`；`Library` 只出现在 v1 compatibility 中。
- Target payload 使用 `collection_id`，不同时返回同义的 `library_id`。
- summary、detail、ops projection 分离；普通客户端不接触磁盘路径。
- CatalogItem、ReadingUnit、Reading Memory 三层身份分离。
- Shelf 与 Tag 都必须有 Collection context。
- Shelf 必有 `collection_id + owner_user_id`，且成员内容来自同一 Collection。
- Reading Memory 使用 typed `locator`、revision、device、mutation id、cursor 和 tombstone。
- 接受长任务不等于完成；扫描、导入、上传和处理返回 job identity。
- 列表、错误和时间格式统一；unknown enum 必须可被客户端安全回退。

## 2. 基础类型与枚举

```ts
type ID = string
type Timestamp = string // RFC3339, UTC offset explicit
type URLPath = string   // server-relative preferred
type Revision = string  // server-issued opaque token
type ChangeCursor = string // server-issued opaque cursor

type UserRole = 'admin' | 'user'
type CollectionKind = 'book' | 'manga' | 'paper'
type CollectionVisibility = 'public' | 'private'
type CatalogItemType = 'book' | 'manga' | 'paper'
type ReadingUnitType = 'book' | 'manga_chapter' | 'paper'
type ShelfVisibility = 'private' | 'collection_members'
type TagScope = 'personal' | 'collection_shared'
type AnnotationKind = 'highlight' | 'text_note' | 'ink'

type StreamMode = 'inline' | 'page_list' | 'download_only'
type TransportProtocol = 'rest' | 'opds'
type SourceMode = 'watch_folder' | 'managed_folder'
type IntakeChannel = 'scan' | 'watcher' | 'upload' | 'manual_import'
type ImportPolicy = 'reference' | 'copy' | 'move' | 'hardlink'
type ContentOriginKind = 'user_supplied'

type JobType =
  | 'scan'
  | 'upload'
  | 'manual_import'
  | 'identify'
  | 'metadata_refresh'
  | 'thumbnail'
  | 'text_extract'
  | 'index'
  | 'cleanup'
  | 'annotation_migration'

type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled' | 'partial'

type JobStage =
  | 'accepted'
  | 'staged'
  | 'importing'
  | 'scanning'
  | 'identifying'
  | 'normalizing'
  | 'enriching'
  | 'refreshing_metadata'
  | 'applying_metadata'
  | 'generating_thumbnail'
  | 'extracting_text'
  | 'indexing'
  | 'cleaning_up'
  | 'migrating_annotations'
  | 'quarantined'
  | 'published'
  | 'canceled'
  | 'failed'
```

约定：

- ID 是 opaque string；客户端不从格式推断资源类型。
- 所有比例使用 `0..1`。
- `page` 从 1 开始，`page_index` 从 0 开始。
- 新 enum 值可能在服务端先出现；客户端必须提供 unknown fallback，不能 crash。

## 3. 通用 envelope

### 3.1 ErrorResponse

```ts
interface ErrorDetail {
  field?: string
  reason: string
}

interface ErrorResponse {
  error: {
    code: string
    message: string
    details?: ErrorDetail[]
    request_id?: string
  }
}
```

推荐状态码：

| HTTP | 语义 |
| --- | --- |
| `400` | schema / locator / filter 无效 |
| `401` | 未认证或 token 失效 |
| `403` | 无 Collection 或资源访问权 |
| `404` | 资源不存在，或为避免泄漏而隐藏不可见资源 |
| `409` | revision、路径、identity 或迁移状态冲突 |
| `422` | 请求结构合法但违反领域不变量 |
| `429` | 限流 |
| `503` | index、storage 或 worker 暂不可用 |

### 3.2 ListResponse

```ts
interface PageInfo {
  page: number
  limit: number
  total: number
  has_more: boolean
}

interface ListResponse<T> {
  data: T[]
  page: PageInfo
}
```

- `page >= 1`。
- `1 <= limit <= 100`，服务端可按资源设置更小上限。
- 空列表返回 `data: []`，不返回 `null`。

### 3.3 Action 与 Job

```ts
interface ActionAck {
  status: 'ok'
}

interface JobAck {
  status: 'accepted' | 'queued'
  job_id: ID
  resource_id?: ID
}
```

## 4. 身份与用户

```ts
interface AuthLoginRequest {
  username: string
  password: string
}

interface AuthRefreshRequest {
  refresh_token: string
}

interface TokenPair {
  access_token: string
  refresh_token: string
  expires_in: number
}

interface CurrentUser {
  id: ID
  username: string
  email?: string
  role: UserRole
  created_at: Timestamp
}
```

Target paths：

```text
POST /api/v2/auth/login
POST /api/v2/auth/refresh
GET  /api/v2/auth/me
```

账号管理仍是 admin capability；普通内容 schema 不内嵌完整 user 对象。

## 5. 通用拼装块

### 5.1 AccessCapabilities

```ts
interface AccessCapabilities {
  can_read: boolean
  can_download: boolean
  can_annotate: boolean
  annotation_kinds: AnnotationKind[]
  can_sync_reading_memory: boolean
  stream_mode: StreamMode
  protocols: TransportProtocol[]
}
```

### 5.2 ContentLinks

```ts
interface ContentLinks {
  detail: URLPath
  cover?: URLPath
  download?: URLPath
  stream?: URLPath
  pages?: URLPath
  citations?: URLPath
  opds?: URLPath
}
```

Link 必须指向受保护的服务端资源；客户端不拼接宿主机路径。

### 5.3 MetadataState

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

### 5.4 Person

```ts
interface Person {
  id?: ID
  name: string
  affiliation?: string
  position?: number
}
```

### 5.5 ContentOrigin

```ts
interface ContentOrigin {
  kind: ContentOriginKind
  intake_channel?: IntakeChannel
  source_id?: ID
  is_managed_copy?: boolean
  imported_at?: Timestamp
}
```

### 5.6 轻量组织引用

```ts
interface TagRef {
  id: ID
  collection_id: ID
  scope: TagScope
  name: string
}

interface ShelfRef {
  id: ID
  collection_id: ID
  owner_user_id: ID
  name: string
}

interface OrganizationSummary {
  tags: TagRef[]
  shelves: ShelfRef[]
}
```

### 5.7 ReadingUnitDescriptor

Reader 必须从服务端获得明确的 ReadingUnit 与当前 ContentRevision，不能从 CatalogItem type 自行猜测。

```ts
interface ReadingUnitDescriptor {
  unit: ReadingUnitRef
  current_content_revision: ContentRevisionRef
  supported_locator_schema_versions: number[]
}
```

## 6. Collection Schema

### 6.1 CollectionSummary

```ts
interface CollectionSummary {
  id: ID
  name: string
  kind: CollectionKind
  visibility: CollectionVisibility
  item_count: number
  cover_urls?: URLPath[]
  created_at: Timestamp
  updated_at: Timestamp
}
```

### 6.2 CollectionDetail

```ts
interface CollectionFacets {
  formats?: string[]
  languages?: string[]
  years?: number[]
  tags?: TagRef[]
}

interface CollectionDetail extends CollectionSummary {
  description?: string
  facets: CollectionFacets
  links: {
    items: URLPath
    shelves: URLPath
    tags: URLPath
    search: URLPath
    opds?: URLPath
  }
  access: {
    can_browse: boolean
    can_manage: boolean
  }
}
```

### 6.3 CollectionOpsDetail

仅 admin / ops 可见：

```ts
type MetadataApplyPolicy = 'overwrite_unlocked' | 'fill_missing'

interface CollectionOpsDetail extends CollectionDetail {
  scan_mode: 'auto' | 'manual'
  default_writable: boolean
  default_import_policy: ImportPolicy
  primary_source_id: ID
  metadata_auto_fetch: boolean
  metadata_provider_order: string[]
  image_provider_order: string[]
  metadata_apply_policy: MetadataApplyPolicy
  sources: CollectionSourceOpsResource[]
  last_scan_at?: Timestamp
  scan_status: 'idle' | 'running' | 'failed' | 'unknown'
}
```

普通 `CollectionSummary/Detail` 不得包含 `root_path`、source path、target path 或 quarantine path。

### 6.4 CollectionAccess transport

```ts
interface CollectionAccessResource {
  collection_id: ID
  visibility: CollectionVisibility
  access_user_ids: ID[]
}

interface UpdateCollectionAccessRequest {
  visibility: CollectionVisibility
  access_user_ids: ID[]
}
```

### 6.5 Create / update

```ts
interface PrimarySourceInput {
  mode?: SourceMode
  path: string
  writable?: boolean
  import_policy?: ImportPolicy
  watch_enabled?: boolean
}

interface CreateCollectionRequest {
  name: string
  kind: CollectionKind
  visibility?: CollectionVisibility
  access_user_ids?: ID[]
  scan_mode?: 'auto' | 'manual'
  default_writable?: boolean
  default_import_policy?: ImportPolicy
  primary_source: PrimarySourceInput
  metadata_auto_fetch?: boolean
  metadata_provider_order?: string[]
  image_provider_order?: string[]
  metadata_apply_policy?: MetadataApplyPolicy
}

interface UpdateCollectionRequest {
  name?: string
  visibility?: CollectionVisibility
  access_user_ids?: ID[]
  scan_mode?: 'auto' | 'manual'
  default_writable?: boolean
  default_import_policy?: ImportPolicy
  metadata_auto_fetch?: boolean
  metadata_provider_order?: string[]
  image_provider_order?: string[]
  metadata_apply_policy?: MetadataApplyPolicy
}
```

`kind` 创建后默认不可变；只有空 Collection 且无 active job/source incompatibility 时，管理员才可以通过专门迁移动作修改。

### 6.6 CollectionSource ops transport

```ts
interface CollectionSourceOpsResource {
  id: ID
  collection_id: ID
  mode: SourceMode
  path: string // admin-only, container-visible absolute path
  writable: boolean
  import_policy: ImportPolicy
  watch_enabled: boolean
  is_primary: boolean
  created_at: Timestamp
  updated_at: Timestamp
}

interface CreateCollectionSourceRequest {
  mode?: SourceMode
  path: string
  writable?: boolean
  import_policy?: ImportPolicy
  watch_enabled?: boolean
}

type UpdateCollectionSourceRequest = Partial<CreateCollectionSourceRequest>
```

规则：

- primary source 不能直接删除；需要替换动作。
- source 必须落在允许的 media roots 内。
- 不同 Collection 的 source 不能父子重叠。
- Collection 的 writable/import policy 是创建 Source 时的默认值；Source 显式配置优先。
- `upload` 与 `manual_import` 是 IntakeChannel，不是 SourceMode，也不要求持久化成 path source。

### 6.7 Source health 与 path conflict

```ts
interface SourceHealth {
  source_id?: ID
  path: string
  exists: boolean
  is_directory: boolean
  accessible: boolean
  status: 'available' | 'missing' | 'invalid' | 'inaccessible'
  error?: string
}

interface CollectionPathConflict extends ErrorResponse {
  conflict: {
    collection_id: ID
    collection_name: string
    kind: CollectionKind
    path: string
  }
}
```

### 6.8 Upload / import

```ts
interface UploadSessionRequest {
  filename: string
  content_type?: string
  size?: number
  checksum_sha256?: string
  target_source_id?: ID
}

interface UploadSessionAck extends JobAck {
  upload_id: ID
  upload_url?: URLPath
}

interface ManualImportRequest {
  source_id?: ID
  source_path?: string // admin-only, container-visible; mutually exclusive with source_id
  target_source_id?: ID
  import_policy?: ImportPolicy
}
```

单文件 multipart、resumable session 与 batch session 可以是不同 capability profile，但必须共享相同 Job、校验和发布语义。Upload 必须落到 writable target Source；manual import 使用 `reference` 时必须引用已注册 Source，任意 path 只能通过 `copy | move | hardlink` 进入 writable target Source。

### 6.9 JobState

```ts
interface JobState {
  id: ID
  type: JobType
  status: JobStatus
  stage?: JobStage
  progress?: number
  collection_id?: ID
  resource_id?: ID
  batch_id?: ID
  intake_channel?: IntakeChannel
  source_id?: ID
  trigger?: 'collection_scan_request' | 'scheduler' | 'processing_sweep'
  message?: string
  error_code?: string
  retryable?: boolean
  cancellable?: boolean
  attempt: number
  retry_of_job_id?: ID
  created_at: Timestamp
  started_at?: Timestamp
  finished_at?: Timestamp
  updated_at: Timestamp
}

interface JobOpsDetail extends JobState {
  source_path?: string
  target_path?: string
  quarantine_path?: string
}

interface JobListQuery {
  type?: JobType
  status?: JobStatus
  collection_id?: ID
  resource_id?: ID
  batch_id?: ID
  page?: number
  limit?: number
}
```

### 6.10 QuarantineEntry

```ts
interface QuarantineEntry {
  job_id: ID
  job_type: JobType
  collection_id?: ID
  collection_name?: string
  source_path?: string
  target_path?: string
  quarantine_path: string
  message?: string
  error_code?: string
  retryable: boolean
  attempt: number
  exists: boolean
  is_directory: boolean
  size_bytes?: number
  file_count?: number
  created_at: Timestamp
  updated_at: Timestamp
}
```

### 6.11 Collection target paths

Target endpoints：

```text
GET    /api/v2/collections
POST   /api/v2/collections                              admin
GET    /api/v2/collections/{collection_id}
PUT    /api/v2/collections/{collection_id}              admin
DELETE /api/v2/collections/{collection_id}              admin
GET    /api/v2/collections/{collection_id}/ops          admin
GET    /api/v2/collections/{collection_id}/access       admin
PUT    /api/v2/collections/{collection_id}/access       admin
GET    /api/v2/collections/{collection_id}/sources      admin
POST   /api/v2/collections/{collection_id}/sources      admin
PUT    /api/v2/collections/{collection_id}/sources/{source_id} admin
DELETE /api/v2/collections/{collection_id}/sources/{source_id} admin
POST   /api/v2/collections/{collection_id}/scan         admin
POST   /api/v2/collections/{collection_id}/imports      admin
POST   /api/v2/collections/{collection_id}/uploads      admin
GET    /api/v2/jobs                                     admin
POST   /api/v2/jobs/{job_id}/retry                      admin
POST   /api/v2/jobs/{job_id}/cancel                     admin
GET    /api/v2/quarantine                               admin
```

## 7. Catalog Schema

### 7.1 Summary base

```ts
interface MangaResumeSummary extends ReadingMemorySummary {
  unit: ReadingUnitRef & { type: 'manga_chapter' }
  chapter_id: ID       // equals unit.id
  chapter_title?: string
  chapter_number: number
  volume_number?: number
  state: NonNullable<ReadingMemorySummary['state']>
}

interface ContentSummaryBase<TReadingMemory = ReadingMemorySummary> {
  id: ID
  collection_id: ID
  type: CatalogItemType
  title: string
  cover_url?: URLPath
  primary_text?: string
  secondary_text?: string
  added_at: Timestamp
  updated_at: Timestamp
  reading_memory?: TReadingMemory
  origin?: ContentOrigin
  metadata?: MetadataState
  organization?: OrganizationSummary
  access: AccessCapabilities
  links: ContentLinks
}
```

### 7.2 Type summaries

```ts
interface BookSummary extends ContentSummaryBase {
  type: 'book'
  format: string
  author?: string
  page_count?: number
  file_size: number
}

interface MangaSeriesSummary extends ContentSummaryBase<MangaResumeSummary> {
  type: 'manga'
  title_original?: string
  author?: string
  artist?: string
  status?: string
  chapter_count: number
}

interface PaperSummary extends ContentSummaryBase {
  type: 'paper'
  year?: number
  venue?: string
  doi?: string
  page_count?: number
}

type ContentSummary = BookSummary | MangaSeriesSummary | PaperSummary
```

MangaSeriesSummary 的 `reading_memory` 是 `MangaResumeSummary`：它必须明确 last-active Manga Chapter 与该章节的 locator。Series 本身仍不是 ReadingUnit；chapter 列表继续返回各章节自己的 ReadingMemorySummary。

### 7.3 Book detail

```ts
interface BookCore {
  id: ID
  collection_id: ID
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
  added_at: Timestamp
  updated_at: Timestamp
}

interface BookDetail {
  core: BookCore
  reading_unit: ReadingUnitDescriptor
  links: ContentLinks
  reading_memory?: ReadingMemorySummary
  origin: ContentOrigin
  metadata: MetadataState
  organization: OrganizationSummary
  access: AccessCapabilities
}
```

### 7.4 Manga detail

```ts
interface MangaChapterSummary {
  id: ID
  series_id: ID
  reading_unit: ReadingUnitDescriptor
  title?: string
  chapter_number: number
  volume_number?: number
  source_type: string
  page_count: number
  reading_memory?: ReadingMemorySummary
  links: {
    pages: URLPath
  }
}

interface MangaSeriesCore {
  id: ID
  collection_id: ID
  title: string
  title_original?: string
  author?: string
  artist?: string
  description?: string
  status?: string
  cover_url?: URLPath
  chapter_count: number
  added_at: Timestamp
  updated_at: Timestamp
}

interface MangaDetail {
  series: MangaSeriesCore
  chapters: MangaChapterSummary[]
  reading_memory?: MangaResumeSummary
  links: ContentLinks
  origin: ContentOrigin
  metadata: MetadataState
  organization: OrganizationSummary
  access: AccessCapabilities
}
```

### 7.5 Paper detail

```ts
interface PaperCitation {
  paper_id: ID
  cited_paper_doi?: string
  cited_paper_title: string
}

interface PaperCore {
  id: ID
  collection_id: ID
  title: string
  abstract?: string
  doi?: string
  arxiv_id?: string
  year?: number
  venue?: string
  cover_url?: URLPath
  page_count?: number
  authors: Person[]
  citations_count?: number
  added_at: Timestamp
  updated_at: Timestamp
}

interface PaperDetail {
  core: PaperCore
  reading_unit: ReadingUnitDescriptor
  links: ContentLinks
  reading_memory?: ReadingMemorySummary
  origin: ContentOrigin
  metadata: MetadataState
  organization: OrganizationSummary
  access: AccessCapabilities
}
```

### 7.6 Browse 与 detail target paths

```text
GET /api/v2/collections/{collection_id}/items?type=&page=&limit=&sort=
GET /api/v2/books/{book_id}
PUT /api/v2/books/{book_id}                              admin
GET /api/v2/books/{book_id}/cover
GET /api/v2/books/{book_id}/file
GET /api/v2/books/{book_id}/stream
GET /api/v2/manga/{series_id}
PUT /api/v2/manga/{series_id}                            admin
GET /api/v2/manga/{series_id}/cover
GET /api/v2/manga/{series_id}/chapters/{chapter_id}/pages
GET /api/v2/manga/{series_id}/chapters/{chapter_id}/pages/{page_index}
GET /api/v2/papers/{paper_id}
PUT /api/v2/papers/{paper_id}                            admin
GET /api/v2/papers/{paper_id}/cover
GET /api/v2/papers/{paper_id}/file
GET /api/v2/papers/{paper_id}/stream
GET /api/v2/papers/{paper_id}/citations
```

所有 detail/binary handler 必须从 item 反查 Collection access；仅依赖“列表里没展示”不够。

## 8. Reading Memory Schema

完整语义见 [reading-memory.md](./reading-memory.md)。本节定义 transport shape。

### 8.1 ReadingUnit 与 locator

```ts
interface ReadingUnitRef {
  type: ReadingUnitType
  id: ID
}

interface ContentRevisionRef {
  id: ID
  unit: ReadingUnitRef
}

interface LocatorBase {
  schema_version: 1
  content_revision_id: ID
}

interface EpubLocator extends LocatorBase {
  kind: 'epub_cfi'
  cfi: string
  href?: string
  location?: number
  percentage?: number
}

interface NormalizedPoint {
  x: number
  y: number
}

interface NormalizedRect extends NormalizedPoint {
  width: number
  height: number
}

interface PdfLocator extends LocatorBase {
  kind: 'pdf_page'
  page: number // 1-based
  point?: NormalizedPoint
  rect?: NormalizedRect
  quad_points?: NormalizedPoint[]
}

interface TextQuoteSelector {
  exact: string
  prefix?: string
  suffix?: string
}

interface TextLocator extends LocatorBase {
  kind: 'text_offset'
  char_offset: number // 0-based code-point offset
  scroll_ratio?: number
  quote?: TextQuoteSelector
}

interface MangaPageLocator extends LocatorBase {
  kind: 'manga_page'
  chapter_id: ID
  page_index: number // 0-based
  offset_x?: number
  offset_y?: number
}

type ReadingLocator =
  | EpubLocator
  | PdfLocator
  | TextLocator
  | MangaPageLocator

interface LocatorRange {
  start: ReadingLocator
  end: ReadingLocator
}

type AnnotationAnchor =
  | { type: 'point'; locator: ReadingLocator }
  | { type: 'range'; range: LocatorRange }
```

### 8.2 ReadingState 与 summary

```ts
type ReadingStatus = 'not_started' | 'in_progress' | 'finished'

interface ReadingState {
  id: ID
  user_id: ID
  unit: ReadingUnitRef
  status: ReadingStatus
  progress: number
  locator?: ReadingLocator
  started_at?: Timestamp
  finished_at?: Timestamp
  last_opened_at: Timestamp
  source_device_id: ID
  revision: Revision
  created_at: Timestamp
  updated_at: Timestamp
}

interface ReadingMemorySummary {
  state?: Pick<
    ReadingState,
    'status' | 'progress' | 'locator' | 'last_opened_at' | 'source_device_id' | 'updated_at'
  >
  bookmark_count: number
  annotation_count: number
}
```

### 8.3 Bookmark 与 Annotation

```ts
interface Bookmark {
  id: ID
  user_id: ID
  unit: ReadingUnitRef
  locator: ReadingLocator
  title?: string
  note?: string
  revision: Revision
  created_at: Timestamp
  updated_at: Timestamp
  deleted_at?: Timestamp
}

interface InkPoint extends NormalizedPoint {
  pressure?: number
  elapsed_ms?: number
}

interface InkStroke {
  points: InkPoint[]
  color: string
  width: number
}

interface InkPayload {
  strokes: InkStroke[]
}

type AnnotationAnchorStatus = 'valid' | 'migrated' | 'orphaned'

interface Annotation {
  id: ID
  user_id: ID
  unit: ReadingUnitRef
  kind: AnnotationKind
  anchor: AnnotationAnchor
  anchor_status: AnnotationAnchorStatus
  orphaned_reason?: string
  quote?: string
  body?: string
  color?: string
  ink?: InkPayload
  revision: Revision
  created_at: Timestamp
  updated_at: Timestamp
  deleted_at?: Timestamp
}
```

### 8.4 Mutation context

```ts
interface BaseMutationContext {
  device_id: ID
  client_mutation_id: string
}

type CreateMutationContext = BaseMutationContext

interface UpdateMutationContext extends BaseMutationContext {
  base_revision: Revision
}

interface UpsertMutationContext extends BaseMutationContext {
  base_revision: Revision | null // null means create only; conflicts if state already exists
}

interface PutReadingStateRequest {
  mutation: UpsertMutationContext
  state: {
    status: ReadingStatus
    progress: number
    locator?: ReadingLocator
    last_opened_at: Timestamp
  }
}

interface CreateBookmarkRequest {
  mutation: CreateMutationContext
  bookmark: {
    id: ID
    unit: ReadingUnitRef
    locator: ReadingLocator
    title?: string
    note?: string
  }
}

interface UpdateBookmarkRequest {
  mutation: UpdateMutationContext
  bookmark: {
    locator: ReadingLocator
    title?: string
    note?: string
  }
}

interface CreateAnnotationRequest {
  mutation: CreateMutationContext
  annotation: {
    id: ID
    unit: ReadingUnitRef
    kind: AnnotationKind
    anchor: AnnotationAnchor
    quote?: string
    body?: string
    color?: string
    ink?: InkPayload
  }
}

interface UpdateAnnotationRequest {
  mutation: UpdateMutationContext
  annotation: {
    kind: AnnotationKind
    anchor: AnnotationAnchor
    quote?: string
    body?: string
    color?: string
    ink?: InkPayload
  }
}

interface ReadingSession {
  id: ID
  user_id: ID
  unit: ReadingUnitRef
  content_revision_id: ID
  device_id: ID
  started_at: Timestamp
  ended_at?: Timestamp
  start_locator?: ReadingLocator
  end_locator?: ReadingLocator
  revision: Revision
}

interface CreateReadingSessionRequest {
  mutation: CreateMutationContext
  session: {
    id: ID
    unit: ReadingUnitRef
    content_revision_id: ID
    started_at: Timestamp
    start_locator?: ReadingLocator
  }
}

interface UpdateReadingSessionRequest {
  mutation: UpdateMutationContext
  session: {
    ended_at: Timestamp
    end_locator?: ReadingLocator
  }
}

interface DeleteReadingMemoryResourceRequest {
  mutation: UpdateMutationContext
}
```

Target DELETE endpoints 接受上述 JSON body；若具体客户端栈不可靠，可在 OpenAPI 落地时把同一字段映射到 `If-Match`、`Idempotency-Key` 与 `X-Reading-Device-ID` headers，但语义不得改变。

### 8.5 Revision conflict

```ts
interface RevisionConflict<TCurrent, TCandidate = unknown> {
  error: {
    code: 'revision_conflict'
    message: string
  }
  current: TCurrent
  candidate: TCandidate
  conflict_id?: ID
}
```

服务端不能因 progress 更大而自动判定写入“更新”。

### 8.6 ClientDevice

```ts
type ClientDeviceType = 'web' | 'ios' | 'android' | 'desktop' | 'ereader' | 'other'

interface ClientDeviceCapabilities {
  progress_sync: boolean
  bookmarks: boolean
  text_highlight: boolean
  text_note: boolean
  ink: boolean
  offline_changes: boolean
}

interface ClientDevice {
  id: ID
  user_id: ID
  name: string
  type: ClientDeviceType
  client_version?: string
  capabilities: ClientDeviceCapabilities
  last_seen_at: Timestamp
  created_at: Timestamp
}

interface RegisterClientDeviceRequest {
  name: string
  type: ClientDeviceType
  client_version?: string
  capabilities: ClientDeviceCapabilities
}
```

### 8.7 Change feed

```ts
type ReadingMemoryResourceType =
  | 'reading_state'
  | 'bookmark'
  | 'annotation'
  | 'reading_session'
  | 'reading_unit'

type ChangeOperation = 'upsert' | 'delete'

interface ReadingMemoryChange {
  resource_type: ReadingMemoryResourceType
  resource_id: ID
  operation: ChangeOperation
  revision: Revision
  changed_at: Timestamp
  source_device_id?: ID
  client_mutation_id?: string
  unit?: ReadingUnitRef
  resource?: ReadingState | Bookmark | Annotation | ReadingSession
}

interface ReadingMemoryChangeSet {
  cursor?: ChangeCursor
  next_cursor: ChangeCursor
  has_more: boolean
  changes: ReadingMemoryChange[]
}
```

delete event 可以省略 `resource`，但必须包含稳定 resource ID、unit（如仍可安全返回）和 tombstone revision。由客户端 mutation 产生的 change 必须同时返回 `source_device_id` 与 `client_mutation_id`；系统生成的失效/撤权事件可以省略二者。

### 8.8 Reading Memory target paths

Target endpoints：

```text
GET    /api/v2/reading-memory/states/{unit_type}/{unit_id}
PUT    /api/v2/reading-memory/states/{unit_type}/{unit_id}
GET    /api/v2/reading-memory/states?unit_type=&ids=
GET    /api/v2/reading-memory/bookmarks?unit_type=&unit_id=
POST   /api/v2/reading-memory/bookmarks
PUT    /api/v2/reading-memory/bookmarks/{bookmark_id}
DELETE /api/v2/reading-memory/bookmarks/{bookmark_id}
GET    /api/v2/reading-memory/annotations?unit_type=&unit_id=
POST   /api/v2/reading-memory/annotations
PUT    /api/v2/reading-memory/annotations/{annotation_id}
DELETE /api/v2/reading-memory/annotations/{annotation_id}
GET    /api/v2/reading-memory/sessions?unit_type=&unit_id=&page=&limit=
POST   /api/v2/reading-memory/sessions
PUT    /api/v2/reading-memory/sessions/{session_id}
GET    /api/v2/reading-memory/changes?cursor=&limit=
GET    /api/v2/reading-memory/devices
POST   /api/v2/reading-memory/devices
PUT    /api/v2/reading-memory/devices/{device_id}
```

## 9. Organization Schema

### 9.1 Tag

```ts
interface TagResource {
  id: ID
  collection_id: ID
  scope: TagScope
  owner_user_id?: ID
  name: string
  created_at: Timestamp
  updated_at: Timestamp
}

interface CreateTagRequest {
  scope: TagScope
  name: string
}

interface AssignTagRequest {
  tag_id: ID
}

interface TagAssignmentResource {
  tag_id: ID
  item: CatalogItemRef
  created_at: Timestamp
}
```

规则：

- `collection_id` 必填；Tag 不允许实例级 global scope。
- `personal` tag 的 owner 由认证用户确定，`owner_user_id` 必填。
- `collection_shared` tag 的 `owner_user_id` 为空。
- assignment.item 必须属于 Tag 的 Collection。
- Legacy global tag 需要按兼容契约拆分迁移，不能直接投影成合法 Target Tag。
- `name` 去掉首尾空白后长度为 1 到 120 个字符；同一 scope 下归一化名称冲突返回 `409 already_exists`。
- `personal` tag 只有 owner 可见、可用、可删。`collection_shared` tag 对能访问该 Collection 的用户可见；创建、分配、取消分配和删除需要该 Collection 的管理权限。
- 重复 assign 是幂等的，返回已有 assignment。

### 9.2 Shelf

```ts
interface ShelfResource {
  id: ID
  collection_id: ID
  owner_user_id: ID
  name: string
  description?: string
  visibility: ShelfVisibility
  item_count: number
  created_at: Timestamp
  updated_at: Timestamp
}

interface ShelfItemSummary {
  shelf_id: ID
  item: ContentSummary
  position: number
  added_at: Timestamp
}

interface ShelfDetail {
  shelf: ShelfResource
  items: ShelfItemSummary[]
}

interface CreateShelfRequest {
  name: string
  description?: string
  visibility?: ShelfVisibility
}

interface UpdateShelfRequest {
  name?: string
  description?: string
  visibility?: ShelfVisibility
}

interface AddShelfItemRequest {
  item: CatalogItemRef
  position?: number
}

interface ReorderShelfItemsRequest {
  ordered_items: CatalogItemRef[]
}
```

规则：

- 路径中的 `collection_id` 写入 Shelf，认证用户写入 `owner_user_id`；客户端不能伪造 owner。
- ShelfItem 必须存在且属于同一个 Collection。
- 重排是一个原子请求；列表中的每个 item 必须恰好出现一次。
- `collection_members` 不能绕过父 Collection access。
- `name` 规则与 Tag 相同；`visibility` 缺省为 `private`。
- 只有 owner 能修改、删除、增删 item 和重排。其他用户的 `private` Shelf 不可见，管理员也不例外。
- `position` 从 1 开始。缺省时追加到末尾；重复加入返回 `409 already_exists`。
- item 属于其他 Collection 时返回 `422 cross_collection_item`；调用者无权访问 item 所在 Collection 时返回 `404 not_found`。
- 重排列表与当前成员不一致时返回 `422 invalid_order`。

### 9.3 Organization target paths

Target endpoints：

```text
GET    /api/v2/collections/{collection_id}/shelves
POST   /api/v2/collections/{collection_id}/shelves
GET    /api/v2/collections/{collection_id}/shelves/{shelf_id}
PUT    /api/v2/collections/{collection_id}/shelves/{shelf_id}
DELETE /api/v2/collections/{collection_id}/shelves/{shelf_id}
POST   /api/v2/collections/{collection_id}/shelves/{shelf_id}/items
DELETE /api/v2/collections/{collection_id}/shelves/{shelf_id}/items/{item_type}/{item_id}
PUT    /api/v2/collections/{collection_id}/shelves/{shelf_id}/order

GET    /api/v2/collections/{collection_id}/tags
POST   /api/v2/collections/{collection_id}/tags
DELETE /api/v2/collections/{collection_id}/tags/{tag_id}
GET    /api/v2/collections/{collection_id}/tags/{tag_id}/items
POST   /api/v2/collections/{collection_id}/items/{item_type}/{item_id}/tags
DELETE /api/v2/collections/{collection_id}/items/{item_type}/{item_id}/tags/{tag_id}
GET    /api/v2/collections/{collection_id}/items/{item_type}/{item_id}/organization
```

响应：

| Endpoint | 成功响应 |
| --- | --- |
| `GET .../shelves` | `ListResponse<ShelfResource>` |
| `POST .../shelves` | `201 ShelfResource` |
| `GET .../shelves/{shelf_id}` | `ShelfDetail` |
| `PUT .../shelves/{shelf_id}` | `ShelfResource` |
| `POST .../shelves/{shelf_id}/items` | `201 ActionAck` |
| `PUT .../shelves/{shelf_id}/order` | `ShelfDetail` |
| `GET .../tags?scope=` | `ListResponse<TagResource>` |
| `POST .../tags` | `201 TagResource` |
| `GET .../tags/{tag_id}/items` | `ListResponse<ContentSummary>` |
| `POST .../items/{item_type}/{item_id}/tags` | `AssignTagRequest` -> `200 TagAssignmentResource` |
| `GET .../items/{item_type}/{item_id}/organization` | `OrganizationSummary` |
| 全部 `DELETE` | `204` |

列表使用 `page` 和 `limit`（默认 50，上限 100）。所有 Collection-scoped 路径先校验 Collection access，无法访问返回 `403`。Shelf / Tag 不属于路径中的 Collection 时返回 `404`，assign 时使用其他可访问 Collection 的 Tag 返回 `422 cross_collection_item`。

跨馆藏入口使用只读 projection：

```text
GET /api/v2/organization/shelves?collection_id=
GET /api/v2/organization/tags?collection_id=&scope=
```

Projection 返回 `ListResponse`，只包含当前用户有权看到的 Collection-scoped `ShelfResource` / `TagResource`，且每项仍携带 `collection_id`；创建、编辑、排序和 assignment 写入只走 Collection-scoped canonical path，不创建 global Shelf 或 global Tag identity。

## 10. Discovery Schema

### 10.1 Search

```ts
interface SearchQuery {
  q: string
  collection_ids?: ID[]
  types?: CatalogItemType[]
  tag_ids?: ID[]
  page?: number
  limit?: number
}

interface SearchResultItem {
  score: number
  item: ContentSummary
  highlights?: {
    field: string
    text: string
  }[]
}

interface SearchResponse {
  query: string
  results: SearchResultItem[]
  page: PageInfo
}
```

所有结果在服务端完成 Collection access filter；`total` 必须是过滤后的可见数量。

### 10.2 Continue reading

```ts
interface ContinueReadingItem {
  unit: ReadingUnitRef
  item: ContentSummary
  chapter?: MangaChapterSummary
  state: Pick<
    ReadingState,
    'status' | 'progress' | 'locator' | 'last_opened_at' | 'updated_at'
  >
}
```

Target paths：

```text
GET /api/v2/search?q=&collection_ids=&types=&tag_ids=&page=&limit=
GET /api/v2/discovery/continue-reading?page=&limit=
```

## 11. Binary 与阅读资源

### 11.1 Manga pages

```ts
interface MangaPagesResponse {
  chapter_id: ID
  page_count: number
  pages: Array<{
    page_index: number
    url: URLPath
  }>
}
```

### 11.2 Storage 边界

- 普通客户端依赖 ContentLinks 和 resource IDs，不依赖 path。
- Collection/source path 始终是 server/container-visible path，仅 admin 可见。
- 上传先进入 staging，再经过校验、导入、处理与发布。
- 派生资源写入 app-managed data root，不默认改写用户原始挂载目录。
- binary route 与 JSON detail 使用相同 Collection access policy。

### 11.3 最小 links

| 内容 | 必需/可选 links |
| --- | --- |
| book | detail、可选 cover/download/stream |
| manga | detail、可选 cover；chapter 提供 pages |
| paper | detail、可选 cover/download/stream/citations |

## 12. OPDS 定位

OPDS 是平台互操作能力，不是旧 Web 的附属接口。

Target 要求：

- feed 只返回当前用户可访问的 Collection 与内容；
- acquisition/cover link 指向受保护资源；
- Collection 仍是权限与分组边界，即便协议 UI 使用 catalog/feed 术语；
- OPDS 不暴露 source path 或 ops 状态；
- OPDS 认证、缓存和分页策略需要在正式 OpenAPI/interop 文档中独立定义。

## 13. Compatibility adapter 边界

本文只约束 Target transport，不复制 Current v1 映射。兼容 adapter 不得向 Target payload 泄漏 legacy alias、ops path 或未经迁移的 Shelf、Tag 与 opaque locator；完整转换规则由 [Legacy Compatibility](./legacy-compatibility.md) 单点维护，实现覆盖由 [Checklist](../delivery/checklist.md) 单点维护。

## 14. Target endpoint index

本节用于评审覆盖面，不能作为“已上线列表”。

| Capability | Target root |
| --- | --- |
| Auth | `/api/v2/auth` |
| Collections | `/api/v2/collections` |
| Catalog | `/api/v2/collections/{id}/items` |
| Book detail/read | `/api/v2/books` |
| Manga detail/read | `/api/v2/manga` |
| Paper detail/read | `/api/v2/papers` |
| Reading Memory | `/api/v2/reading-memory` |
| Shelf | `/api/v2/collections/{id}/shelves` |
| Tag | `/api/v2/collections/{id}/tags` |
| Organization aggregation | `/api/v2/organization` |
| Search | `/api/v2/search` |
| Jobs | `/api/v2/jobs` |
| OPDS | `/opds` |

实现顺序统一由 [Roadmap](../delivery/roadmap.md) 管理，本文只定义 transport 目标。

## 15. 相关文档

- 正式领域边界：[domain-model.md](./domain-model.md)
- Reading Memory 语义与同步规则：[reading-memory.md](./reading-memory.md)
- Current v1 映射与迁移：[legacy-compatibility.md](./legacy-compatibility.md)
- 服务端运行时：[../architecture/server-runtime.md](../architecture/server-runtime.md)
- 接入与处理生命周期：[../architecture/ingestion-processing.md](../architecture/ingestion-processing.md)
- 产品定义与仓库边界：[../product/definition.md](../product/definition.md)
