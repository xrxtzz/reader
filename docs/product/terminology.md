---
status: normative
scope: target
owner: product
last_verified: "2026-12-29"
supersedes:
  - docs/core-design.md
  - docs/platform-contract.md
  - docs/web-design.md
---

# 产品术语

## 1. 文档职责

本文档是产品、设计、平台契约和新增公共接口中正式术语的唯一事实源。

规则：

- 首次出现时使用 `中文名称（CanonicalEnglishName）`。
- 后续优先使用中文产品名称；代码或 schema 中使用 canonical English name。
- 现有代码、数据库和旧接口中的兼容名称必须标记为 `legacy`。
- 其他文档不得重新定义本页术语；需要解释时应链接到本页。

## 2. 核心关系

```text
Instance
├── Users
├── Collections
│   ├── Sources
│   ├── CatalogItems
│   │   └── ReadingUnits
│   │       ├── ReadingState
│   │       ├── Bookmarks
│   │       └── Annotations
│   ├── Shelves (user + collection scoped)
│   └── Tags (collection scoped)
└── Operations / Jobs
```

## 3. 身份与实例

### 实例（Instance）

用户自行部署并控制的一套 `xrxtzz_reader` 服务。实例拥有自己的数据、用户、馆藏、阅读记忆和运行时配置。

### 用户（User）

实例中的身份主体。用户拥有自己的阅读状态、书签、批注、个人书架和个人标签。

### 管理员（Administrator）

拥有馆藏、来源、用户、元数据策略和运维权限的用户角色。管理员也是普通阅读用户，但管理能力不得默认暴露给其他用户。

### 客户端设备（ClientDevice）

连接实例的具体客户端身份，例如 Web 浏览器、手机、平板或电子阅读器。设备记录能力、客户端版本和最近活动，用于阅读记忆同步和能力说明。

## 4. 馆藏与内容来源

### 馆藏（Collection）

正式产品概念。馆藏是：

- 一组逻辑内容的归属空间
- 内容类型和浏览上下文
- 访问权限边界
- 元数据和处理策略边界
- 一个或多个内容来源的聚合目标
- 书架和标签的组织上下文

每个内容条目必须属于且只属于一个馆藏。一个馆藏可以连接多个来源。

目标字段使用 `collection_id`、`CollectionSummary`、`CollectionDetail` 和 `/collections`。

### Library（legacy）

`Library` 不是新的产品概念，只是当前实现的兼容名称，包括：

- 数据库表 `libraries`
- 字段 `library_id`
- `/libraries` 路由
- `Library*` Go / TypeScript 类型
- `library_sources`

在迁移完成前，它们与馆藏一一对应。产品文案、目标领域模型和新公共契约不得继续引入新的 `Library` 命名。完整映射由 [Legacy Compatibility](../contracts/legacy-compatibility.md) 管理。

### 馆藏来源（CollectionSource / Source）

CollectionSource 是持续存在、服务器可见且隶属于某个 Collection 的内容位置配置。正式模式分为：

- `watch_folder`：用户维护、平台持续扫描或监听的外部目录；
- `managed_folder`：平台管理、可作为上传或导入落盘目标的目录。

Source 可以包含管理员可见的路径、写入能力、监听设置和导入策略。普通读者只依赖已经发布的内容，不依赖 Source 的文件系统细节。

`upload` 与 `manual_import` 不是持久化 Source 类型，而是一次接入请求或 Job 的 `IntakeChannel`。一次接入可以引用 Source，也可以先经过 staging；这两者不能混成同一枚举。

### 接入渠道（IntakeChannel）

描述某次内容接入由什么动作触发：

- `scan`
- `watcher`
- `upload`
- `manual_import`

IntakeChannel 记录在请求或 Job 上，不承担路径配置、健康状态或内容身份。

### 主要来源（Primary Source）

Collection 中承担默认扫描或落盘职责的 CollectionSource。一个 Collection 只能有一个 Primary Source，但可以有多个其他 Source；Primary Source 不是馆藏身份。Legacy `Library.path` 在兼容层映射为该来源。

### 导入策略（ImportPolicy）

定义内容从已注册 Source 或一次接入输入进入目标 Source 时的文件处理方式：

- `reference`
- `copy`
- `move`
- `hardlink`

`reference` 只允许引用已注册 CollectionSource 内的文件；任意 manual import path 必须通过 `copy`、`move` 或 `hardlink` 进入可写的 target Source。

## 5. 内容与阅读对象

### 内容条目（CatalogItem）

用户在首页、浏览、搜索、书架、标签和详情中看到的内容对象。当前类型为：

- `book`
- `manga`
- `paper`

漫画的 CatalogItem 表示系列。

### 阅读单元（ReadingUnit）

阅读状态和阅读记忆真正附着的对象：

- `book`
- `manga_chapter`
- `paper`

书籍和论文的 CatalogItem 与 ReadingUnit 可以是一一对应；漫画目录对象是系列，阅读单元是章节。客户端不得自行猜测这层差异。

### 内容资源（ContentAsset）

客户端可访问的逻辑资源，而不是磁盘路径。包括：

- cover
- download
- stream
- page list / page image
- OPDS acquisition
- derived text / thumbnail

### 内容版本（ContentRevision）

某个 ReadingUnit 所对应内容文件或稳定派生结构的版本。阅读位置和批注必须能说明它们依附的 ContentRevision，以处理文件替换、重新提取或分页结构变化。

### 内容摘要（ContentSummary）

列表、搜索、书架、标签和继续阅读使用的轻量视图。摘要应包含足够的标题、类型、封面、关键元信息、阅读状态、组织提示和访问能力，使客户端无需逐条拉取详情。

### 内容详情（ContentDetail）

进入 Reader 前对单个 CatalogItem 的完整理解视图，稳定包含：

- identity / hero
- resume
- metadata
- organization
- access
- type-specific structures

## 6. 阅读记忆

### 阅读记忆（ReadingMemory）

用户与阅读内容之间可跨时间、设备和客户端延续的状态总称。它包含 ReadingState、Bookmark、Annotation、最近活动和同步上下文。

ReadingMemory 是一级产品领域，不是 Reader 页面中的局部功能。

### 阅读状态（ReadingState）

用户在一个 ReadingUnit 上的当前延续状态，至少包含：

- progress
- locator
- started / finished state
- updated time
- source device
- revision

ReadingState 表示“下次应从哪里继续”，不等同于完整阅读历史。

### 阅读定位器（ReadingLocator）

带类型和 schema version 的稳定位置或范围描述：

- EPUB：CFI / CFI range
- PDF：page + normalized point / rect / quad points
- TXT：text quote/context + scroll ratio
- Manga：chapter + page + normalized offset

ReadingState、Bookmark 和 Annotation 共用 ReadingLocator 语义。目标契约不得继续把未经说明的 JSON 字符串视为完整 position schema。

### 阅读会话（ReadingSession）

用户在某台设备上打开一个 ReadingUnit 的一次阅读活动。它可以记录开始、结束、起止位置和设备，用于最近活动、恢复判断和冲突解释；它不是行为监控或广告分析对象。

### 书签（Bookmark）

用户主动保存的命名位置锚点。Bookmark 指向一个 ReadingUnit 和 ReadingLocator，可以带短备注。它与当前自动保存的 ReadingState 不同。

### 批注（Annotation）

用户附着在内容位置或范围上的主动阅读记忆。统一类型至少包括：

- `highlight`
- `text_note`
- `ink`

Annotation 必须属于用户和 ReadingUnit，并关联 ReadingLocator、ContentRevision、创建/更新时间和同步 revision。

### 高亮（Highlight）

以文本范围或页面区域为锚点的 Annotation。高亮不是简单颜色覆盖；它需要可跨设备重建的稳定范围与可选颜色、样式。

### 文本笔记（TextNote）

附着于阅读位置或高亮范围的用户文本。并发编辑不得静默覆盖，至少需要 revision 和历史或冲突副本。

### 手写批注（InkAnnotation）

PDF 等固定版面上的矢量笔迹 Annotation。笔迹使用页面归一化坐标保存 stroke、pressure、color 和 width，不得以某台设备截图作为唯一数据源。

### 同步变更（SyncChange）与同步游标（SyncCursor）

客户端增量获取阅读记忆变化所依赖的协议对象。所有变更需要 entity revision、operation、timestamp 和删除 tombstone；由客户端写入产生的变更还必须带 source device 与 mutation id，以支持幂等写入、离线队列和冲突恢复。

## 7. 组织与发现

### 书架（Shelf）

用户在一个馆藏内创建的策展集合。目标不变量：

- Shelf 由 `owner_user_id + collection_id` 确定作用域。
- Shelf 只能包含同一 Collection 中的 CatalogItem。
- Shelf 不等于 Collection，不是 Source，也不是访问权限边界。
- 无 Collection context 或跨旧 Library 混装的 Shelf 属于 legacy migration debt，迁移方式见 [Legacy Compatibility](../contracts/legacy-compatibility.md)。

### 标签（Tag）

馆藏上下文内的分类标记，不再是实例级全局对象。Tag 必须具有 `collection_id`，并明确可见性模式：

- `personal`：具有 `owner_user_id`，只属于该用户。
- `collection_shared`：没有个人所有者，由馆藏权限控制，对有权访问该馆藏的用户可见。

Tag 只能应用于所属 Collection 中的 CatalogItem。任何实例级全局 Tag 或跨 Collection 关联都属于 legacy migration debt。

### 组织摘要（OrganizationSummary）

嵌入 ContentSummary / ContentDetail 的当前用户组织视图，至少包含相关 Shelf memberships 和可见 Tags，避免客户端依赖逐项补请求。

### 发现状态（DiscoveryState）

为搜索与推荐入口准备的派生信息，包括 searchable summary、score、facets、recent activity 和 continue-reading candidates。它不是独立用户内容所有权对象。

## 8. 元数据与运维

### 元数据状态（MetadataState）

内容的外部知识与本地覆盖状态，包括来源、外部 ID、评分、锁定、刷新时间和覆盖策略。用户本地修正优先于外部 provider 结果。

### 后台任务（Job）

扫描、上传、导入、元数据刷新和派生处理等异步工作的可观察记录。Job 至少需要 type、status、stage、progress、source/target、failure 和 retry/cancel 能力描述。

### 隔离项（QuarantineEntry）

因失败、冲突或无法识别而被保留、等待恢复决策的文件或目录记录。它不是失败日志的替代物。

### 工作台（Workbench）

管理员观察和控制馆藏、来源、接入、处理、元数据、隔离区、用户与系统健康的产品面。Workbench 不是普通读者导航中的内容页面。

## 9. 页面与体验术语

### Home

回答“现在最值得继续什么、最近发生了什么”的首页。

### Browse

内容集合型页面模板，包括馆藏浏览、搜索结果、书架内容和标签内容。旧设计文档中的 `Collection page` 统一改称 Browse，避免与实体 Collection 重名。

### Detail

回答“这是什么、读到哪里、如何组织、现在能做什么”的内容详情。

### Reader

为某个 ReadingUnit 提供沉浸式阅读、位置保存和主动阅读记忆操作的页面家族。

### Workbench

回答“系统正在做什么、是否健康、哪里需要恢复”的管理员工作区。

## 10. 命名约束

以下写法禁止出现在新的产品或公共契约中：

- 把 `Library` 当作新的正式产品对象。
- 把 Shelf 称作 Collection、Library 或全局收藏夹。
- 把 Tag 设计为实例级全局对象。
- 把 Browse 页面模板命名为 Collection Page。
- 把 ReadingState 简化为仅有百分比。
- 把 PDF 手写批注仅保存成设备截图。
- 把本地磁盘路径暴露为普通客户端的内容身份。

如果实现暂时只能使用 legacy 名称，文档必须同时给出 canonical term，并链接兼容映射。
