---
status: normative
scope: target
owner: platform
last_verified: "2026-07-10"
supersedes: []
---

# Reading Memory 契约

Reading Memory 是“用户读过什么、读到哪里、保存了什么、标注了什么”的平台能力。它服务于同一用户在 Web、未来移动端和电子阅读器之间的连续阅读，不等同于一个 `reading_progress` 表。

> 实现边界：本文件只定义 **Target** 同步契约。Current v1 事实与迁移只在 [Legacy Compatibility](./legacy-compatibility.md) 维护，功能覆盖只在 [Checklist](../delivery/checklist.md) 维护。

## 1. 目标与边界

Reading Memory 必须解决：

- 不同内容格式使用可验证、可演进的 typed locator；
- 一个用户在多个设备上安全地恢复阅读；
- 书签与标注可独立创建、编辑、删除和同步；
- 离线写入可幂等重试，冲突可检测而不是静默覆盖；
- 删除、内容失效与撤销访问能被增量同步端感知；
- “继续阅读”可以作为服务端 projection，不要求客户端拼接多张表。

Reading Memory 不负责：

- 保存原始书籍、论文或漫画文件；
- 定义 Collection、Shelf 或 Tag 的权限；
- 在不同内容版本之间自动推断完美锚点迁移；
- 将个人标注随公开 Shelf 自动分享；
- 用平台提供的内容替代用户自备内容。

## 2. 聚合根与身份

所有记忆都锚定到 `User × ReadingUnit`。

正式 wire types `ReadingUnitRef`、`ContentRevisionRef`、`Revision` 与 `ChangeCursor` 只在 [API Schema §8](./api-schema.md#8-reading-memory-schema) 定义。

身份规则：

- book 与 paper 的 ReadingUnit ID 等于对应 CatalogItem ID。
- manga 的 ReadingUnit 是 chapter；series ID 只用于 browse/detail，不承载阅读状态。
- `ReadingUnitRef` 必须能反查唯一 CatalogItem 与 Collection。
- 每个 locator 必须指向该 ReadingUnit 的一个明确 ContentRevision；内容文件或稳定分页结构变化时创建新 revision。
- Reading Memory payload 不重复保存 `collection_id`。服务端从 ReadingUnit 推导 Collection 并执行访问校验。
- Bookmark 与 Annotation 使用稳定 UUID。客户端可以预生成 UUID 以支持离线创建，服务端必须校验格式和用户归属。

## 3. Typed Locator

`locator` 是 Target 的正式字段。Legacy transport 中语义不透明的 `position: string` 只能通过兼容层解析，不能继续进入新的公共契约。

正式 union 与字段只在 [API Schema §8.1](./api-schema.md#81-readingunit-与-locator) 定义；本节只拥有格式语义和验证规则。

所有 locator 都必须满足：

1. `schema_version`、`content_revision_id` 与 `kind` 必填；
2. locator 必须与 ReadingUnit 的实际格式和 ContentRevision 兼容；
3. 比例值与坐标使用闭区间 `0..1`；
4. 页码与索引的基准必须固定，不允许由客户端猜测；
5. 未知字段可以忽略，但未知 `schema_version` 或 `kind` 必须返回明确的 unsupported error；
6. 服务端保存原始 typed locator，不将其降级为浮点 progress；
7. locator 迁移到新 ContentRevision 必须产生显式结果：`migrated | unresolved | invalidated`。

### 3.1 EPUB

- `cfi` 是主锚点。
- `href` 和 `location` 用于诊断与降级恢复，不能替代 CFI identity。
- `percentage` 便于列表展示，但不能作为精确恢复位置。

### 3.2 PDF

- `page` 从 1 开始，与普通用户看到的页码一致。
- point、rect 与 quad points 都是页面内归一化坐标；缺省表示页首。
- `quad_points` 按每四个点组成一个 quadrilateral，长度必须是 4 的倍数。
- PDF 文件替换后 page identity 可能失效；内容版本迁移必须显式处理，不能悄悄套用旧 locator。

### 3.3 纯文本

- `char_offset` 是主锚点。
- `scroll_ratio` 只用于旧数据或内容变动后的降级恢复。
- `quote` 可以帮助客户端在换行或轻微清洗后重新定位，但不是全文搜索接口。

### 3.4 漫画章节

- `chapter_id` 必须与 ReadingUnit ID 相同；冗余字段用于 payload 自校验。
- `page_index` 从 0 开始，与 pages 数组索引一致。
- offset 用于长图或放大阅读的恢复位置，缺省表示页面起点。
- 服务端验证 `0 <= page_index < page_count`；未知 page count 时至少拒绝负数。

### 3.5 范围锚点

Bookmark 使用单点 locator；Annotation 可以使用点或范围。

范围的 start/end 必须：

- 属于同一个 ReadingUnit；
- 指向同一个 ContentRevision；
- 使用相同 locator `kind`；
- 按该 kind 的自然顺序满足 `start <= end`；
- 对 EPUB 等复杂格式由对应 reader adapter 验证可比较性。

## 4. ReadingState

每个 `User × ReadingUnit` 最多一个 ReadingState。

正式 `ReadingState` wire shape 见 [API Schema §8.2](./api-schema.md#82-readingstate-与-summary)。

状态规则：

- 新建时 `status` 可以是 `not_started` 或 `in_progress`。
- `progress` 始终为 `0..1`，但服务端不能仅凭 progress 推导 locator。
- `finished` 通常对应 `progress = 1`，用户重新打开或重读时允许回到 `in_progress`。
- `finished_at` 记录最近一次进入 finished 的时间；离开 finished 时清空。
- `last_opened_at` 表达阅读行为，不应由后台 metadata 更新刷新。
- 冲突处理不能简单选取更大的 progress；回退、重读和纠正位置都是合法写入。

## 5. Bookmark

Bookmark 表示用户显式保存的离散位置。

正式 `Bookmark` wire shape 见 [API Schema §8.3](./api-schema.md#83-bookmark-与-annotation)。

- 同一位置允许多个 Bookmark；去重属于客户端体验，不是隐式服务端规则。
- `note` 是书签附言，不等同于 Annotation。
- 删除后保留 tombstone，直到所有活跃同步窗口都能观察到删除。
- 普通列表默认不返回 `deleted_at` 非空的记录；change feed 必须返回删除事件。

## 6. Annotation

Annotation 是可编辑、可同步的 highlight、text note 或 ink。

正式 `Annotation`、anchor 与 ink wire shapes 见 [API Schema §8.3](./api-schema.md#83-bookmark-与-annotation)。

约束：

- `highlight` 必须使用 range anchor；`text_note` 可以是 point 或 range。
- `ink` 必须锚定 PDF ContentRevision 的页面，且 `ink.strokes` 非空；不能只保存设备截图。
- 服务端校验 anchor 后设置 `anchor_status`；内容变更无法重映射时保留对象并标记 `orphaned`，不能错贴到新内容。
- `quote` 是创建时的文本快照，用于展示和锚点修复，不是内容真相。
- `body` 是用户输入；空 body 的 highlight/ink 合法，空 body 的 text_note 应拒绝。
- `color` 是受控 token 或客户端可安全回退的值，不能成为权限或类型判断依据。
- Annotation 与 Bookmark 是两个资源；不能通过 Bookmark.note 模拟 highlight 更新和范围选择。

## 7. ReadingSession

ReadingSession 表示某个 ClientDevice 上一次真实的阅读活动，用于最近活动、恢复解释和冲突诊断，不用于广告分析。

正式 `ReadingSession` wire shape 见 [API Schema §8.4](./api-schema.md#84-mutation-context)。

- session 打开时创建，正常关闭或后台超时后补 `ended_at`。
- start/end locator 必须与 session 的 ContentRevision 一致。
- session 不替代 ReadingState；后者仍表示下一次应该从哪里继续。
- 设备离线时 session mutation 也使用 client mutation id 保证幂等。

## 8. ReadingMemorySummary

列表、搜索和详情页使用轻量 projection，不直接嵌入完整书签/标注集合。

正式 `ReadingMemorySummary` wire shape 见 [API Schema §8.2](./api-schema.md#82-readingstate-与-summary)；它应包含状态、更新时间、来源设备和 bookmark/annotation counts。

该 summary 是当前用户视图；响应不能混入其他用户的私人记忆。

## 9. ClientDevice 与写入上下文

正式 `ClientDevice`、capabilities 与 mutation request shapes 见 [API Schema §8.4–8.6](./api-schema.md#84-mutation-context)。

ClientDevice 规则：

- `device_id` 是同步来源标识，不是认证凭证；每次请求仍使用用户认证。
- Web 浏览器 profile 可以拥有稳定 device ID；清除站点数据后可注册新设备。
- `client_mutation_id` 在 `user_id + device_id` 下唯一，用于安全重试。
- 服务端收到相同 mutation ID 时返回第一次成功的结果，不重复创建资源。
- 更新和删除必须使用 `UpdateMutationContext` 并携带 `base_revision`；创建新资源使用 `CreateMutationContext`。
- ReadingState 是 singleton upsert：每次 PUT 都必须使用 `UpsertMutationContext`；`base_revision = null` 表示“仅当尚不存在时创建”，已有状态则必须传当前 revision。

## 10. Revision 与冲突

`Revision` 是服务端签发的不透明 token。客户端只做相等比较，不解析、不自增，也不比较大小。

正式 `409 revision_conflict` payload 见 [API Schema §8.5](./api-schema.md#85-revision-conflict)。

写入语义：

1. 服务端校验认证用户、device、ReadingUnit access 和 locator。
2. `client_mutation_id` 已处理时，幂等返回已保存结果。
3. `base_revision` 与当前 revision 不一致时返回 `409` 和当前资源。
4. 匹配时执行写入，签发新 revision，并追加 change event。
5. 响应同时保留 current 与 submitted candidate；客户端决定保留当前、覆盖、复制为新对象或提示用户，不由服务端静默 last-write-wins。

资源级合并策略：

- ReadingState：单资源 conditional update；不自动按 progress 取 max。
- Bookmark：每个 Bookmark 独立 revision；不同 ID 可以并行写入。
- Annotation：每个 Annotation 独立 revision；正文与 anchor 同一次原子更新。
- 同一 `text_note` 或 `ink` 冲突不能丢弃 candidate；至少返回可持久化的 conflict copy/record。
- ReadingSession：append-oriented；结束 session 是对同一资源的 conditional update。
- Delete：也是带 `base_revision` 的 mutation，生成 tombstone revision。

## 11. Change Feed 与 Cursor

正式 `ReadingMemoryChange` 与 `ReadingMemoryChangeSet` wire shapes 见 [API Schema §8.7](./api-schema.md#87-change-feed)。

Cursor 规则：

- cursor 是不透明、用户作用域的读取位置，不是时间戳或数据库自增 ID。
- 首次同步不传 cursor，服务端返回可分页的当前快照与 `next_cursor`。
- 后续同步携带 cursor，只返回其后的 change events。
- 即使本页没有 changes，也可以返回更新后的 `next_cursor`。
- cursor 过期时返回明确的 `cursor_expired`，客户端执行完整重同步。
- 服务端在 tombstone 保留期内保证相同 cursor 重放得到稳定顺序。
- 由客户端 mutation 产生的 change 必须回传 `source_device_id + client_mutation_id`，让离线端把提交与回放结果对应起来；系统生成的失效或撤权事件可以省略。

内容被删除或 Collection access 被撤销时，change feed 至少发出 `reading_unit/delete`，让客户端清除本地可读副本和相关 projection。是否保留用户私人原始记录用于恢复属于数据保留策略，不得让已失去访问权的客户端继续获得内容或 quote 正文。

## 12. Transport ownership

Reading Memory 的 request/response wire shapes、error envelope 与 Target endpoint index 只在 [API Schema §8](./api-schema.md#8-reading-memory-schema) 维护。本文件只拥有 locator、同步、冲突、安全与数据保留语义。

## 13. Legacy compatibility 边界

本文件只定义 Reading Memory 的目标语义。Legacy progress、bookmark、opaque position 的字段映射、解析降级与迁移审计统一由 [Legacy Compatibility](./legacy-compatibility.md) 管理，不能在此维护第二份转换表。

## 14. 安全与隐私

- Reading Memory 默认只允许拥有者访问。
- 管理员可以维护账号和存储，但不应默认读取用户 annotation body、quote 或书签 note。
- 日志不得记录完整 locator、quote、annotation body 或用户输入 note。
- 导出与账号删除必须覆盖 ReadingState、Bookmark、Annotation、ReadingSession、ClientDevice 和 change log/tombstone。
- Shelf 的 `collection_members` visibility 不改变 Reading Memory 的私人属性。
- 失去 Collection access 后，不再返回内容相关 quote 或可打开链接。

## 15. 契约一致性场景

以下用于 Reading Memory contract test；端到端用户结果由 [User Stories](../delivery/qa/user-stories.md) 统一验收：

1. Web 写入 EPUB CFI，第二个设备通过 change cursor 恢复同一位置；
2. 两个设备基于同一 revision 修改 ReadingState，后提交者得到 `409 revision_conflict`；
3. 同一离线 Bookmark create mutation 重试两次，只产生一个对象；
4. 删除 Bookmark 后，离线设备恢复同步能收到 tombstone 并删除本地副本；
5. manga chapter 使用 0-based page index，越界写入被拒绝；
6. Annotation range 的 start/end kind 不一致时被拒绝；
7. 用户主动从 80% 回到 20% 时不会被“max progress”规则覆盖；
8. Collection access 被撤销后，客户端收到 unit delete/inaccessible change，且无法再请求二进制内容；
9. 普通 summary 只返回当前用户的 counts 与 state，不泄漏其他用户记忆；
10. PDF ink annotation 在不同屏幕尺寸上用归一化 stroke 重建，而不是同步截图；
11. 文件产生新 ContentRevision 后，旧 locator 被标为 migrated/unresolved/invalidated 之一，不静默套用。
