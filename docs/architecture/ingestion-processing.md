---
status: normative
scope: target
owner: server
last_verified: "2026-07-10"
supersedes:
  - docs/server-architecture.md
  - docs/system-feature-breakdown.md
---

# 内容接入与处理架构

## 1. 目标

Scan、Upload 和 Manual Import 只是不同入口，最终都应进入同一条可观察、可恢复的内容管线：

```text
discover/receive
→ stage
→ identify
→ normalize
→ extract
→ enrich
→ derive
→ index
→ publish
```

失败进入 retry、conflict decision 或 quarantine，而不是从用户视角消失。

## 2. 接入渠道与持久化来源

CollectionSource 是持续存在的目录配置；IntakeChannel 是一次请求或 Job 的触发来源。正式 IntakeChannel 为 `scan | watcher | upload | manual_import`，不能把 upload/manual import 持久化成 SourceMode。

### Watch folder

- 适合 NAS 或长期挂载目录。
- 支持周期扫描和文件事件。
- 文件变更必须收敛到同一 reconcile 语义。
- Source 运行时的新增、修改和删除需要动态更新 watcher。

### Upload

- 文件先进入 app-managed staging。
- 目标 CollectionSource 必须声明 writable，且运行时文件系统能力校验通过；Collection 只提供默认值。
- 大文件目标上支持 resumable/multipart upload。
- 多文件和目录上传应形成 batch，而不是大量无关联任务。

### Manual import

- 来源必须位于允许的 media/import root。
- 管理员在提交前看到格式、大小、目标和冲突预检。
- 使用目标 Source 的显式 import policy；未显式配置时继承 Collection 默认值。

每个接入 Job 记录 `intake_channel`，并在适用时记录 `source_id`。上传 staging path 和手动导入 source path 只进入 admin/ops 投影，不成为 CatalogItem identity。

## 3. Import policy

- `reference`：不移动源文件，Catalog Item 引用已注册 CollectionSource 内文件；任意 manual import path 不能直接使用该策略。
- `copy`：复制到可写 CollectionSource。
- `move`：移动到目标，成功前保留恢复能力。
- `hardlink`：仅在文件系统支持且边界安全时使用。

策略必须同时验证声明和实际文件系统能力。失败不得破坏源文件。

Upload 必须选择 writable target Source；manual import 若从任意允许路径进入，只能使用 `copy | move | hardlink` 并指定 writable target Source。SourceMode 描述目录归属与生命周期，不替代实际 writable 与文件系统能力校验；Source 级显式策略优先于 Collection 默认策略。

## 4. 统一 Job 模型

所有后台工作使用稳定 Job：

- scan
- upload
- manual_import
- identify
- metadata_refresh
- thumbnail
- text_extract
- index
- cleanup
- annotation_migration

Job 至少包含：

- ID、type、status、stage
- Collection 和目标资源
- source/target 描述
- progress
- retryable/cancelable
- attempt 和 retry lineage
- structured error
- created/started/finished timestamps
- optional `batch_id`

稳定状态：

```text
queued → running → succeeded
                 ↘ failed
                 ↘ canceled
                 ↘ partial
```

任务队列必须支持：

- 进程重启恢复
- 幂等领取
- 并发上限
- lease/heartbeat
- cancel
- retention 和分页
- 同一资源的重复任务合并或串行化

## 5. Identify 与 Normalize

Identify 负责判断：

- 内容类型和格式
- 目标 Collection 是否接受该内容
- 是否与既有内容相同、替换或冲突
- Catalog Item 与 Reading Unit 的对应关系

Normalize 负责：

- 文件名和相对路径规范化
- 漫画系列、章节、卷次识别
- 书籍版本和格式识别
- 论文 DOI/arXiv 等标识提取

自动判断不确定时，应创建可操作候选，不得静默采用低置信度结果。

## 6. Fingerprint、重复与变更

最低 fingerprint 组合：

- checksum/hash
- size
- relative path
- content-type-specific structure fingerprint

目标决策：

- identical：复用或跳过
- moved/renamed：更新定位，保留 ID
- revision：创建新的 Content Revision
- conflict：让用户选择 replace、keep both、ignore 或 retry as new

漫画目录、压缩包和章节结构需要各自稳定的 fingerprint；不能假设目录和 CBZ 天然等价。

## 7. Metadata 与派生资源

处理阶段可以生成：

- local metadata extraction
- provider enrichment
- cover/thumbnail
- text extraction
- page count/outline
- manga page inventory
- search document

派生资源必须记录：

- source revision
- generation version
- location
- created/updated time
- rebuildability

Cleanup 只删除可安全重建或明确失效的资产。Annotation 和用户笔记不属于可随意清理的缓存。

## 8. Publish

Publish 是用户可见 Catalog Item 出现的原子边界。只有当最低可消费条件满足时，内容才进入 Browse、Detail、Search 和 Reader。

原则：

- Catalog 与 Search 不应长期漂移。
- Metadata 后续失败不应撤销已可阅读内容，但必须可见。
- 自动扫描和手动扫描使用相同的派生与发布语义。
- Publish 后触发的异步任务必须进入 Job，而不是未跟踪 goroutine。

## 9. Quarantine 与恢复

Quarantine entry 至少表达：

- 原始来源
- 暂存或隔离位置
- 目标 Collection
- 错误代码和可读说明
- 是否可重试
- 推荐操作
- 关联 Job 和 attempt

用户操作：

- retry
- retry as new
- choose target
- replace existing
- ignore
- restore source
- delete permanently

危险操作必须明确后果。

## 10. Collection 与 Shelf 的边界

- Intake 的目标是 Collection，不是 Shelf。
- 新内容发布到 Collection 的 Catalog。
- Shelf 是用户在馆藏内的组织层，不决定文件落盘、扫描或访问权限。
- 内容迁移到另一个 Collection 时，相关 Shelf membership 和 Reading Memory 必须按明确策略迁移或提示。

## 11. 架构一致性检查

- 任意入口都能追踪到同一 Job 语义。
- 自动与手动路径不会产生不同的发布结果。
- 重试不会重复发布相同内容。
- 重命名和移动尽量保留内容身份。
- 文件替换不会让旧 PDF 标注静默错位。
- 失败对管理员可见且有恢复动作。

端到端验收见 [User Stories](../delivery/qa/user-stories.md)，实现覆盖状态见 [Checklist](../delivery/checklist.md)。
