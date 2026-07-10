---
status: accepted
scope: decision
owner: product
last_verified: "2026-07-10"
supersedes: []
---

# ADR 0001：以馆藏（Collection）统一产品概念

## 状态

Accepted，2026-07-10。

## 背景

历史文档和实现同时使用了 `Library`、`Collection`、内容库、Collection Page 和 Shelf：

- `Library` 既表示物理目录，又表示权限、浏览和运维对象。
- `Collection` 一度只表示通用页面模板。
- Shelf 又被描述为 curated collection。
- Tag 和 Shelf 缺少稳定的馆藏上下文。

这些重叠使产品对象、页面模板、数据库兼容名和用户组织实体难以区分，也让新接口容易继续继承 Web 或数据库实现。

## 决策

### 1. 正式产品概念使用馆藏（Collection）

Collection 是逻辑内容归属、浏览上下文、权限边界、策略边界和 Sources 聚合目标。每个 CatalogItem 属于且只属于一个 Collection；一个 Collection 可以拥有多个 Sources。

所有新的产品文案、目标领域对象和公共契约使用：

- `Collection`
- `collection_id`
- `CollectionSummary` / `CollectionDetail`
- 目标资源路径 `/collections`

### 2. Library 仅为 legacy 兼容名

现有数据库表、`library_id`、`/libraries`、`Library*` 类型和 `library_sources` 可以在迁移期间继续存在，但它们与 Collection 一一映射，不能继续被当作新的产品概念。

兼容映射由 [Legacy Compatibility](../contracts/legacy-compatibility.md) 集中维护。产品规范不得为方便实现而重新采用 Library。

### 3. Source 从 Collection 中独立

CollectionSource 表示持续存在的物理内容位置。路径、监听、写入与导入策略属于 Source；Collection 身份不由某个绝对路径决定。现有 `Library.path` 只映射为 legacy primary source。`upload` 与 `manual_import` 是一次请求或 Job 的 IntakeChannel，不是持久化 Source 类型。

### 4. Shelf 固定为 user + Collection scope

- Shelf 具有 `owner_user_id` 和 `collection_id`。
- Shelf 只能包含所属 Collection 的 CatalogItem。
- Shelf 不承担来源、权限或跨馆藏聚合职责。

当前无 Collection context 或跨旧 Library 混装内容的 Shelf 被视为迁移债务，不改变目标模型。

### 5. Tag 必须具有 Collection context

Tag 不再是实例级全局实体：

- `personal` Tag 具有 `collection_id + owner_user_id`。
- `collection_shared` Tag 具有 `collection_id`，可见性由 Collection 权限控制。
- Tag 只能应用于所属 Collection 的 CatalogItem。

### 6. 页面模板使用 Browse

旧 `Collection Page` 统一改称 `Browse`。Collection 是领域实体，Browse 是馆藏、搜索、Shelf 和 Tag 结果使用的页面模板。

## 不变量

```text
Collection 1 ── * Source
Collection 1 ── * CatalogItem
User + Collection 1 ── * Shelf
Collection 1 ── * Tag
Shelf / Tag membership -> same Collection CatalogItem only
```

## 兼容策略

1. 文档和用户可见术语立即采用 Collection / 馆藏。
2. 不要求在本决策中一次性重命名全部数据库和代码。
3. 扩展旧接口时必须标记 compatibility；新的目标契约优先使用 Collection。
4. Library 与 Collection 的字段、路由和错误映射只写在兼容文档。
5. Shelf 与 Tag 的 scope 迁移单独进入 checklist 和数据迁移计划。
6. 不允许为了“兼容”产生两个可独立变化的 Library 与 Collection 对象。

## 后果

### 正面

- 用户只需理解“馆藏、来源、书架、标签”四个不同对象。
- 产品、API 和多客户端契约拥有稳定语言。
- 物理路径不再决定内容身份。
- Shelf 和 Tag 权限、查询与组织范围可以明确验证。

### 成本

- 现有字段、路由、代码类型和测试需要长期兼容映射。
- 旧 Shelf / Tag 数据可能需要分配、拆分或显式保留为只读 legacy 数据。
- 文档、UI 文案和未来 API 需要分阶段迁移，不能做未经验证的全局字符串替换。

## 被否决的方案

### 继续使用 Library 作为产品名

否决原因：它已经同时承载路径、来源、权限和浏览等实现历史，无法清楚表达目标模型。

### Collection 只作为页面模板

否决原因：页面模板和领域对象重名，无法建立稳定多客户端契约。

### Shelf 或 Tag 保持实例级、跨馆藏组织

否决原因：会破坏馆藏权限、内容类型和查询边界，并使普通客户端难以判断组织对象可以包含什么。

## 相关规范

- [`../product/terminology.md`](../product/terminology.md)
- [`../product/experience.md`](../product/experience.md)
- [`../product/capabilities.md`](../product/capabilities.md)
- [`../contracts/domain-model.md`](../contracts/domain-model.md)
- [`../contracts/legacy-compatibility.md`](../contracts/legacy-compatibility.md)
