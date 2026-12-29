---
status: normative
scope: implementation
owner: platform
last_verified: "2026-12-29"
supersedes: []
---

# Legacy v1 兼容契约

本文把仓库当前 `/api/v1`、Go model 与 SQLite schema 和目标产品契约明确分层。它的目的不是长期保留所有历史语义，而是在不伪称“目标能力已实现”的前提下，给出可审计、可回滚的数据与接口演进路径。

> Current v1 快照基于 2026-12-29 的仓库实现。代码仍是当前行为的最终事实来源。`/api/v2` 目前只实现了 Organization 部分（见 4.1），其余 `/api/v2` 路径仍只代表 Target。

## 1. 最重要的兼容决定

`Collection` 与 legacy `Library` 是同一个领域身份：

```text
Collection.id == v1 Library.id == SQLite libraries.id
target collection_id == v1 library_id
```

因此：

- 不新增一个与 `libraries` 并列、再通过外键关联的 `collections` 身份层；
- 不要求为了采用产品语言立刻物理重命名数据库表；
- 目标 adapter 可以直接把 `Library` projection 翻译为 `Collection` projection；
- 日后即使数据库仍保留 `libraries` / `library_id`，产品和 `/api/v2` 也统一使用 Collection；
- 任何 ID 迁移都必须是例外方案，不能作为默认重命名步骤。

## 2. 术语与字段映射

| Target | Current v1 / storage | 兼容规则 |
| --- | --- | --- |
| `Collection` | `Library`、`libraries` | 同一实体、同一 ID |
| `CollectionKind` | `LibraryType` | 值均为 `book | manga | paper` |
| `collection_id` | `library_id` | adapter 只改字段名，不改 identity |
| `CollectionSource` / `CollectionSourceOpsResource` | `LibrarySource`、`library_sources` | 同一 source identity；legacy `mode = watch_folder` 原样映射，primary path 映射为 primary source |
| `IntakeChannel` | scan/import/upload handler 与 Job type | 只描述一次动作；不能投影成持久化 SourceMode |
| `CollectionAccess` / `CollectionAccessResource` | `library_access` + `libraries.visibility` | v2 projection 统一输出 |
| `CollectionOpsDetail` | `Library` 中 path/source/write/scan/provider 字段 | 仅 admin/ops 暴露 |
| `CatalogItem.collection_id` | books/manga_series/papers 的 `library_id` | 直接映射 |
| `Shelf.owner_user_id` | `shelves.user_id` | 重命名 |
| `Shelf.collection_id` | `shelves.library_id` | adapter 只改字段名；迁移见第 5 节 |
| `Shelf.visibility` | `shelves.visibility`；v1 字段 `is_public` | v1 `false <-> private`，`true <-> collection_members`，仍受父 Collection 权限限制 |
| `Tag.collection_id` | `tags.library_id` | adapter 只改字段名；旧全局 tag 的拆分见第 6 节 |
| `Tag.scope` | `tags.scope` | `personal | collection_shared` |
| `ReadingState` | `reading_progress` | 只部分映射；Current v1 无 revision/device/cursor |
| `ContentRevision` | 无稳定公共 identity | Target locator/annotation 必须绑定；迁移时从文件指纹或派生版本建立 |
| `locator` | `position: string` | 解析成功后转换；无法识别时保留 raw legacy value |
| `Bookmark` | `bookmarks` | 只部分映射；Current v1 无 updated/revision/tombstone |
| `Annotation` | 无 | Target 为 `highlight | text_note | ink`，不能由 Bookmark.note 冒充 |

## 3. Current v1：已实现的接口面

以下路径当前位于 `/api/v1` 且需要认证，除非另有说明。

### 3.1 Library / intake / operations

```text
GET    /libraries
POST   /libraries
GET    /libraries/{id}
PUT    /libraries/{id}
DELETE /libraries/{id}
GET    /libraries/{id}/access
PUT    /libraries/{id}/access
GET    /libraries/{id}/sources
POST   /libraries/{id}/sources
PUT    /libraries/{id}/sources/{sourceId}
DELETE /libraries/{id}/sources/{sourceId}
POST   /libraries/{id}/scan
POST   /libraries/{id}/import
POST   /libraries/{id}/upload
GET    /jobs
POST   /jobs/{id}/retry
GET    /quarantine
```

Current v1 `Library` payload 混合了两类信息：

- 普通产品信息：`id`、`name`、`type`、`visibility`；
- admin/ops 信息：`path`、`sources`、`scan_mode`、`writable`、`import_policy`、provider order 与 apply policy。

非管理员调用 `GET /libraries` 和 `GET /libraries/{id}` 时，响应不包含 `path`、`sources` 和 `access_user_ids`；`scan_mode`、`writable`、`import_policy`、provider order 与 apply policy 仍会返回。`/libraries/{id}/access` 与 `/libraries/{id}/sources` 只允许管理员使用。

Target 必须拆成普通 Collection projection 与 CollectionOpsDetail。兼容 adapter 不应把 path 自动复制进普通 `/api/v2/collections` 响应。

Current v1 可见性与授权名单：

- `visibility = public`：所有登录用户可访问，`library_access` 中的记录不参与判断。
- `visibility = private`：只有管理员和 `library_access` 中的用户可访问；名单为空时只有管理员可访问。书籍、漫画、论文列表、搜索和 OPDS 目录都按同一规则过滤，管理员不受 `library_access` 限制。
- `POST /libraries` 默认 `public`，只写入请求里的 `access_user_ids`。
- `PUT /libraries/{id}` 省略 `visibility` 和 `access_user_ids` 时保持原值；传入 `access_user_ids` 时整表替换。从 `public` 改为 `private` 必须同时传入 `access_user_ids`，否则返回 `400`。
- `PUT /libraries/{id}/access` 总是整表替换授权名单，省略 `access_user_ids` 等于清空。
- Web Workbench 编辑馆藏时只在管理员改动了可见性或授权名单后提交这两个字段。切到 `private` 时从空名单开始；切回 `public` 时清空名单。

升级说明（`009_library_settings`）：

- 已有馆藏全部变为 `public`，所有登录用户都可访问。历史上为全体用户写入的 `library_access` 记录保留在库中，但在 `public` 下不生效。
- 把已有馆藏改为 `private` 时必须重新设定授权名单，不能沿用历史全员授权。
- 新建用户不再自动获得任何馆藏的 `library_access`。新用户只能看到 `public` 馆藏，以及之后被明确加入授权名单的 `private` 馆藏。

Current v1 多来源：

- 扫描覆盖馆藏的全部 `library_sources`。
- watcher 只监听 `scan_mode = auto` 馆藏中 `watch_enabled = true` 的来源。`watch_enabled` 默认开启，任一来源的变化都会触发整个馆藏重扫。
- 通过 API 创建、修改、删除馆藏或来源后，watcher 立即同步监听范围。
- upload 与 manual import 的写入目标仍是 primary source。

SourceMode 迁移规则：

- Current v1 的 `library_sources.mode` 统一为 `watch_folder`；legacy `Library.path` 也补成 primary `watch_folder`。
- `writable = true` 只表达允许写入，不足以证明目录生命周期由平台管理，因此不能据此自动改成 `managed_folder`。
- 兼容 adapter 保留 Source ID、path、writable、import policy、watch 和 primary 语义。
- 只有管理员显式创建 managed Source，或经过可审计的“adopt as managed”动作，才生成 `mode = managed_folder`。
- writable watch folder 仍可以作为 upload/import target，但每次写入都必须重新验证文件系统能力。

### 3.2 Catalog 与二进制内容

Current v1 按内容类型提供 `/books`、`/manga`、`/papers` 及其 detail、cover、file/stream/pages 路径。对应存储表以 `library_id` 归属 Library。

兼容规则：

- 目标响应把 `library_id` 投影为 `collection_id`；
- v1 响应继续使用已存在的字段，不在同一稳定 payload 中长期同时返回两个同义字段；
- 路径和磁盘位置不进入普通内容 summary/detail；
- manga series 是 CatalogItem，chapter 才是 ReadingUnit。

### 3.3 Shelf

v1 Shelf 路径是 4.1 中 Collection-scoped Organization 的兼容 adapter，沿用相同的访问与同馆藏校验：

```text
GET    /shelves?library_id=
POST   /shelves
GET    /shelves/{id}
PUT    /shelves/{id}
DELETE /shelves/{id}
POST   /shelves/{id}/items
DELETE /shelves/{id}/items/{contentType}/{contentId}
```

Current storage：

```text
shelves(id, user_id, library_id, name, description, visibility, migration_status, created_at, updated_at)
shelf_items(shelf_id, content_type, content_id, position, added_at)
```

- 响应保留 `id / user_id / name / description / is_public / created_at`，并新增 `library_id`。
- `POST /shelves` 必须提供 `library_id`，否则返回 `400`；调用者必须能访问该馆藏。
- 列表只包含 `migration_status = active`、且调用者有权访问其馆藏的 Shelf：自己的 Shelf 和其他成员 `is_public = true` 的 Shelf。管理员看不到其他用户的私有 Shelf。
- 只有 owner 可以修改、删除和增删 item。
- add item 要求内容存在且属于 Shelf 所在馆藏；其他馆藏内容返回 `422`，调用者无权访问的其他馆藏内容返回 `404`。
- 重复 add 和移除不存在的 item 在 v1 中保持幂等。

### 3.4 Tag

v1 Tag 路径同样是 Collection-scoped Organization 的兼容 adapter：

```text
GET    /tags?library_id=
POST   /tags
DELETE /tags/{id}
GET    /tags/{contentType}/{contentId}
POST   /tags/{contentType}/{contentId}
DELETE /tags/{contentType}/{contentId}/{tagId}
```

Current storage：

```text
tags(id, library_id, scope, owner_user_id, name, normalized_name, migration_status, created_at, updated_at)
tag_assignments(tag_id, content_type, content_id, created_at)
```

- 响应保留 `id / name`，并新增 `library_id` 与 `scope`。
- `POST /tags` 必须提供 `library_id`；未提供 `scope` 时创建调用者自己的 `personal` tag。
- 列表和内容标签只返回调用者自己的 `personal` tag 与可访问馆藏的 `collection_shared` tag。
- 标签写入权限与 4.1 一致。给内容打其他馆藏的 tag 返回 `422`。

#### 3.4.1 Organization 迁移待处理队列

仍未完成归属的旧 Shelf 和旧 Tag 只通过 v1 兼容路径处理：

```text
GET    /organization/migration
POST   /organization/migration/shelves/{id}     {"library_id": "..."}
DELETE /organization/migration/shelves/{id}
POST   /organization/migration/tags/{id}        {"library_id": "..."}   admin
DELETE /organization/migration/tags/{id}                                admin
```

`GET` 返回 `{shelves, tags, orphans}`。`shelves` 只包含调用者自己的待处理 Shelf；`tags` 和 `orphans` 只对管理员返回。待处理项为 `{id, name, status, library_id?}`。

- owner 为 `needs_owner_choice` 的 Shelf 选择一个可访问馆藏后启用；`access_conflict` 的 Shelf 只能在恢复原馆藏访问权后用原 `library_id` 启用。
- 管理员把 `needs_scope_choice` 的 Tag 归入某个馆藏，并设为 `collection_shared`；该馆藏已有同名共享标签时返回 `409`。
- `DELETE` 丢弃待处理项，审计表记录 `resolved` 或 `discarded`。

### 3.5 Progress 与 Bookmark

Current v1 路径：

```text
GET    /progress/{contentType}/{contentId}
PUT    /progress/{contentType}/{contentId}
GET    /progress/batch/{contentType}?ids=...
GET    /bookmarks/{contentType}/{contentId}
POST   /bookmarks/{contentType}/{contentId}
DELETE /bookmarks/{id}
```

Current v1 progress 是 `(user_id, content_type, content_id)` 唯一行，PUT 使用无条件 upsert。Bookmark 使用 `position: string`、可选 note，删除是立即硬删除。

`contentType` 只接受 legacy `book | manga | paper`，其他值返回 `400`。读写要求内容存在且调用者可访问其所属 Library：内容不存在返回 `404`，无权访问返回 `403`；batch 读取直接省略这类条目；删除 bookmark 也执行同样校验。`manga` 可以指向 series 或 chapter ID。Target ReadingUnitType 是 `book | manga_chapter | paper`。迁移时必须检查每条 manga 记录实际指向 series 还是 chapter，不能只做字符串重命名。

因此当前服务端虽然可以让两个设备读到同一行，但实际是 last-write-wins，且没有：

- typed locator validation；
- resource revision 与 conditional update；
- device identity 与 client mutation id；
- change cursor / incremental sync；
- delete tombstone；
- annotation/highlight；
- 稳定的冲突响应。

不得把“共享同一服务端数据库行”描述为完整的跨设备同步。

### 3.6 Search

`GET /search` 对非管理员先把匹配范围限制在可访问内容内，再分页；`total` 是可访问结果的总数。

## 4. Target `/api/v2` 与 v1 路径关系

| Target path | Current v1 source | 必要转换 |
| --- | --- | --- |
| `/api/v2/collections` | `/api/v1/libraries` | 保持 ID，拆分 summary 与 ops projection |
| `/api/v2/collections/{collection_id}` | `/api/v1/libraries/{id}` | 保持 ID，统一 Collection 字段与权限语义 |
| `/api/v2/collections/{collection_id}/sources` | `/api/v1/libraries/{id}/sources` | 保持 Source ID，并应用 SourceMode 迁移规则 |
| `/api/v2/collections/{collection_id}/shelves` | `/api/v1/shelves` | 已实现；共享同一 Collection-scoped 存储与校验 |
| `/api/v2/collections/{collection_id}/tags` | `/api/v1/tags` | 已实现；共享同一 Collection-scoped 存储与校验 |
| `/api/v2/reading-memory/...` | `/api/v1/progress`、`/bookmarks` | 解析 locator，并补 revision、device、cursor 与 tombstone |

兼容期原则：

1. v1 路径继续返回 v1 字段和响应形状；
2. v2 路径只返回 Target 字段，不在 Target schema 中混入 legacy alias；
3. 两层可以共享 service/domain implementation，但必须有显式 transport adapter；
4. 新能力只在 v2 增长，不反向改变 v1 字段语义；
5. v1 的安全缺口可以做兼容性 hardening，安全修复不受“旧行为”承诺保护。

### 4.1 已实现的 `/api/v2` Organization

router 已实现 [API Schema 第 9 节](./api-schema.md#9-organization-schema) 的全部 Organization 路径，并使用 3.1 的 `ErrorResponse` 和 3.2 的 `ListResponse`。过渡差异如下：

- 由于 Catalog v2 尚未实现，`ContentSummary.cover_url` 和 `links` 暂时指向对应的 `/api/v1/books|manga|papers/{id}` 资源。
- `ContentSummary` 不输出 `reading_memory`、`origin`、`metadata`；`access.can_annotate` 与 `can_sync_reading_memory` 为 `false`，`protocols` 只有 `rest`。
- `collection_shared` 的管理权限暂由实例管理员承担，因为当前只有 admin / user 两种角色。
- 认证失败仍沿用 v1 的 `401` 响应体。

## 5. Shelf 数据迁移

### 5.1 Schema 变更

迁移 `010_collection_scoped_organization.sql` 在服务启动时一次完成 schema 变更和回填。存储沿用 `library_id` 作为 Collection ID：

```text
shelves.library_id -> libraries.id        （Target collection_id）
shelves.user_id    -> Target owner_user_id
shelves.migration_status = active | needs_owner_choice | access_conflict
```

- 只有 `active` 的 Shelf 会出现在普通 v1 / v2 接口中；待处理项只出现在 3.4.1 的队列里。
- 新建 Shelf 必须指定馆藏，新增 item 必须属于该馆藏。

### 5.2 回填分类

对每个 Shelf 解析所有有效 item 的 Library/Collection 集合：

| 情况 | 迁移动作 |
| --- | --- |
| 恰好一个 Collection | 原 ID 不变，直接回填 `collection_id` |
| 多个 Collection | 按 Collection 拆分，保持各自相对顺序 |
| 空 Shelf | 不猜测；标记 `needs_owner_choice`，由 owner 选择 Collection |
| 存在孤儿 item | 输出审计报告并隔离该 item，不静默删除 |
| owner 无 Collection access | 标记 `access_conflict`，保留该馆藏和 items；owner 恢复访问权后启用，或丢弃 |

mixed shelf 拆分规则：

1. 按最小原始 `position` 排序各 Collection 组；
2. 第一组保留 legacy Shelf ID，降低已有链接失效；
3. 其余组生成新 Shelf ID，名称为 `{原名称} ({馆藏名称})`；
4. `organization_migrations(kind, legacy_id, target_id, library_id, status)` 保存映射，状态为 `migrated | split | needs_owner_choice | access_conflict | resolved | discarded`；
5. 每组内重新编号连续 position，但保持相对顺序；
6. 原 `is_public = true` 映射为 `collection_members`，且仍验证访问父 Collection；
7. 旧数据没有加入时间，迁移后 item 的 `added_at` 取 Shelf 的创建时间。

孤儿 item 写入 `organization_orphans`。若某个 Shelf 的 item 全部是孤儿，它按空 Shelf 进入 `needs_owner_choice`。管理员可在 `GET /api/v1/organization/migration` 查看孤儿列表。

### 5.3 约束

以下约束与迁移同时生效：

- CHECK 约束保证只有 `needs_owner_choice` 的 Shelf 缺少 `library_id`；
- service 层与数据库触发器都拒绝写入其他馆藏的 item；
- 删除书籍、漫画或论文时，数据库触发器删除对应的 `shelf_items` 和 `tag_assignments`；
- 删除馆藏会级联删除该馆藏下的 Shelf 和 Tag；
- v1 adapter 复用同一校验，不会再产生 mixed shelf。

跨 Collection 的“我的书架”只作为 query aggregation，不落成无 scope 的 Shelf 行。

## 6. Tag 数据迁移

### 6.1 Schema 变更

同一迁移把 `book_tags / manga_tags / paper_tags` 合并为 `tag_assignments`。`active` 的 Tag 满足：

```text
library_id     NOT NULL -> libraries.id
scope          NOT NULL -> personal | collection_shared
owner_user_id  NULL for collection_shared; required for personal
```

旧 Tag 可以同时赋给多个馆藏的内容，因此按 assignments 所在馆藏拆分。

### 6.2 回填分类

| 旧 tag assignment | 迁移动作 |
| --- | --- |
| 只落在一个 Collection | 保留原 ID，回填该馆藏 |
| 落在多个 Collection | 按馆藏 ID 排序，第一组保留原 ID，其余组克隆新 ID，并把 assignments 分别迁入 |
| 没有 assignment | 标记 `needs_scope_choice`，等待管理员在 3.4.1 中选择馆藏或丢弃 |
| assignment 指向不存在的内容 | 写入 `organization_orphans`，不计入任何馆藏 |

旧 Tag 没有 owner，迁移出的 `active` Tag 一律为 `collection_shared`，只有管理员可以继续管理和分配。拆分映射同样记录在 `organization_migrations`。

`normalized_name` 为去掉两端空格并把 ASCII 字母转为小写后的名称。同一馆藏内归一化后重名的旧 Tag，第一个保留原名，其余追加 ` (n)` 后缀；`n` 从 2 起取最小整数，使结果在该馆藏内不与任何已保留名称或其他后缀结果冲突，包括馆藏里原本就叫 `one (2)` 的标签。

唯一索引：

```text
collection_shared: UNIQUE(library_id, normalized_name)
personal:          UNIQUE(library_id, owner_user_id, normalized_name)
```

### 6.3 回滚

迁移可回滚到旧表结构，但属于有损回滚：

- 已拆分的 Shelf 和 Tag 保留为多条记录，不会合并回旧对象；
- `personal` tag 会被删除，避免私有标签变成实例级公开标签；
- 同名共享标签会追加 ID 后缀以满足旧的全局唯一约束；
- Shelf 孤儿关联写回原 Shelf。

需要完整恢复时，应在升级前备份数据库。

## 7. Reading Memory 迁移

### 7.1 Position 解析

Current v1 `position` 是 string，内部可能是 JSON，也可能是未知旧值。迁移器按以下顺序处理：

1. 基于 content reference 找到真实格式和 ReadingUnit；
2. 用文件指纹或稳定派生结构为当前内容快照建立 ContentRevision；
3. 尝试 JSON parse；
4. 根据字段组合识别 `epub_cfi`、`pdf_page`、legacy scroll ratio 或 manga page index；
5. 能无歧义识别时生成带 schema version 与 content revision 的 typed locator；
6. 无法识别时保留 `legacy_position_raw` 与 `migration_status = unresolved`；
7. 不将只有 progress 的记录伪造为精确 locator。

legacy `content_type = manga` 只有在 `content_id` 能明确解析为 chapter 时才能迁为 `manga_chapter`；series-level 记录需要通过最近章节证据、用户确认或降级为 unresolved，不能给 series 伪造 ReadingUnit。

### 7.2 State 与 Bookmark

- 每条 progress 迁为一个 ReadingState，并签发初始 revision。
- 每个存在 legacy Reading Memory 的用户创建一个稳定 synthetic `legacy_v1` ClientDevice（`type = other`）；它只用于 provenance，不表示真实物理设备，也不提供认证能力。
- ReadingState 的 `source_device_id` 指向该 synthetic device；Bookmark 的初始迁移 change 同样记录该来源上下文。
- progress 没有 `created_at`：优先用非空 `started_at`，否则以 `updated_at` 作为迁移后的 `created_at`，并保留迁移审计记录；`updated_at` 原值不丢失。
- Bookmark 的 `updated_at` 初始等于 legacy `created_at`。
- 初始迁移 change 与后续 v1 adapter write 使用服务端生成的 mutation ID；它可以追踪已接受请求，但不能为缺少 client mutation ID 的 v1 重试提供幂等保证。
- `is_finished = true` 映射为 `status = finished`；否则按 progress 映射为 not_started/in_progress。
- legacy bookmark 保持原 ID，成功解析 position 后生成 locator。
- Bookmark.note 只迁为 Bookmark.note，不生成 Annotation。
- 目标存储为删除保留 tombstone；v1 DELETE adapter 可以返回 `204`，内部仍生成删除 change。

### 7.3 v1 无 revision 写入的兼容折衷

v1 `PUT /progress` 无法提供 `base_revision`。兼容期若继续接受：

- 将其标记为 `legacy_unconditional` mutation；
- 服务端仍签发新 revision 并写入 change feed；
- 不能向 v1 客户端承诺冲突检测；
- 应监控调用量并尽快迁移 Web 到 v2；
- v1 write sunset 后改为只读或返回明确 upgrade error。

不能为了兼容 v1 而让 v2 conditional update 也退化为 last-write-wins。

## 8. 兼容迁移依赖

以下 Phase 只描述安全迁移所需的技术前后关系，不决定项目阶段优先级；实际排期以 [Roadmap](../delivery/roadmap.md) 为准。

### Phase 0：文档与 adapter vocabulary

- 产品文案和新 contract 统一使用 Collection；
- 保留 v1 path/field；
- 建立 schema translation tests；
- 不做物理表重命名。

### Phase 1：补 scope 与校验

- Shelf 添加 collection scope，完成回填；
- Tag 添加 collection context/scope，完成拆分回填；
- 所有新 organization write 执行 content existence、access 和 same-collection 校验。

### Phase 2：发布 v2 read model

- Collection summary/detail 与 ops detail 分离；
- 内容 response 使用 collection_id；
- Shelf 与 Tag 只返回已迁移记录；
- global pages 通过 aggregation endpoint 获取，不建立 global domain row。

### Phase 3：发布 Reading Memory sync

- typed locator、revision、device、mutation id、cursor 与 tombstone 可用；
- Web 先迁移，验证两个客户端实现的一致性；
- v1 progress/bookmark 由 adapter 投影。

### Phase 4：收紧与退役

- 清理 Organization 迁移待处理队列；
- 移除产生 global tag/mixed shelf 的旧写路径；
- v1 写接口进入 sunset，再根据使用量决定只读或移除；
- 数据库表是否从 libraries 物理改名另行评估，不作为产品交付前置条件。

## 9. Compatibility promise

兼容期承诺：

- v1 Library/Content ID 不因产品改名而变化；
- 已能解析的 progress/bookmark position 不丢失；
- Shelf/Tag 拆分有审计映射，孤儿数据不静默删除；
- v1 transport 保持既有字段语义，安全修复除外；
- v2 schema 不把未实现能力宣称为 Current。

不承诺：

- 继续支持创建 mixed-collection Shelf；
- 继续支持实例级全局 Tag；
- v1 progress write 获得 revision conflict guarantee；
- 通过公开 Shelf 绕过 Collection access；
- 为无法识别的 opaque position 猜测精确 locator；
- 永久保留所有 v1 写路径。

## 10. Compatibility acceptance conditions

兼容实现必须满足以下无状态条件；是否已经满足只在 [Checklist](../delivery/checklist.md) 与 [Verification Log](../delivery/qa/verification-log.md) 记录：

- Collection 与 Library adapter 保持 ID 1:1。
- 普通 Collection payload 不泄漏 path/source ops 字段。
- Shelf homogeneous/mixed/empty/orphan 四类迁移均有 fixture。
- 迁移后所有 ShelfItem 与父 Shelf 属于同一 Collection。
- Tag single/multi/empty/orphan 四类迁移均有 fixture。
- 迁移后所有对外暴露的 Tag 必有 collection_id 与有效 scope。
- v1 public Shelf 无法扩大父 Collection 权限。
- legacy position 可解析与不可解析样本均保留证据。
- v1 progress 写入会产生 v2 revision/change event。
- Bookmark delete 对 v2 sync 产生 tombstone。
- 文档、OpenAPI、adapter test 清晰标注 Current v1 与 Target v2。
