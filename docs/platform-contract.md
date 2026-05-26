# Platform Contract Draft

> 状态：Draft v0
>
> 目的：为当前仓库维护的 backend + web reference client，以及未来独立仓库中的 Android / iOS / 电子阅读器客户端，定义一套**产品内部平台契约**。
>
> 这不是 OpenAPI，也不是逐接口实现清单。它描述的是：
>
> - 这个产品的核心领域模型
> - 平台需要稳定提供的能力
> - 客户端应依赖哪些平台语义，而不是依赖当前 Web 实现
> - 当前实现距离目标平台契约还差什么

---

## 1. 这份文档定义的是什么

这里说的“平台契约”，不是指某个具体 HTTP endpoint 的参数表，而是指：

- 平台内部稳定存在的领域对象
- 这些对象之间的关系
- 客户端可依赖的能力面
- Web / 原生客户端 / 阅读器平台共享的概念边界

可以把它理解为：

`产品内部 API = 领域模型 + 能力模型 + 稳定语义`

更具体的 payload / envelope / interface schema，见 `docs/interface-schema.md`。

当前实现还不完整，所以本文档必须以**目标产品**为先，而不是以当前 handler 返回值为上限。

---

## 2. 北极星目标

从产品整体看，这个平台最终要稳定提供这些能力：

- 内容接入：挂载、上传、导入、清洗、处理、发布
- 内容编目：library、catalog、content summary、content detail
- 内容访问：cover、download、inline reading、page list、OPDS acquisition
- 阅读延续：progress、bookmark、continue reading
- 内容组织：tag、shelf、metadata override
- 内容发现：search、facet、recent / continue reading
- 运维管理：scan、metadata refresh、library management
- 多端接入：Web、原生客户端、电子阅读器平台依赖同一套核心语义

这意味着：

- 当前 Web 页面不是唯一参照物
- 当前数据库 struct 也不是最终产品对象的直接映射
- 平台能力必须优先从“长期多端产品”反推
- 平台服务的是用户自带内容，而不是平台托管内容目录

---

## 3. 平台分层

平台可以抽象为四层：

### 领域层

稳定定义“这个产品里有哪些对象”：

- user
- library
- ingestion source
- catalog item
- reading unit
- reading state
- organization state
- metadata state
- discovery state
- operations state

### 能力层

稳定定义“平台能做什么”：

- ingest
- browse
- inspect
- acquire
- read
- sync reading state
- organize
- enrich metadata
- discover
- operate / administer

### 传输层

当前主要有两种：

- REST + JWT
- OPDS + Basic Auth

传输层可以演进，但不应破坏领域层和能力层的稳定语义。

### 客户端层

- Web reference client
- iOS client
- Android client
- 电子阅读器平台客户端

客户端可以有不同 UI，但都应消费同一套平台语义。

---

## 4. 客户端能力矩阵

| 客户端类型 | 主要协议 | 必须稳定依赖的能力 | 初期不必强求 |
|---|---|---|---|
| Web reference client | REST + JWT | 全量 ingest / browse / detail / read / organize / admin | 无 |
| iOS client | REST + JWT | browse / detail / read / progress / bookmark / download | admin、完整 metadata 编辑 |
| Android client | REST + JWT | browse / detail / read / progress / bookmark / download | admin、完整 metadata 编辑 |
| 电子阅读器平台 | OPDS 优先，必要时补 REST | acquisition、catalog、cover、基础 discoverability | 复杂组织能力、运维管理 |

额外原则：

- Web 可以最先吃到所有能力
- 原生客户端不应被迫依赖 Web 私有字段
- 电子阅读器平台至少要能通过 OPDS 正常浏览与获取内容

---

## 5. 核心领域模型

这部分是平台契约的中心。客户端不应该从数据库结构或前端局部实现去猜这些对象，而应该以此为准。

### 5.1 User

`User` 是身份主体，不只是登录名。

最小语义：

- `id`
- `username`
- `role`
- `email`

相关能力：

- 认证
- 授权
- library access
- reading state ownership
- shelf ownership

### 5.2 Library

`Library` 是：

- 导入根
- 用户内容来源的逻辑归属地
- 权限边界
- 浏览上下文
- 运维对象

最小语义：

- `id`
- `name`
- `type`
- `scan_mode`

运维扩展语义：

- `path`
- `writable`
- `import_policy`
- `metadata_auto_fetch`
- `metadata_provider_order`
- `image_provider_order`
- scan status
- item count
- last scan time

约束：

- `path` 属于管理面信息，不应成为普通客户端主依赖字段

### 5.3 IngestionSource

`IngestionSource` 表示内容从哪里进入平台。

当前应至少覆盖三类：

- watch-mounted directory
- upload staging
- manual import source

最小语义：

- `id`
- `library_id`
- `mode`
- `root_path`
- `writable`
- `import_policy`

约束：

- `root_path` 只属于 admin / ops 语义
- 普通客户端依赖的是结果内容和 jobs，不依赖宿主机路径

### 5.4 CatalogItem

`CatalogItem` 是用户在目录、搜索、书架、详情中看到的“内容对象”。

当前产品里有三类：

- `book`
- `manga`
- `paper`

它是**浏览与组织对象**，未必直接等于“阅读进度对象”。

### 5.5 ReadingUnit

`ReadingUnit` 是阅读状态真正附着的对象。

当前应明确区分：

- `book`
- `manga_chapter`
- `paper`

说明：

- `book` 在目录里和阅读里是同一个对象
- `paper` 在目录里和阅读里是同一个对象
- `manga` 在目录里是系列，但阅读状态属于 `manga_chapter`

这是未来多端必须稳定的语义，不应依赖客户端自己猜。

### 5.6 ContentAsset

`ContentAsset` 表示平台为内容提供的可访问资源，不等于数据库中的文件路径。

资产类型至少包括：

- `cover`
- `download`
- `stream`
- `page_list`
- `page_image`
- `opds_acquisition`

约束：

- 客户端依赖的是 asset 语义，不是本地磁盘布局
- 所有 asset 都来源于用户自带文件或系统为其生成的派生物

### 5.7 ReadingState

`ReadingState` 是用户与 `ReadingUnit` 的关系对象。

包含：

- progress
- position
- started state
- finished state
- updated timestamp

目标上它应同时支撑：

- detail 页继续阅读
- dashboard continue reading
- list / shelf / search 的进度摘要
- 多端同步

### 5.8 Bookmark

`Bookmark` 是用户在 `ReadingUnit` 上的命名锚点。

包含：

- target reading unit
- position
- optional note
- created timestamp

约束：

- `Bookmark.position` 必须与同类型 `ReadingState.position` 兼容

### 5.9 MetadataState

`MetadataState` 不是一堆平铺字段，而是“内容的外部知识状态”。

最小语义：

- source
- locked
- external identifiers
- rating summary, when the provider exposes a stable public score/count

未来应支持：

- last refreshed at
- override state
- refresh status

### 5.10 OrganizationState

`OrganizationState` 表示内容如何被用户组织。

至少包括：

- tags
- shelf memberships

目标上它应成为 summary / detail 的可嵌入摘要，而不是永远只能靠额外接口拼。

### 5.11 DiscoveryState

`DiscoveryState` 是平台为“发现内容”准备的派生层。

至少包括：

- searchable summary
- search score
- facet fields
- continue reading candidates
- recent additions / recent activity

### 5.12 OperationsState

`OperationsState` 是平台的后台运维状态层。

至少包括：

- scan request / scan job
- import / upload request / job
- normalize / derivative / indexing job
- metadata refresh request / job

当前实现已经有一层基础 job 模型，覆盖手动 scan、自动 scan / watcher rescan、upload、manual import、手动 metadata refresh，以及 `thumbnail` / `text_extract` processing job，并补了 stage / progress / source / target runtime。
Workbench 现已把 ingest / processing 分开展示；更复杂 intake、cancel 和派生资源清理策略仍未完全收敛。

---

## 6. 平台能力模型

这部分定义的是“平台必须提供哪些内部能力面”。HTTP 只是其中一种承载方式。

### 6.1 Identity Capability

负责：

- login
- refresh
- current user
- role awareness

稳定输出对象：

- `TokenPair`
- `CurrentUser`

### 6.2 Ingestion Capability

负责：

- source registration
- upload intake
- scan intake
- import policy enforcement
- duplicate / conflict detection
- normalize / derivative / publish pipeline

稳定输出对象：

- `IngestionSource`
- `ImportJob`
- `QuarantineEntry`
- `DerivedAsset`

### 6.3 Catalog Capability

负责：

- library listing
- content listing
- summary rendering inputs
- type-specific browse views

稳定输出对象：

- `LibrarySummary`
- `ContentSummary`

### 6.4 Detail Capability

负责：

- 获取单个 catalog item 的完整理解信息
- 提供继续阅读、组织、访问资源的上下文

稳定输出对象：

- `ContentDetail`

### 6.5 Reading Access Capability

负责：

- cover 访问
- raw file download
- inline stream
- manga page list / page image
- OPDS acquisition

稳定输出对象：

- `ContentLinks`
- `AccessCapabilities`

### 6.6 Reading Continuity Capability

负责：

- get progress
- update progress
- batch progress
- bookmark CRUD
- continue reading target 计算

稳定输出对象：

- `ReadingState`
- `Bookmark`
- `ResumeState`

### 6.7 Organization Capability

负责：

- tag CRUD
- content tagging
- shelf CRUD
- shelf membership

稳定输出对象：

- `Tag`
- `Shelf`
- `ShelfItem`
- `OrganizationSummary`

### 6.8 Metadata Capability

负责：

- metadata display
- metadata refresh
- metadata lock / override

稳定输出对象：

- `MetadataState`
- `MetadataProvenance`

### 6.9 Discovery Capability

负责：

- cross-type search
- future search facets
- future continue reading / recent activity feeds

稳定输出对象：

- `SearchResult`
- `SearchResultSummary`

### 6.10 Operations Capability

负责：

- library scan trigger
- job acknowledgement
- future job status tracking
- ingest / storage / processing observability

稳定输出对象：

- `ScanRequestAck`
- future `JobState`

---

## 7. 目标上的通用资源模板

为了让各类内容在多端里能稳定拼装，平台需要提供一组通用模板。

### 7.1 AccessCapabilities

```json
{
  "can_read": true,
  "can_download": true,
  "stream_mode": "inline",
  "protocols": ["rest", "opds"]
}
```

说明：

- `stream_mode` 可取：
  - `inline`
  - `page_list`
  - `download_only`
- `protocols` 用于表达该内容可通过哪些接入层被消费

### 7.2 ContentLinks

```json
{
  "cover": "/api/v1/books/book-id/cover",
  "download": "/api/v1/books/book-id/file",
  "stream": "/api/v1/books/book-id/stream",
  "detail": "/api/v1/books/book-id"
}
```

说明：

- 未来客户端更适合依赖 links，而不是自己拼接 URL
- 当前实现多数链接仍靠客户端硬编码路由规则

### 7.3 ResumeState

```json
{
  "progress": 0.42,
  "is_finished": false,
  "position": "{\"page\":10}",
  "updated_at": "2026-04-20T10:00:00Z"
}
```

说明：

- 它是 `ReadingState` 的嵌入式视图
- 适合出现在 detail、dashboard、search、shelf 等场景

### 7.4 MetadataProvenance

```json
{
  "source": "crossref",
  "locked": false
}
```

未来可扩展：

- `last_refreshed_at`
- `override_state`
- `external_ids`

### 7.5 OrganizationSummary

```json
{
  "tags": [
    { "id": "tag-id", "name": "ML" }
  ],
  "shelves": [
    { "id": "shelf-id", "name": "Favorites" }
  ]
}
```

说明：

- 当前实现中 tags / shelves 大多通过独立接口获取
- 目标上 detail payload 应允许在需要时嵌入组织摘要

### 7.6 ContentOrigin

```json
{
  "kind": "user_supplied",
  "ingestion_mode": "watch_folder",
  "is_managed_copy": false
}
```

说明：

- 当前产品中的内容默认都应属于 `user_supplied`
- 内容可以来自挂载目录、上传链路或手动导入
- 这个 block 用于提醒客户端：平台管理的是用户内容，不是平台自带资源

### 7.7 Target Summary Template

```json
{
  "id": "content-id",
  "type": "book",
  "library_id": "library-id",
  "title": "title",
  "cover_url": "/api/v1/...",
  "primary_text": "author",
  "secondary_text": "epub · 320 pages",
  "resume": {
    "progress": 0.42,
    "is_finished": false
  },
  "metadata": {
    "source": "google_books",
    "locked": false
  },
  "access": {
    "can_read": true,
    "can_download": true,
    "stream_mode": "inline"
  }
}
```

### 7.8 Target Detail Template

```json
{
  "core": {},
  "links": {},
  "resume": {},
  "metadata": {},
  "organization": {},
  "access": {}
}
```

当前实现还没有完全采用这种 envelope，但后续演进应朝这个方向靠拢，并优先通过新增字段兼容旧客户端。

---

## 8. 全局约定

### 认证

- 受保护的 REST API 使用 JWT Bearer Token
- `Authorization: Bearer <access_token>` 是首选方式
- 当前后端允许 `?token=` query 参数访问受保护资源
- `?token=` 仅作为浏览器流式资源和嵌入式资源的兼容方案，不应成为原生客户端首选
- OPDS 使用 HTTP Basic Auth

### 时间格式

- 所有时间字段默认使用 RFC3339 字符串
- 客户端不得依赖本地时区推断服务端语义

### 错误格式

- 当前通用错误体为：

```json
{
  "error": "message"
}
```

- 客户端应假设 `error` 是面向人类可读的短错误文本
- 后续如果扩展错误码，应以新增字段方式实现，而不是替换 `error`

### ID 语义

- 所有资源 ID 都应被视为 opaque string
- 客户端不得推断 ID 的生成方式、顺序或可排序性

### 命名约定

- JSON 字段使用 `snake_case`
- 布尔字段使用明确语义名，如 `is_finished`、`is_public`

### 分页约定

目标上，所有列表型接口都应走统一分页 envelope：

```json
{
  "data": [],
  "total": 0,
  "page": 1,
  "limit": 20
}
```

当前实现尚未完全统一，详见本文档最后的“当前差距”。

---

## 9. 枚举与标识模型

### 9.1 LibraryType

- `book`
- `manga`
- `paper`

### 9.2 CatalogItemType

- `book`
- `manga`
- `paper`

### 9.3 ReadingUnitType

- `book`
- `manga_chapter`
- `paper`

说明：

- `manga` 代表“漫画系列”这一浏览/组织对象
- `manga_chapter` 代表“漫画章节”这一阅读状态对象

### 9.4 ReaderCapability

这不是当前 API 字段，但未来 summary / detail payload 推荐显式暴露的能力集合：

- `read`
- `download`
- `bookmark`
- `tag`
- `shelf`
- `metadata_edit`

---

## 10. 核心资源模型

以下模型是“客户端真正需要稳定依赖的对象”，不是当前 Go struct 的逐字段镜像。

### 10.1 Auth

#### TokenPair

```json
{
  "access_token": "jwt",
  "refresh_token": "uuid-or-token",
  "expires_in": 900
}
```

语义：

- `access_token`：短期访问令牌
- `refresh_token`：刷新令牌
- `expires_in`：access token 剩余秒数

稳定要求：

- 客户端只依赖字段语义，不依赖 token 内部编码格式
- refresh 机制必须对 Web 与原生客户端同样适用

#### CurrentUser

```json
{
  "id": "user-id",
  "username": "name",
  "email": "optional@example.com",
  "role": "admin",
  "created_at": "2026-04-20T10:00:00Z"
}
```

最低稳定字段：

- `id`
- `username`
- `role`

### 10.2 Library

#### LibrarySummary

```json
{
  "id": "library-id",
  "name": "Books",
  "type": "book",
  "scan_mode": "auto",
  "created_at": "2026-04-20T10:00:00Z"
}
```

当前实现还会返回：

- `path`
- `writable`
- `import_policy`
- `metadata_auto_fetch`
- `metadata_provider_order`
- `image_provider_order`

约束：

- `path` 属于运维信息，不应成为普通客户端依赖字段
- 非 admin 客户端不应以 `path` 作为任何功能前提
- `metadata_provider_order` 与 `image_provider_order` 属于 library-admin / ops 语义，不应被普通阅读客户端误当成必需字段

#### ScanRequestAck

当前 `POST /libraries/:id/scan` 返回：

```json
{
  "status": "queued",
  "job_id": "job-id",
  "resource_id": "library-id"
}
```

稳定要求：

- 当前可将其视为轻量 ack
- 保留“立即返回 ack”这一行为
- `job_id` 应稳定可用于后续 job status 跟踪

### 10.3 Content Summary

目标上，所有内容类型都应有统一的 summary 形态。当前实现还未完全达到。

#### Target ContentSummary

```json
{
  "id": "content-id",
  "type": "book",
  "library_id": "library-id",
  "title": "title",
  "cover_url": "/api/v1/...",
  "primary_text": "author or equivalent",
  "secondary_text": "format / year / chapter_count / venue",
  "resume": {
    "progress": 0.42,
    "is_finished": false
  },
  "metadata": {
    "source": "google_books",
    "locked": false
  },
  "access": {
    "can_read": true,
    "can_download": true,
    "stream_mode": "inline"
  }
}
```

说明：

- `primary_text` 和 `secondary_text` 是平台中立的展示槽位，不要求所有客户端照搬显示
- `resume` 是可选嵌入字段，用于 dashboard / list / search / shelf
- `access` 与 `metadata` 是推荐嵌入块

### 10.4 Book

#### BookSummary

推荐最小字段：

- `id`
- `library_id`
- `title`
- `author`
- `format`
- `cover_url`
- `file_size`
- `page_count`
- `metadata_source`
- `metadata_ref`
- `rating_average`
- `rating_count`
- `metadata_locked`
- `added_at`
- `updated_at`

#### BookDetail

```json
{
  "core": {
    "id": "book-id",
    "library_id": "library-id",
    "title": "title",
    "author": "author",
    "publisher": "publisher",
    "isbn": "isbn",
    "description": "description",
    "format": "epub",
    "file_size": 12345,
    "cover_url": "/api/v1/books/book-id/cover",
    "page_count": 320,
    "rating_average": 8.6,
    "rating_count": 1200,
    "publish_date": "2024-01-01",
    "language": "zh",
    "added_at": "2026-04-20T10:00:00Z",
    "updated_at": "2026-04-20T10:00:00Z"
  },
  "links": {
    "cover": "/api/v1/books/book-id/cover",
    "download": "/api/v1/books/book-id/file",
    "stream": "/api/v1/books/book-id/stream"
  },
  "resume": {
    "progress": 0.42,
    "is_finished": false
  },
  "metadata": {
    "source": "google_books",
    "external_ids": {
      "google_books": "volume-id"
    },
    "rating_average": 8.6,
    "rating_count": 1200,
    "rating_scale": 10,
    "locked": false
  },
  "organization": {
    "tags": [],
    "shelves": []
  },
  "access": {
    "can_read": true,
    "can_download": true,
    "stream_mode": "inline"
  }
}
```

稳定要求：

- `format` 必须稳定表达阅读/下载格式
- `metadata.locked` 必须保留明确语义
- 客户端不得依赖内部 `file_path`

### 10.5 Manga

#### MangaSeriesSummary

最小稳定字段：

- `id`
- `library_id`
- `title`
- `title_original`
- `author`
- `artist`
- `status`
- `cover_url`
- `chapter_count`
- `metadata_source`
- `metadata_locked`

#### MangaSeriesDetail

目标返回形态应固定为：

```json
{
  "series": {
    "id": "series-id",
    "library_id": "library-id",
    "title": "series title",
    "title_original": "optional",
    "author": "optional",
    "artist": "optional",
    "description": "optional",
    "status": "ongoing"
  },
  "chapters": [
    {
      "id": "chapter-id",
      "series_id": "series-id",
      "title": "第001话",
      "chapter_number": 1,
      "volume_number": 1,
      "source_type": "zip",
      "page_count": 20
    }
  ],
  "links": {
    "cover": "/api/v1/manga/series-id/cover",
    "detail": "/api/v1/manga/series-id"
  },
  "metadata": {
    "source": "bangumi",
    "locked": false
  },
  "organization": {
    "tags": [],
    "shelves": []
  },
  "access": {
    "can_read": true,
    "can_download": false,
    "stream_mode": "page_list"
  }
}
```

稳定要求：

- `manga` 是组织对象
- `manga_chapter` 是阅读状态对象
- 客户端不应混淆两者

### 10.6 Paper

#### PaperSummary

推荐最小字段：

- `id`
- `library_id`
- `title`
- `year`
- `venue`
- `doi`
- `cover_url`
- `page_count`
- `metadata_source`
- `metadata_locked`

#### PaperDetail

```json
{
  "core": {
    "id": "paper-id",
    "library_id": "library-id",
    "title": "paper title",
    "abstract": "abstract",
    "doi": "10.xxxx/...",
    "arxiv_id": "1234.5678",
    "year": 2024,
    "venue": "conference",
    "cover_url": "/api/v1/papers/paper-id/cover",
    "page_count": 12,
    "authors": [
      {
        "id": "author-id",
        "paper_id": "paper-id",
        "name": "author name",
        "affiliation": "optional",
        "position": 1
      }
    ],
    "citations_count": 12,
    "added_at": "2026-04-20T10:00:00Z",
    "updated_at": "2026-04-20T10:00:00Z"
  },
  "links": {
    "cover": "/api/v1/papers/paper-id/cover",
    "download": "/api/v1/papers/paper-id/file",
    "stream": "/api/v1/papers/paper-id/stream",
    "citations": "/api/v1/papers/paper-id/citations"
  },
  "resume": {
    "progress": 0.42,
    "is_finished": false
  },
  "metadata": {
    "source": "crossref",
    "locked": false
  },
  "organization": {
    "tags": [],
    "shelves": []
  },
  "access": {
    "can_read": true,
    "can_download": true,
    "stream_mode": "inline"
  }
}
```

#### PaperCitation

```json
{
  "paper_id": "paper-id",
  "cited_paper_doi": "10.xxxx/...",
  "cited_paper_title": "title"
}
```

稳定要求：

- `authors` 在 detail 场景中应可依赖
- citations 可独立拉取，不应强制塞入 detail payload

### 10.7 ReadingState

```json
{
  "content_type": "book",
  "content_id": "content-id",
  "progress": 0.42,
  "position": "{\"page\":10}",
  "is_finished": false,
  "started_at": "2026-04-20T10:00:00Z",
  "finished_at": null,
  "updated_at": "2026-04-20T10:00:00Z"
}
```

稳定要求：

- `progress` 为 `0.0 ~ 1.0`
- `position` 当前是“字符串化 JSON”
- 未来即使修改 transport，也必须保留内部 position schema 语义
- 当记录不存在时，平台应返回该内容的空 reading state，而不是 404

#### BatchReadingStateMap

```json
{
  "content-id-1": {
    "content_type": "book",
    "content_id": "content-id-1",
    "progress": 0.42,
    "position": "{\"cfi\":\"...\"}",
    "is_finished": false
  }
}
```

稳定要求：

- key 必须是 `content_id`
- value 必须与单个 `ReadingState` 语义一致

### 10.8 Bookmark

```json
{
  "id": "bookmark-id",
  "content_type": "book",
  "content_id": "content-id",
  "position": "{\"page\":10}",
  "note": "optional",
  "created_at": "2026-04-20T10:00:00Z"
}
```

稳定要求：

- `position` 的内部 schema 必须和同内容类型的 reading state position 保持兼容
- `note` 可选

### 10.9 Tag

```json
{
  "id": "tag-id",
  "name": "Machine Learning"
}
```

稳定要求：

- `name` 应被视为用户可见主标识
- tag 与内容的关联由独立能力管理

### 10.10 Shelf

#### Shelf

```json
{
  "id": "shelf-id",
  "user_id": "user-id",
  "name": "Favorites",
  "description": "optional",
  "is_public": false,
  "created_at": "2026-04-20T10:00:00Z"
}
```

#### ShelfItem

```json
{
  "content_type": "book",
  "content_id": "content-id",
  "position": 1
}
```

#### Target ShelfDetail

```json
{
  "shelf": {
    "id": "shelf-id",
    "name": "Favorites"
  },
  "items": [
    {
      "content_type": "book",
      "content_id": "content-id",
      "position": 1
    }
  ]
}
```

稳定要求：

- `GET /shelves/:id` 应固定返回 `{ shelf, items }`
- 客户端不应假设 `items` 被拍平在 shelf 根对象上

### 10.11 Search

#### Target SearchResponse

```json
{
  "query": "deep learning",
  "results": [
    {
      "id": "content-id",
      "type": "paper",
      "score": 1.23,
      "summary": {
        "title": "paper title",
        "primary_text": "authors",
        "secondary_text": "venue · 2024"
      }
    }
  ],
  "total": 10,
  "page": 1,
  "limit": 20
}
```

稳定要求：

- `query`
- `results`
- `total`
- `page`
- `limit`

这层 envelope 应稳定；结果项内容允许逐步增强。

---

## 11. Position Schema Draft

当前平台使用 `position: string` 传输位置，里面承载 JSON。未来多端共享的关键不是这个 string 包装本身，而是内部 JSON schema。

### 11.1 book + epub

```json
{
  "kind": "epub_cfi",
  "cfi": "epubcfi(...)"
}
```

当前实现近似：

```json
{
  "cfi": "epubcfi(...)"
}
```

### 11.2 book + pdf

```json
{
  "kind": "pdf_page",
  "page": 10
}
```

### 11.3 paper + pdf

```json
{
  "kind": "pdf_page",
  "page": 10
}
```

### 11.4 book + txt

```json
{
  "kind": "scroll_ratio",
  "scroll_ratio": 0.42
}
```

### 11.5 manga_chapter

```json
{
  "kind": "page_index",
  "page_index": 12
}
```

稳定要求：

- 同一 `reading_unit_type + format` 组合的 position schema 必须稳定
- 新客户端不能通过猜字段来推断位置类型
- 如果未来为 schema 加 `kind`，应兼容现有无 `kind` 载荷

---

## 12. 二进制资源访问契约

### Covers

- `GET /books/:id/cover`
- `GET /manga/:id/cover`
- `GET /papers/:id/cover`

语义：

- 返回可直接展示的封面资源
- 客户端不应假设返回格式恒定为 jpeg，但可以假设它是可显示图片

### Download

- `GET /books/:id/file`
- `GET /papers/:id/file`

语义：

- 带 `Content-Disposition: attachment`
- 供原始文件下载

### Inline Stream

- `GET /books/:id/stream`
- `GET /papers/:id/stream`

语义：

- 供内联阅读
- 不应强制下载

### Manga Pages

- `GET /manga/:seriesId/chapters/:chapterId/pages`
- `GET /manga/:seriesId/chapters/:chapterId/pages/:n`

语义：

- 先取页列表，再按页取图
- `pages` 数组里的 URL 应被视为 opaque path

### 鉴权规则

- 客户端应优先使用 Authorization Header
- 浏览器受限资源加载时可使用 `?token=`
- 若未来引入短期 signed URL，也应以新增机制形式补充，而不是破坏现有 Bearer 方式

---

## 13. OPDS 契约定位

OPDS 在这个项目里不是“附属兼容功能”，而是电子阅读器生态的重要接口层。

当前已存在：

- `GET /opds/v1.2/catalog.xml`
- Basic Auth

长期要求：

- OPDS 的存在应被视为正式平台能力
- 书籍 acquisition 必须稳定
- 后续搜索、分类导航、客户端兼容性测试应围绕真实阅读器使用场景推进

---

## 14. 当前实现与目标契约的主要差距

这些差距不是抽象问题，而是当前最需要收敛的工程点。

### 1. 分页不统一

- `books` 列表已分页
- `manga` 列表当前直接返回数组
- `papers` 列表当前直接返回数组

目标：

- 三类列表与 search 使用统一分页 envelope

### 2. Search 结果过薄

当前只返回：

- `id`
- `type`
- `score`

结果是客户端要做大量补请求才能渲染。

目标：

- Search result 自带可展示 summary

### 3. Shelf detail 契约不一致

后端当前返回：

```json
{
  "shelf": {...},
  "items": [...]
}
```

而前端类型仍更接近拍平对象。

目标：

- 固定采用 `{ shelf, items }`

### 4. Position schema 只是“隐式约定”

当前 `position` 内部 JSON 结构只有读代码才能知道。

目标：

- position schema 文档化
- 新客户端可直接按文档实现

### 5. Web 专属实现影响平台抽象

当前客户端辅助函数和 token 存储方式有明显 Web 假设。

目标：

- 把 Web 专属实现留在 Web 层
- 把 auth / file access / reading continuity 契约上移为平台层文档

### 6. Library payload 夹带运维字段

当前客户端能直接拿到 `path`。

目标：

- 明确哪些字段属于 admin/ops
- 普通客户端不依赖文件系统信息

### 7. OPDS 还处在 baseline 状态

当前有基础 feed，但缺：

- 搜索
- 分类导航
- 客户端兼容性验证

目标：

- 让 OPDS 成为可依赖的阅读器生态接口

### 8. 当前 detail payload 缺少通用拼装件

目前 detail payload 主要还是平铺字段。

目标：

- 可逐步新增 `links`
- 可逐步新增 `resume`
- 可逐步新增 `origin`

### 9. 自托管内容接入与服务端存储约定还不够清楚

当前文档更偏客户端契约，但以下服务端边界也必须稳定：

- 内容来自用户自备文件，而不是平台目录
- library path 使用 container-visible 路径
- app-managed data root 与 user content roots 分离
- scan / upload / import / processing 共用可追踪 job flow

目标：

- 用单独文档明确 server runtime / storage / mount contract
- 让 admin、scanner、uploader、processor 围绕同一套语义工作
- 可逐步新增 `metadata`
- 可逐步新增 `organization`
- 可逐步新增 `access`

这样未来 Android / iOS / 阅读器客户端就不必自己从多个接口手动拼 detail 视图。

### 9. 领域对象和传输对象还没有明确分层

当前很多返回值更像“数据库记录直接出接口”。

目标：

- 明确 `CatalogItem`、`ReadingUnit`、`ReadingState`、`MetadataState` 等平台对象
- 让 transport payload 成为这些对象的视图，而不是数据库表的投影

---

## 15. 演进策略

为了从当前实现平滑走向目标平台契约，建议按以下顺序演进：

1. 先文档化目标模型
2. 再统一分页与 search result summary
3. 再为 detail payload 补 `links / resume / metadata / organization / access`
4. 再引入正式的 operations job model
5. 最后再做客户端特化优化

原则：

- 优先新增，不直接破坏旧字段
- 让 Web reference client 成为第一批消费新契约的客户端
- 再让未来独立客户端按文档接入

---

## 16. 与 backlog 的关系

本文档对应 `docs/todo.md` 中这些方向：

- 仓库边界与平台契约
- 内容建模与 API 整理
- 客户端接入文档
- OPDS 扩展

后续如果实现与本文档发生偏离，应优先更新文档，再决定是修实现还是调整契约。
