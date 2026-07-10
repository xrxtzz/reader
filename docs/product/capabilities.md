---
status: normative
scope: target
owner: product
last_verified: "2026-07-10"
supersedes:
  - docs/system-feature-breakdown.md
---

# 产品能力地图

## 1. 文档职责

本文档是目标产品需要具备哪些能力的唯一事实源。它不描述当前完成状态、工作量或阶段顺序；这些分别由 [`delivery/checklist.md`](../delivery/checklist.md) 和 [`delivery/roadmap.md`](../delivery/roadmap.md) 管理。

能力 ID 是本目标能力地图内的稳定引用键。Checklist 与 User Story 可以把一个能力拆成多个可验证切片，因此保留自己的条目 ID；它们通过能力前缀或显式引用建立覆盖关系，不反向改写本文件的目标定义。正式术语以 [`terminology.md`](terminology.md) 为准。

## 2. 自托管、身份与权限

| ID | 目标能力 |
|---|---|
| HOST-001 | 用户可以在本机、NAS、家庭服务器或私有主机部署实例。 |
| HOST-002 | runtime data 与用户媒体目录具有稳定、可迁移的边界。 |
| HOST-003 | 系统提供明确的配置、健康检查、备份、恢复和升级约定。 |
| AUTH-001 | 用户可以登录、刷新会话和查看当前身份。 |
| AUTH-002 | 系统区分管理员与普通用户，并在所有资源访问中一致授权。 |
| AUTH-003 | 管理员可以管理用户以及每个 Collection 的可见性和访问成员。 |
| AUTH-004 | 阅读状态、Shelf、personal Tag 和 Annotation 始终归属于具体用户。 |

## 3. 馆藏与来源

| ID | 目标能力 |
|---|---|
| COLL-001 | 管理员可以创建、查看、编辑和删除 Book、Manga、Paper Collection。 |
| COLL-002 | 一个 Collection 可以连接一个或多个 Source。 |
| COLL-003 | Source 路径必须位于允许的 server/container-visible media root 内。 |
| COLL-004 | 系统拒绝冲突、重复或危险重叠的 Source，并在提交前提供可理解反馈。 |
| COLL-005 | Collection 可以配置 scan mode、默认 writable/import policy、可见性和元数据策略；Source 可显式覆盖接入默认值。 |
| COLL-006 | 普通用户只获得可访问的 CollectionSummary，不获得物理路径或 admin-only 配置。 |
| COLL-007 | 旧 Library 对象、字段和接口只作为 Collection 的兼容映射存在。 |

## 4. 内容接入与处理

| ID | 目标能力 |
|---|---|
| INGEST-001 | 系统可以从 watch folder、upload 和 manual import 接收内容。 |
| INGEST-002 | Scan、Upload、Import 共享一套 intake 状态和 Job 语义。 |
| INGEST-003 | 上传支持可靠的 staging、校验、断点恢复与批量文件。 |
| INGEST-004 | 导入支持 reference、copy、move 和 hardlink，并预先说明后果。 |
| INGEST-005 | 系统可以识别格式、清洗命名、归类类型并决定目标位置。 |
| INGEST-006 | 系统用 Collection、relative path、fingerprint 和 ContentRevision 识别内容，不把绝对路径当身份。 |
| INGEST-007 | 重复、重命名、移动和内容冲突产生可操作决策，而不是只返回失败。 |
| INGEST-008 | 系统生成封面、缩略图、页图、全文等派生资源，并可重跑与清理。 |
| INGEST-009 | 处理完成后统一发布 CatalogItem、ContentAsset 和搜索索引。 |
| INGEST-010 | 失败内容具有错误原因、隔离状态、retry/cancel 和恢复结果。 |

## 5. 编目、详情与内容访问

| ID | 目标能力 |
|---|---|
| CAT-001 | 用户可以按 Collection 浏览书籍、漫画系列和论文。 |
| CAT-002 | 所有列表、Search、Shelf、Tag 和 Continue Reading 使用稳定 ContentSummary。 |
| CAT-003 | 所有内容类型具有稳定 ContentDetail，包含 resume、metadata、organization 和 access。 |
| CAT-004 | Manga CatalogItem 表示系列，章节作为 ReadingUnit 和阅读入口。 |
| CAT-005 | 普通客户端通过 logical links 访问 cover、stream、download、pages 和 acquisition。 |
| CAT-006 | 列表分页、错误 envelope 和访问能力在不同内容类型间一致。 |

### 5.1 格式能力边界

| 内容 | 接入与编目 | Web 阅读 | 阅读记忆 | 批注目标 |
|---|---|---|---|---|
| Book EPUB | 是 | 是 | CFI / CFI range | 高亮、文本笔记 |
| Book PDF | 是 | 是 | page + normalized locator | 高亮、文本笔记、手写 |
| Book TXT | 是 | 是 | text context + scroll ratio | 文本笔记；高亮视稳定锚点能力推进 |
| Book MOBI | 是 | 否；通过下载 / acquisition 交给外部 Reader | 不提供平台内 resume | 不提供平台内批注 |
| Manga directory / ZIP / CBZ | 是 | 是 | chapter + page | 页级书签；区域批注为后续能力 |
| Paper PDF | 是 | 是 | page + normalized locator | 高亮、文本笔记、手写 |

## 6. 元数据

| ID | 目标能力 |
|---|---|
| META-001 | 系统可以从文件提取基础元数据，并从外部 provider 增强。 |
| META-002 | Collection 可以配置 metadata provider、image provider 顺序和启停。 |
| META-003 | 用户可以查看来源、外部 ID、评分、锁定、刷新时间和最近结果。 |
| META-004 | 管理员可以搜索候选、预览差异、identify/rematch 并选择应用字段。 |
| META-005 | 本地修正和锁定字段优先于自动刷新。 |
| META-006 | 系统支持 fill missing、覆盖未锁定字段和字段级应用策略。 |
| META-007 | 刷新具有完整 Job/history，并表达 provider 失败、限流和降级建议。 |
| META-008 | 管理员可以观察 provider health，并执行批量识别或刷新。 |

## 7. 搜索、发现与组织

| ID | 目标能力 |
|---|---|
| DISC-001 | 用户可以跨有权访问的 Collections 搜索 Book、Manga 和 Paper。 |
| DISC-002 | SearchResult 自带可展示 Summary，不依赖逐条详情补请求。 |
| DISC-003 | 搜索支持 type、Collection、format、author、Tag、Shelf 和 reading status facets。 |
| DISC-004 | 搜索可以覆盖标题、作者、描述/摘要、标签和提取全文。 |
| DISC-005 | Home 提供跨类型 Continue Reading、Recent Additions 和 Recent Activity。 |
| ORG-001 | Shelf 必须由 owner_user_id + collection_id 定义作用域。 |
| ORG-002 | Shelf 只能包含所属 Collection 的 CatalogItem。 |
| ORG-003 | Tag 必须具有 Collection context，并区分 personal 与 collection_shared。 |
| ORG-004 | personal Tag 具有 owner_user_id；collection_shared Tag 受 Collection 权限约束。 |
| ORG-005 | Tag 只能应用于所属 Collection 中的 CatalogItem。 |
| ORG-006 | Browse、Search、Detail 和 Home 可以显示当前用户相关 OrganizationSummary。 |
| ORG-007 | 用户可以从 Shelf 或 Tag 继续浏览，而不需要逐条 hydrate Detail。 |
| ORG-008 | 跨馆藏“我的书架 / 标签”只作为保留 `collection_id` 的只读聚合；所有写操作回到单一 Collection。 |

## 8. Reader 与阅读访问

| ID | 目标能力 |
|---|---|
| READ-001 | EPUB、PDF、TXT 和 Manga 使用适合格式的渲染内核。 |
| READ-002 | 支持格式共享可识别的 Reader Shell、返回路径、进度和面板行为。 |
| READ-003 | Reader 稳定提供目录、Bookmark、Annotation 和设置入口。 |
| READ-004 | Reader 支持 paper、sepia、night 主题及格式适用的字体和布局设置。 |
| READ-005 | Reader 在桌面、平板、手机、键盘和触摸场景可用。 |
| READ-006 | 用户可以下载允许访问的原始文件，并由服务端统一鉴权。 |
| READ-007 | 客户端通过 capability contract 判断 read、download、annotation 和 sync 支持，不自行猜测。 |

## 9. 跨设备阅读记忆

| ID | 目标能力 |
|---|---|
| MEM-001 | 每个用户与 ReadingUnit 拥有服务器端 canonical ReadingState。 |
| MEM-002 | ReadingLocator 使用类型化、可版本化 schema，覆盖 EPUB、PDF、TXT 和 Manga。 |
| MEM-003 | 所有内容类型可以从 Home、Detail 和 Reader 正确恢复阅读。 |
| MEM-004 | 用户可以创建、查看、跳转和删除 Bookmark。 |
| MEM-005 | 用户可以创建和同步 highlight 与 text note Annotation。 |
| MEM-006 | PDF 文本高亮使用 quote、page 与归一化 geometry，在不同 viewport 上稳定重建。 |
| MEM-007 | 用户可以创建和同步 PDF ink Annotation；笔迹使用归一化矢量 stroke。 |
| MEM-008 | Annotation 关联 ContentRevision；文件变化后支持重映射或 orphaned 状态。 |
| MEM-009 | 状态和批注写入支持 revision、mutation id、幂等重试和删除 tombstone。 |
| MEM-010 | 客户端可以通过 SyncCursor 增量拉取阅读记忆变化。 |
| MEM-011 | 系统记录来源设备和更新时间，并对位置或文本冲突提供可恢复处理。 |
| MEM-012 | Resume 选择最新有效阅读活动，而不是简单取最大 progress。 |
| MEM-013 | 阅读记忆可以备份、恢复和迁移，不依赖单个浏览器本地存储。 |

## 10. 后台工作与运维

| ID | 目标能力 |
|---|---|
| OPS-001 | 所有后台工作提供 type、status、stage、progress 和资源关系。 |
| OPS-002 | 管理员可以按状态、类型、Collection、资源和批次筛选 Jobs。 |
| OPS-003 | 可取消或重试的 Job 明确表达能力和后果。 |
| OPS-004 | Workbench 展示 Source、Provider、Index、Staging 和 Processing health。 |
| OPS-005 | Quarantine 展示文件状态、原因、影响范围和 resolve/retry 入口。 |
| OPS-006 | 系统具有 staging 过期回收、orphaned derived asset 和历史清理策略。 |
| OPS-007 | 管理员可以查看关键操作和失败历史，而普通用户看不到敏感路径。 |

## 11. 多客户端与外部访问

| ID | 目标能力 |
|---|---|
| CLIENT-001 | Web reference client 消费正式平台契约，而不是私有数据库投影。 |
| CLIENT-002 | iOS / Android 客户端可依据文档实现 browse、detail、read 和 ReadingMemory。 |
| CLIENT-003 | OPDS 客户端可以认证、浏览、搜索、分类和获取内容。 |
| CLIENT-004 | OPDS 与自定义 REST 的能力边界明确；OPDS 不被误认为天然支持完整批注同步。 |
| CLIENT-005 | 平台提供客户端 capability matrix 和兼容性测试。 |
| CLIENT-006 | 新客户端不需要读取 Web 代码来理解 auth、identity、locator 或 sync。 |

## 12. Web 参考客户端

| ID | 目标能力 |
|---|---|
| WEB-001 | 非 Reader 页面共享一致 app shell、全局搜索和角色导航。 |
| WEB-002 | Dashboard（Home）、Browse、Detail、Reader 和 Workbench 使用稳定页面模板；Auth 使用独立工具性 shell。 |
| WEB-003 | 所有主要流程一致表达 loading、empty、error、processing、partial 和 sync 状态。 |
| WEB-004 | 重要动作靠近内容对象，长流程不依赖弹窗堆叠。 |
| WEB-005 | Web 视觉保持 Quiet、Structured、Operable，并满足长时间阅读与可访问性要求。 |
| WEB-006 | Web 作为第一批正式契约消费者和跨设备 ReadingMemory 参考实现。 |

## 13. 全局不变量

- 平台只处理用户提供的内容。
- Collection 是正式产品概念，Library 只作为 legacy 实现名。
- 每个 CatalogItem 属于且只属于一个 Collection。
- Shelf 固定在 user + Collection scope。
- Tag 必须具有 Collection context；personal Tag 还必须具有 owner_user_id。
- ReadingState 与 Annotation 属于用户和 ReadingUnit。
- 普通客户端不依赖磁盘路径。
- 用户数据、阅读记忆和本地元数据修正不得被后台刷新静默覆盖。
- 任何客户端能力差异都应显式表达，而不是由客户端猜测。
