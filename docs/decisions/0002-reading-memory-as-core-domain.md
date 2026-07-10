---
status: accepted
scope: decision
owner: platform
last_verified: "2026-07-10"
supersedes: []
---

# ADR 0002：将跨设备阅读记忆设为核心领域

## 状态

Accepted，2026-07-10。

## 背景

产品的长期使用场景不是在单一浏览器完成一次阅读，而是在家使用 iPad 或电子阅读设备、出门使用手机、在电脑前处理漫画和论文，并在设备之间持续同一条阅读任务。

已有实现具备 progress、position、Bookmark 和部分 continue-reading 基线，但如果仍把它们视为 Reader 的局部状态，会产生几个结构问题：

- position 继续成为客户端私有字符串。
- Manga 系列与章节的状态归属不清。
- PDF 高亮、文本笔记和手写批注无法共享锚点与同步语义。
- 文件变化后批注可能错位。
- 多设备写入只能依赖不可解释的最后写入覆盖。
- OPDS、Web 和未来原生端无法明确各自支持到什么程度。

## 决策

`ReadingMemory` 成为与 Collection、CatalogItem、ReadingUnit 并列的一级产品与平台领域。它不依赖某个 Reader 页面或客户端实现。

### 1. ReadingUnit 是记忆归属对象

ReadingState、Bookmark 和 Annotation 都附着于 ReadingUnit：

- Book
- Paper
- Manga Chapter

Manga 系列是 CatalogItem，不直接承载章节位置。

### 2. ReadingLocator 使用类型化、可版本化 schema

所有位置和范围共用 ReadingLocator：

- EPUB：CFI / CFI range
- PDF：page + normalized point / rect / quad points
- TXT：text quote/context + scroll ratio
- Manga：chapter + page + normalized offset

Locator 必须带 type 和 schema version。opaque JSON string 只能作为旧 transport，不再是目标语义。

### 3. ReadingState 是服务器端 canonical resume state

每个 `user + ReadingUnit` 拥有当前有效 ReadingState。状态至少包含 locator、progress、started/finished、updated time、source device 和 revision。

Resume 采用“最新有效阅读活动”，不能简单取最大 progress，因为回读、重看和主动跳转都是合法行为。

### 4. 主动阅读记忆使用共享锚点

- Bookmark 保存用户主动命名的位置。
- Annotation 统一表达 highlight、text note 和 ink。
- PDF 手写以归一化页面坐标和矢量 stroke 保存，不以设备截图为源数据。
- Annotation 关联 ContentRevision，以支持重映射或 orphaned 状态。

### 5. 同步协议从第一版具备演进基础

阅读记忆写入需要：

- stable entity id
- revision
- mutation id
- idempotent retry
- updated timestamp
- deletion tombstone
- incremental SyncCursor

初期不要求完整 CRDT，但不得静默丢弃并发文本笔记或手写结果。独立 Annotation 可以合并；同一文本笔记冲突至少保留历史或冲突副本。

### 6. ClientDevice 与能力显式化

客户端记录 device id、type、version、last seen 和 capabilities。产品可以说明状态来自哪台设备，也可以明确某个客户端是否支持：

- progress sync
- Bookmark
- text highlight
- text note
- ink annotation
- offline changes

OPDS acquisition 不等于完整 ReadingMemory 支持；需要自定义 REST 或未来同步扩展。

### 7. 当前仓库提供平台和参考实现

当前仓库负责：

- ReadingMemory 领域与 API 契约
- 服务端存储、鉴权和同步
- Web reference client 的创建、展示和同步基线
- 客户端 capability 与兼容性测试

原生 iPad Pencil 输入、iOS/Android 专属 UI 和厂商电子阅读器集成可以在独立仓库实现，不改变当前仓库的平台责任。

## 核心不变量

- ReadingMemory 始终属于用户，不是设备本地匿名状态。
- 所有状态和批注引用 ReadingUnit；Annotation 还引用 ContentRevision。
- 切换设备不得要求用户手工重新寻找位置。
- 同步重试不得创建重复批注。
- 删除必须跨设备传播。
- 内容版本变化不得让旧标注静默贴到错误位置。
- 普通用户不能读取其他用户的私人阅读记忆。
- 备份与恢复必须包含 ReadingMemory 数据。

## 后果

### 正面

- 产品拥有区别于普通自托管媒体库的清晰核心价值。
- Web、手机、平板和电子阅读器可以依赖同一套位置与批注语义。
- Bookmark 与 Highlight、TextNote、Ink 不再各自发明同步机制；后三者统一通过 Annotation 表达。
- 内容替换和离线演进具有可兼容基础。

### 成本

- 当前 position transport、Bookmark schema 和 Reader 状态需要迁移。
- 服务端需要 revision、device、change feed 和 tombstone 基础设施。
- PDF/EPUB 锚点稳定性、内容版本迁移和冲突恢复需要专项测试。
- 客户端不能只把进度保存在浏览器本地状态中。

## Delivery 边界

本决策只定义目标语义，不维护阶段顺序。具体先后、阶段范围与退出条件只由 [Roadmap](../delivery/roadmap.md) 管理；无论排期如何，数据模型都不得阻塞跨设备 resume、Annotation、离线幂等与内容版本迁移。

## 被否决的方案

### 只同步 progress 百分比

否决原因：无法精确恢复内容位置，也不能承载书签和批注。

### 每个 Reader 自行定义状态

否决原因：格式和客户端之间无法互操作，多端契约只能通过读实现猜测。

### 只依赖浏览器本地存储

否决原因：无法跨设备、备份或迁移，也无法成为自托管平台能力。

### 用 OPDS 覆盖全部同步需求

否决原因：OPDS 适合目录和 acquisition，不天然提供完整位置、批注和冲突语义。

### 第一版直接实现通用 CRDT

否决原因：复杂度高于当前需求。先采用 revision、幂等 mutation、独立实体合并和冲突保留，可在证据充分后演进。

## 相关规范

- [`../product/definition.md`](../product/definition.md)
- [`../product/terminology.md`](../product/terminology.md)
- [`../product/experience.md`](../product/experience.md)
- [`../product/capabilities.md`](../product/capabilities.md)
- [`../contracts/reading-memory.md`](../contracts/reading-memory.md)
- [`../contracts/api-schema.md`](../contracts/api-schema.md)
