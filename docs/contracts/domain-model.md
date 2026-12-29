---
status: normative
scope: target
owner: platform
last_verified: "2026-12-29"
supersedes:
  - docs/platform-contract.md
---

# 平台领域模型

本文定义 `xrxtzz_reader` 的正式产品语言、领域边界和跨客户端不变量。它描述的是平台要收敛到的目标契约，不是当前 Go struct、SQLite 表或 Web 路由的逐字翻译。

> 实现边界：文中标记为 **Target** 的对象与规则可能尚未实现。当前可用的 `/api/v1` 行为统一记录在 [legacy-compatibility.md](./legacy-compatibility.md)，目标传输结构见 [api-schema.md](./api-schema.md)。

## 1. 模型阅读方式

本文全部正文都是 **Target**：backend、Web 与独立客户端共同对齐的正式产品模型。它不记录当前完成度；Current v1 实现事实只在 [Legacy Compatibility](./legacy-compatibility.md) 维护，交付状态只在 [Checklist](../delivery/checklist.md) 维护。

本文的 TypeScript 片段只表达领域对象的语义属性与不变量，不是 JSON wire schema。字段 optionality、projection 命名、request/response 和 endpoint 只由 [API Schema](./api-schema.md) 定义。

## 2. 正式术语

| 正式术语 | 定义 |
| --- | --- |
| `Collection` / 馆藏 | 内容接入、权限、浏览和运维的顶层边界 |
| `CatalogItem` / 内容条目 | 馆藏中可被发现、组织和进入详情页的对象 |
| `ReadingUnit` / 阅读单元 | 可以独立定位进度和打开阅读器的最小对象：book、paper、manga chapter |
| `Reading Memory` / 阅读记忆 | 某用户围绕某阅读单元积累的进度、书签、标注与同步状态 |
| `Shelf` / 书架 | 某用户在**单一馆藏内**维护的有序精选子集 |
| `Tag` / 标签 | 内容的筛选维度，不是容器，也不是书架的别名 |
| `CollectionSource` / 馆藏来源 | 持续存在、服务器可见且向馆藏提供用户内容的位置配置 |
| `IntakeChannel` / 接入渠道 | 一次接入请求或 Job 的触发来源，不是持久化路径配置 |
| `Job` / 后台任务 | 扫描、导入、处理、元数据刷新等长操作的可观察状态 |

正式产品文案、目标 API 和新文档统一使用 `Collection`。`Library` 只允许出现在以下位置：

1. `/api/v1/libraries` 等现有兼容路径；
2. Go / SQLite 中尚未迁移的类型名、表名和字段名；
3. 明确标注为 legacy 的迁移说明。

不得同时向用户呈现“Collection”和“Library”两个平级容器，也不得通过新增 `collections` 表复制现有 `libraries` 身份。

## 3. 领域关系

```mermaid
erDiagram
    USER ||--o{ COLLECTION_ACCESS : receives
    COLLECTION ||--o{ COLLECTION_ACCESS : grants
    COLLECTION ||--o{ COLLECTION_SOURCE : ingests_from
    COLLECTION ||--o{ JOB : owns
    COLLECTION ||--o{ CATALOG_ITEM : contains
    COLLECTION ||--o{ SHELF : scopes
    COLLECTION ||--o{ TAG : scopes
    USER ||--o{ SHELF : owns
    USER o|--o{ TAG : may_own
    SHELF ||--o{ SHELF_ITEM : orders
    CATALOG_ITEM ||--o{ SHELF_ITEM : appears_in
    CATALOG_ITEM ||--|{ READING_UNIT : exposes
    CATALOG_ITEM ||--o{ CONTENT_ASSET : exposes
    READING_UNIT ||--o{ CONTENT_REVISION : versions
    CONTENT_REVISION ||--o{ CONTENT_ASSET : materializes
    USER ||--o{ READING_MEMORY : owns
    READING_UNIT ||--o{ READING_MEMORY : anchors
    CATALOG_ITEM ||--o{ TAG_ASSIGNMENT : classified_by
    TAG ||--o{ TAG_ASSIGNMENT : applies_to
    COLLECTION_SOURCE o|--o{ JOB : may_reference
```

关键关系不是表结构建议，而是必须由服务端维护的产品不变量：

- 每个 `CatalogItem` 只属于一个 `Collection`。
- 每个 `Shelf` 同时属于一个 `Collection` 和一个 `owner_user_id`。
- `ShelfItem` 指向的内容必须来自该 Shelf 的 Collection。
- `Reading Memory` 归属 `User × ReadingUnit`；Collection 通过 ReadingUnit 反向推导，不重复写入记忆对象。
- `CollectionSource`、物理路径与派生资源属于服务端运维面，不泄漏为普通客户端的内容身份。

## 4. 核心领域对象

### 4.1 User 与 CollectionAccess

`User` 是认证主体，也是 Reading Memory、personal tag 与 Shelf 的所有者。

```ts
type UserRole = 'admin' | 'user'

interface User {
  id: ID
  username: string
  email?: string
  role: UserRole
  created_at: Timestamp
}

type CollectionVisibility = 'public' | 'private'

interface CollectionAccess {
  collection_id: ID
  visibility: CollectionVisibility
  access_user_ids: ID[]
}
```

权限语义：

- `public` 表示本服务内的已认证用户可发现并读取该馆藏，不表示互联网匿名公开。
- `private` 只允许管理员与显式授权用户访问。
- 内容详情、二进制资源、搜索结果、Shelf 可见性和 Reading Memory 写入都必须再次遵守 Collection access，不能只依赖页面是否展示。

### 4.2 Collection

**Target** `Collection` 是平台顶层内容边界。首期每个 Collection 只承载一种内容形态，以保持扫描、元数据和阅读能力可预测。

```ts
type CollectionKind = 'book' | 'manga' | 'paper'

interface Collection {
  id: ID
  name: string
  kind: CollectionKind
  visibility: CollectionVisibility
  created_at: Timestamp
  updated_at: Timestamp
}
```

Collection 同时承担四类边界：

1. **接入边界**：Source、扫描规则、导入策略和处理任务都归属一个 Collection。
2. **内容边界**：CatalogItem 必须且只能归属一个 Collection。
3. **权限边界**：内容、Shelf 和标签的可见范围不能超过其 Collection。
4. **浏览边界**：客户端先选择或聚合 Collection，再进入 detail 与 reader。

对外 projection 必须拆分：

- `CollectionSummary`：普通客户端可用的名称、类型、封面/数量摘要和访问能力。
- `CollectionDetail`：普通客户端可用的内容统计、可用筛选项和链接。
- `CollectionOpsDetail`：仅管理员可见的 path、source、writable、import policy、scan 和 metadata provider 配置。

普通客户端不能依赖宿主机或容器路径；路径不是内容身份的一部分。

### 4.3 CollectionSource、IntakeChannel 与 Operations

`CollectionSource` 描述某个 Collection 持续连接的服务器可见内容位置；`IntakeChannel` 描述一次接入动作如何被触发。两者不是同一个维度。

```ts
type SourceMode = 'watch_folder' | 'managed_folder'
type IntakeChannel = 'scan' | 'watcher' | 'upload' | 'manual_import'
type ImportPolicy = 'reference' | 'copy' | 'move' | 'hardlink'

interface CollectionSource {
  id: ID
  collection_id: ID
  mode: SourceMode
  writable: boolean
  import_policy: ImportPolicy
  watch_enabled: boolean
  is_primary: boolean
  created_at: Timestamp
  updated_at: Timestamp
}
```

管理员 projection 可以额外包含 server/container-visible `path`；普通客户端不得获得该字段。

Collection 维护默认 writable/import policy；创建 Source 时可以继承默认值，Source 上的显式配置优先。`upload` 与 `manual_import` 记录为 Job 的 IntakeChannel，可引用目标 Source 或 staging，但不凭一次请求创建持久化 Source。

扫描、上传、手动导入、元数据刷新、缩略图和文本提取都建模为 `Job`。接受动作与最终完成必须分开表达：接受请求只返回 job identity，不等于内容已发布。

### 4.4 CatalogItem

`CatalogItem` 是 browse、search、Shelf 和 detail 使用的稳定内容身份。

```ts
type CatalogItemType = 'book' | 'manga' | 'paper'

interface CatalogItemRef {
  type: CatalogItemType
  id: ID
}

interface CatalogItem {
  id: ID
  collection_id: ID
  type: CatalogItemType
  title: string
  added_at: Timestamp
  updated_at: Timestamp
}
```

内容类型语义：

- `book`：一个可直接阅读的书籍条目；可能包含 EPUB、PDF 或 TXT 等资产。
- `manga`：作为浏览与详情对象的漫画系列；阅读进度落在 chapter，而不是 series。
- `paper`：一个可直接阅读的论文条目；通常由 PDF 资产承载。

`CatalogItem` 不直接暴露存储路径。客户端通过 `ContentAsset` 的逻辑 link 与 access capability 获取 cover、stream、download、pages 或派生文本。

```ts
type ContentAssetRole =
  | 'source'
  | 'cover'
  | 'stream'
  | 'page_image'
  | 'derived_text'
  | 'thumbnail'

interface ContentAssetRef {
  id: ID
  item: CatalogItemRef
  role: ContentAssetRole
  format?: string
  url: URLPath
}
```

物理 path、staging path 与 quarantine path 只存在于 ops projection，不能替代 ContentAsset ID 或 URL。

`ContentRevision` 表示某个 ReadingUnit 所依附内容字节或稳定派生结构的版本。它不是 Reading Memory revision：前者回答“正在标注哪一版内容”，后者回答“这条用户状态是哪一版写入”。

```ts
interface ContentRevisionRef {
  id: ID
  unit: ReadingUnitRef
}
```

文件替换、漫画分页重建或文本重新清洗可能产生新 ContentRevision。旧 locator 与 annotation 只有在显式迁移成功后才能切换到新 revision，不能静默沿用。

### 4.5 ReadingUnit

`ReadingUnit` 是进度、书签、标注和“继续阅读”的最小锚点。

```ts
type ReadingUnitType = 'book' | 'manga_chapter' | 'paper'

interface ReadingUnitRef {
  type: ReadingUnitType
  id: ID
}
```

映射规则：

| CatalogItem | ReadingUnit |
| --- | --- |
| book | 同 ID 的 `book` unit |
| paper | 同 ID 的 `paper` unit |
| manga series | 每个 chapter 是一个 `manga_chapter` unit；series 自身不是阅读进度锚点 |

ReadingUnit 必须能反查唯一 CatalogItem 与 Collection。删除或迁移内容时，服务端必须保留足够的 identity/tombstone 信息，让同步客户端清理相关 Reading Memory。

### 4.6 Reading Memory

`Reading Memory` 不是单一数据库表，而是用户围绕 ReadingUnit 的聚合能力：

- `ReadingState`：当前位置、进度和完成状态；
- `Bookmark`：用户显式保存的离散位置；
- `Annotation`：highlight、text note 或 ink，以及可重放的锚点范围；
- `ReadingSession`：可选的阅读历史/会话事件；
- `ClientDevice`、`Revision`、`ChangeCursor`：跨设备同步所需的协议对象。

Reading Memory 默认只对拥有者可见，不随 Shelf 分享。完整契约见 [reading-memory.md](./reading-memory.md)。

### 4.7 Shelf

Shelf 是用户在单一 Collection 中维护的有序精选列表。它不是 Collection 的同义词，也不是跨 Collection 的通用文件夹。

```ts
type ShelfVisibility = 'private' | 'collection_members'

interface Shelf {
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

interface ShelfItem {
  shelf_id: ID
  item: CatalogItemRef
  position: number
  added_at: Timestamp
}
```

必须满足：

1. `collection_id` 与 `owner_user_id` 非空且不可隐式改变。
2. Shelf owner 必须拥有该 Collection 的访问权。
3. ShelfItem 对应的 CatalogItem 必须属于 `shelf.collection_id`。
4. 同一 Shelf 中 `(item.type, item.id)` 唯一。
5. `position` 在 Shelf 内形成稳定顺序；重排必须是原子动作。
6. `collection_members` 只对仍能访问父 Collection 的用户可见，不能借公开 Shelf 绕过馆藏权限。
7. 只有 owner 可以修改 Shelf；`private` Shelf 只对 owner 可见。

产品可以提供“我的全部书架”页面，但它只能是跨 Collection 的聚合视图。创建、编辑、排序和成员校验仍在单个 Collection 内完成。

### 4.8 Tag

Tag 是筛选维度，不承担导航容器或权限边界。

```ts
type TagScope = 'personal' | 'collection_shared'

interface Tag {
  id: ID
  collection_id: ID
  scope: TagScope
  owner_user_id?: ID
  name: string
  created_at: Timestamp
}
```

目标规则：

- `collection_shared` tag 对馆藏可见，`owner_user_id` 为空，由拥有该 Collection 管理权限的用户维护；
- `personal` tag 只对拥有者可见，`owner_user_id` 必填；
- assignment 只能指向同一 Collection 的 CatalogItem；
- 同 scope 下名称唯一性至少限定在 `collection_id`，personal tag 还需限定 `owner_user_id`。

Legacy tag 的拆分与回填只由 [Legacy Compatibility](./legacy-compatibility.md) 定义，不能反向改变上述目标模型。

### 4.9 Metadata、Discovery 与 Access

Metadata 是 CatalogItem 的补充状态，必须记录来源、锁定状态与外部标识，不能把 provider 的原始 payload 直接当成稳定客户端 schema。

Discovery 包括 browse、search、filter 与“继续阅读”等 projection。它们可以跨 Collection 聚合，但每个结果都必须携带 `collection_id` 并经过访问过滤。

二进制访问统一通过 capability 与 link 表达：

- `can_read`、`can_download`、`stream_mode` 描述能力；
- `cover`、`stream`、`download`、`pages` 描述受保护入口；
- 本地 path、staging path、quarantine path 只出现在 admin/ops schema。

## 5. 平台不变量

### 5.1 身份与归属

- `Collection.id` 与 legacy `Library.id` 在兼容期保持同值。
- 不通过文件路径、标题、ISBN、DOI 或 source path 充当资源主键。
- CatalogItem 恰好属于一个 Collection。
- ReadingUnit 恰好属于一个 CatalogItem，并可推导出 Collection。
- Shelf 恰好属于一个 Collection 和一个 owner user。

### 5.2 权限

- 所有内容读取、搜索、组织和二进制端点都验证 Collection access。
- Shelf visibility 不能扩大 Collection visibility。
- Reading Memory 只允许拥有者读写；管理员权限不自动等于可查看用户私人标注。
- Ops 字段不进入普通 summary/detail projection。

### 5.3 内容与组织

- ShelfItem 和 TagAssignment 不得跨 Collection。
- manga series 用于 browse/detail，manga chapter 用于 read/memory。
- 删除 CatalogItem 时必须清理 Shelf/Tag 关系，并通过 tombstone 让 Reading Memory 同步端感知失效。
- Collection 删除是运维动作：先停止 intake，再处理 jobs/source/catalog/organization，不能仅删除一行配置。

### 5.4 跨设备状态

- ReadingState 不能用“取 progress 最大值”盲目合并；回读、重读和主动回退都是合法动作。
- 可同步资源必须带 server-issued revision；增量拉取使用 opaque cursor。
- Bookmark 与 Annotation 删除必须保留同步 tombstone，不能只做立即硬删除。

## 6. 领域能力面

| 能力 | 主要对象 | 普通客户端 | Admin / ops |
| --- | --- | --- | --- |
| Identity | User、token | 登录、刷新、当前用户 | 账号管理 |
| Collection browse | Collection、CatalogItem | 列表、详情、筛选 | 创建、配置、删除 |
| Ingestion | Source、Job | 查看必要状态 | 扫描、上传、导入、重试、隔离区 |
| Reading access | ReadingUnit、ContentAsset | stream/download/pages | 存储诊断 |
| Reading Memory | State、Bookmark、Annotation | 私人读写与同步 | 默认不可查看正文 |
| Organization | Shelf、Tag | 组织自己的内容 | 仅做治理与故障恢复 |
| Discovery | Search、projection | 搜索、继续阅读 | 索引重建与诊断 |
| Interop | OPDS、REST | 能力裁剪后的访问 | 协议配置 |

Web 是这些能力的参考客户端，不是领域模型的唯一来源。未来独立 iOS、Android 或电子阅读器客户端只需依赖稳定 API/同步契约，不需要复用 Web 内部状态结构。

## 7. 兼容边界

本文件只定义目标领域不变量。Current v1 的实现事实、字段映射、数据回填和退役条件统一由 [Legacy Compatibility](./legacy-compatibility.md) 管理；功能覆盖状态统一由 [Checklist](../delivery/checklist.md) 管理。

## 8. 明确不做的建模

- 不把 `Collection` 建成 `Library` 之外的第二层容器。
- 不把 Shelf 命名为 collection，也不允许 Shelf 取代 Collection 的权限和 intake 职责。
- 不把 manga series 直接当成 ReadingUnit。
- 不把 Bookmark 的 `note` 当作完整 Annotation。
- 不把 Web route、React type 或 SQLite 行结构直接定义为跨端契约。
- 不在本仓库引入原生客户端实现；本仓库只提供可供其依赖的平台契约。
- 不假设平台提供内容资源；所有可阅读内容都来自用户自备文件或其显式配置的来源。
