---
status: normative
scope: target
owner: quality
last_verified: "2026-07-10"
supersedes:
  - docs/user-story-audit.md
---

# 用户故事与验收标准

本文件只定义稳定用户故事和可验证结果，不记录实现状态或某次测试结果。

- 当前覆盖状态见 [Checklist](../checklist.md)。
- 实际测试记录见 [Verification Log](verification-log.md)。
- 正式术语见 [Terminology](../../product/terminology.md)。

Story ID 只标识端到端场景，不替代 Capability ID。每节标题后的“能力范围”指向 [Product Capabilities](../../product/capabilities.md) 中对应前缀。

## 1. 身份与访问

能力范围：`AUTH-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| AUTH-01 | 作为用户，我可以登录自己的实例。 | 正确凭据返回可续期会话；错误凭据不泄露账号信息。 |
| AUTH-02 | 作为用户，我的会话可以安全续期和退出。 | Refresh token 可轮换；退出后受保护资源不可继续访问。 |
| AUTH-03 | 作为普通用户，我只看到被授权的馆藏。 | 列表、详情、封面、文件、搜索和组织结果使用同一 Collection access 规则。 |
| AUTH-04 | 作为管理员，我可以管理实例用户与馆藏授权。 | 用户 CRUD、角色和 Collection membership 均有明确反馈和权限校验。 |

## 2. 馆藏与来源

能力范围：`COLL-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| COL-01 | 作为管理员，我可以创建书籍、漫画或论文馆藏。 | 馆藏具有稳定 ID、类型、访问策略和默认设置。 |
| COL-02 | 作为管理员，我可以为一个馆藏连接多个来源目录。 | 每个 Source 独立显示路径、健康、写入和 watch 状态。 |
| COL-03 | 作为管理员，我不能注册越界或冲突来源。 | 非 media root、重复和父子重叠路径在提交前提示，并由服务端最终拒绝。 |
| COL-04 | 作为管理员，我可以修改馆藏而不改变其身份。 | 名称、来源和策略改变不生成新 Collection ID，既有 Reading Memory 保留。 |
| COL-05 | 作为读者，我从“馆藏”入口看到可访问馆藏，而不是把它误认为书架。 | 导航、标题和空态使用统一术语。 |
| COL-06 | 作为管理员，我删除或迁移馆藏前能知道对内容、书架和阅读记忆的影响。 | 危险操作列出级联、保留和可恢复结果。 |

## 3. 内容接入与处理

能力范围：`INGEST-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| ING-01 | 作为管理员，我可以扫描馆藏来源。 | 返回 Job；新内容经过 identify、processing、index 和 publish 后出现在 Catalog。 |
| ING-02 | 作为管理员，我可以启用自动扫描或 watcher。 | Source 变化进入同一 Job/processing 语义，并能处理新增、移动和删除。 |
| ING-03 | 作为管理员，我可以上传文件。 | 文件先进入 staging；目标、进度、失败和冲突持续可见。 |
| ING-04 | 作为管理员，我可以从服务端目录导入。 | 支持 reference/copy/move/hardlink；reference 只引用已注册 Source，任意路径进入 writable target Source；失败不破坏源文件。 |
| ING-05 | 作为管理员，我可以批量接入内容。 | Batch 具有整体与单项进度，可取消并重试失败项；resumable upload 可恢复未完成传输。 |
| ING-06 | 作为管理员，我可以处理重复和冲突。 | 可选择 replace、keep both、ignore 或 retry as new，不只得到技术错误。 |
| ING-07 | 作为系统，内容重命名或移动不会无故生成重复条目。 | Fingerprint 复用原 Catalog Item，并保留 Reading Memory。 |
| ING-08 | 作为管理员，我可以恢复失败输入。 | Quarantine 显示原因、位置、关联 Job 和可执行恢复动作。 |

## 4. Metadata

能力范围：`META-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| META-01 | 作为管理员，我可以按馆藏配置 metadata 和 image provider 顺序。 | Provider 可启停、排序并保存，失败可诊断。 |
| META-02 | 作为管理员，我可以手动 identify 或 rematch。 | 可搜索候选、预览差异并选择应用字段。 |
| META-03 | 作为用户，我知道 metadata 来自哪里。 | Detail 展示来源、外部标识、更新时间和锁定状态。 |
| META-04 | 作为管理员，我可以编辑和锁定本地字段。 | 自动或手动刷新不会覆盖锁定字段。 |
| META-05 | 作为管理员，我可以查看刷新历史。 | 每次请求关联 Job、provider、结果、错误与实际变更摘要。 |

## 5. 浏览、发现与详情

能力范围：`DISC-*`、`CAT-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| DISC-01 | 作为读者，我可以浏览馆藏中的内容。 | Book 使用封面导向，Manga 使用 Series，Paper 使用高密度列表；均有筛选、分页和状态。 |
| DISC-02 | 作为读者，我可以跨馆藏搜索。 | 结果自带 Summary、Collection context、进度和可用动作，不逐项补 Detail 才能展示。 |
| DISC-03 | 作为读者，我可以按类型、馆藏、格式、作者、标签、书架和阅读状态筛选。 | Facet 由服务端稳定分页并可清除。 |
| DISC-04 | 作为读者，我可以发现全文内容。 | 提取文本进入索引，结果能解释匹配位置和来源。 |
| DETAIL-01 | 作为读者，我可以在阅读前理解内容。 | Detail 回答内容是什么、读到哪里、如何组织、有哪些资源和动作。 |
| DETAIL-02 | 作为读者，我可以从任意入口回到同一详情语义。 | 首页、搜索、馆藏和书架结果都进入统一 Detail。 |

## 6. 阅读

能力范围：`READ-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| READ-01 | 作为读者，我可以阅读 EPUB。 | 分页、目录、CFI 恢复、主题和排版设置不破坏当前位置。 |
| READ-02 | 作为读者，我可以阅读书籍或论文 PDF。 | Page navigation、outline、resume、书签和下载可用。 |
| READ-03 | 作为读者，我可以阅读 TXT。 | 滚动位置、主题、字体、字号、行高和栏宽可用。 |
| READ-04 | 作为读者，我可以按章节阅读漫画。 | Series Detail 进入独立 Chapter Reader，页面失败不导致整个 Reader 崩溃。 |
| READ-05 | 作为读者，我在不同格式中看到同一套 Reader 操作心智。 | 返回、目录、进度、书签、设置和辅助面板位置可预测。 |
| READ-06 | 作为移动端用户，我可以使用适合触摸和窄屏的 Reader。 | 导航为抽屉或紧凑栏，触摸手势不会与滚动冲突。 |

## 7. Reading Memory 与跨设备

能力范围：`MEM-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| MEM-01 | 作为读者，我的进度保存在自己的服务端账号下。 | Reading State 按 User × Reading Unit 隔离并验证访问权限。 |
| MEM-02 | 作为读者，我可以从另一台设备继续阅读。 | 电脑、手机和 iPad 使用同一 typed locator 恢复准确位置。 |
| MEM-03 | 作为漫画读者，我可以继续具体章节和页面。 | 状态附着在 Manga Chapter，不使用 Series 百分比替代。 |
| MEM-04 | 作为读者，我可以创建、查看、跳转和删除书签。 | Bookmark 与该格式 Reading Locator 兼容。 |
| MEM-05 | 作为读者，我不会因为重复提交或网络重试产生错误状态。 | Mutation 幂等并带 revision。 |
| MEM-06 | 作为离线用户，我的修改不会被另一台设备静默覆盖。 | 同步使用 change cursor 和 tombstone；冲突有可恢复历史。 |
| MEM-07 | 作为用户，我可以知道最近在哪台设备阅读。 | Resume 显示 last opened time/device，并允许继续。 |

## 8. PDF 标注

能力范围：`MEM-005` 至 `MEM-011`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| ANN-01 | 作为论文读者，我可以选择文字并高亮。 | PDF 具有 text layer；Annotation 保存 quote、page、normalized geometry、`content_revision_id` 和 entity revision。 |
| ANN-02 | 作为论文读者，我可以为高亮添加和编辑文本笔记。 | TextNote 通过 `Annotation.kind = text_note` 表达，不依赖 `Bookmark.note`。 |
| ANN-03 | 作为读者，我在电脑创建的标注会出现在 iPad。 | 增删改通过 change cursor 同步并定位到相同内容。 |
| ANN-04 | 作为 iPad 用户，我可以用 Pencil 手写。 | Ink 保存归一化矢量 stroke，可在不同 viewport 重放。 |
| ANN-05 | 作为读者，PDF 替换不会让旧标注悄悄错位。 | 系统按 Content Revision 重映射；失败标为 orphaned。 |

## 9. 馆藏内组织

能力范围：`ORG-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| ORG-01 | 作为读者，我可以在一个馆藏内创建书架。 | Shelf 具有 `collection_id + owner_user_id`。 |
| ORG-02 | 作为读者，我可以把内容加入所属馆藏的书架。 | 服务端拒绝跨 Collection item。 |
| ORG-03 | 作为读者，我可以查看“我的书架”。 | 全局入口是按 Collection 聚合的视图，不创建全局 Shelf 实体。 |
| ORG-04 | 作为读者，我可以使用标签重新发现内容。 | Tag scope 和可见性明确，结果遵守 Collection access。 |
| ORG-05 | 作为读者，我可以重命名、排序和删除自己的书架。 | 操作不影响 Catalog Item 或 Reading Memory。 |

## 10. 运维与外部客户端

能力范围：`OPS-*`、`CLIENT-*`

| ID | 用户故事 | 验收标准 |
|---|---|---|
| OPS-01 | 作为管理员，我知道系统正在做什么。 | Workbench 展示 Source、Job、Provider、Storage 和 Index health。 |
| OPS-02 | 作为管理员，我可以重试或取消任务。 | 状态、后果和 lineage 明确，重启后任务可恢复。 |
| OPS-03 | 作为管理员，我可以备份和恢复实例。 | Collection ID、Reading Memory 和 Annotation 不因路径变化丢失。 |
| EXT-01 | 作为外部客户端，我可以依赖稳定 Collection、Content、Reading Memory 契约。 | 新客户端不读取 Web 源码猜字段。 |
| EXT-02 | 作为 OPDS 用户，我可以浏览和获取内容。 | Catalog、分页、搜索、封面和 acquisition 使用兼容鉴权并经真实客户端验证。 |
| EXT-03 | 作为电子阅读器用户，我知道设备支持哪些同步能力。 | Capability matrix 区分仅 acquisition 与支持 Reading Memory 扩展的客户端。 |
