---
status: tracker
scope: implementation
owner: delivery
last_verified: "2026-07-10"
supersedes:
  - docs/roadmap.md
  - docs/system-feature-breakdown.md
---

# Roadmap

## 1. 路线原则

项目已经拥有大量可运行基线，接下来的重点不是继续横向堆接口，而是让能力围绕统一产品模型闭环。

排序遵循：

1. 先稳定术语、领域身份和兼容边界。
2. 再闭合馆藏内的 Browse → Detail → Reader。
3. 把 Reading Memory 做成真正跨设备的核心服务。
4. 同步提升内容接入、后台任务和元数据的可靠性。
5. 最后扩展离线、手写和客户端生态。

Roadmap 只定义顺序和退出条件；当前完成度以 [Checklist](checklist.md) 为准，目标能力以 [Product Capabilities](../product/capabilities.md) 为准。

## 2. 当前阶段：产品与契约收敛

### 目标

让 Collection、Shelf、Catalog Item、Reading Unit 和 Reading Memory 成为后续实现共同依赖的稳定语言。

能力范围：`COLL-*`、`CAT-*`、`ORG-*`、`MEM-*`、`WEB-*`

### 范围

- `Collection / 馆藏` 成为正式产品与领域名称。
- 记录 `Library` v1 API/数据库兼容映射，不做危险的大爆炸重命名。
- Shelf 固定为 `user + collection` 范围内的有序子集。
- 落实 Tag 的 Collection context、`personal | collection_shared` schema 与迁移。
- Content Summary、Detail、Access、Resume 和 Organization 拼装块稳定。
- Reading Locator、Content Revision 和 Reading Memory 基础契约稳定。
- Web 用户文案与导航停止混用“馆藏”“书架”“整理”“发现”。

### 退出条件

- 新产品文档和新公共契约不再创建 `Library*` 名称。
- Collection 与 legacy Library 明确共享同一实体 ID。
- Shelf schema 具有 Collection scope，迁移方案可执行。
- 三类内容的 Catalog Item 与 Reading Unit 映射无歧义。
- Reading Memory 契约包含 typed locator、revision 和同步基础。
- Checklist 能分别表达产品能力和 legacy 迁移债务。

## 3. 下一阶段 A：馆藏主路径闭环

### 目标

让每个馆藏成为完整的内容空间，而不是“来源配置 + 若干独立页面”。

能力范围：`CAT-*`、`DISC-*`、`ORG-*`、`READ-*`、`WEB-*`

### 范围

- 馆藏首页与 Browse 模板
- 馆藏内 Shelf 和 Tag 入口
- 统一 Summary / Detail
- Book、Paper、Manga 的 Resume
- Manga Series → Chapter Reader
- 服务端 continue-reading feed
- 错误、空态和 processing 状态统一

### 退出条件

- 用户从首页、搜索、馆藏或书架进入同一 Detail 语义。
- Book、Paper、Manga 都遵循 Browse → Detail → Reader。
- Shelf 只能组织所属馆藏内容。
- Search、Shelf 和 Dashboard 不再逐项 hydrate detail 才能展示基础信息。
- Manga 进度附着在 Chapter，而不是 Series。

## 4. 下一阶段 B：跨设备 Reading Memory v1

### 目标

证明“换一台设备，阅读上下文仍完整”这一核心产品承诺。

能力范围：`MEM-001` 至 `MEM-004`、`MEM-009` 至 `MEM-012`

### 范围

- Book、Paper、Manga Chapter 的统一 Reading State
- 带 schema version 的 Reading Locator
- Bookmark 列表、创建、跳转和删除闭环
- revision、client mutation ID 和幂等写入
- Client Device 与最近阅读设备
- 增量 change cursor
- 基础冲突原则和历史保留
- Dashboard、Detail、Reader 统一 Resume

### 退出条件

- 同一账号能在电脑、手机和 iPad 间恢复准确位置。
- 用户主动回读不会被“取最大进度”错误覆盖。
- 离线或重复提交不会创建重复状态。
- 冲突不会静默销毁书签或用户文本。
- 位置写入验证内容存在、访问权限和位置 schema。

## 5. 随后阶段：论文 PDF Annotation v1

### 目标

让论文从“可翻页 PDF”升级为可跨设备延续的阅读工作空间。

能力范围：`MEM-005`、`MEM-006`、`MEM-008` 至 `MEM-011`、`READ-003`、`READ-007`

### 范围

- PDF text layer
- 文本选择与高亮
- 文本笔记
- page + text quote + normalized geometry anchor
- Annotation CRUD
- revision、tombstone 和 change cursor
- Web/iPad/桌面跨设备显示与编辑
- 文件 revision 改变后的 orphaned 状态

### 退出条件

- 电脑创建的高亮和笔记能在 iPad 正确定位。
- Annotation 的删除和修改可增量同步。
- 同一文本笔记的并发修改不静默覆盖。
- PDF 替换后无法重映射的标注被明确标记，而不是错位展示。

## 6. 并行基础设施：可靠内容管线与运维

这条轨道与馆藏/Reading Memory 并行推进，但不得改变其产品语义。

能力范围：`HOST-*`、`COLL-*`、`INGEST-*`、`OPS-*`

### 范围

- Scan、Upload、Import 收敛成统一 intake state machine
- resumable 和 batch upload/import
- 动态 watcher source 管理
- 可靠 Job queue、重启恢复、cancel、batch progress
- 冲突决策流
- staging/quarantine/derived cleanup
- 自动与手动扫描共享 processing/publish 语义
- backup/restore、health/readiness、graceful shutdown

### 退出条件

- 所有入口使用同一 Job 生命周期。
- 重启不会遗留永久 running 任务。
- 自动扫描与手动扫描产生相同的派生和索引结果。
- 管理员能够理解并恢复失败输入。
- Collection 删除和内容迁移不会留下不可解释的 orphan 数据。

## 7. 后续阶段：Metadata 与 Discovery 深化

能力范围：`META-*`、`DISC-*`

### 范围

- identify/rematch
- provider candidates 和差异预览
- metadata edit、provenance、lock 和 history
- richer search summary
- server-side facets、pagination 和排序
- extracted full-text indexing
- activity history
- provider/source/index health

### 退出条件

- 用户能判断 metadata 来自哪里、刷新会改变什么。
- 搜索结果在打开前足够判断相关性。
- 筛选和分页由服务端稳定支持。
- 派生全文真正进入可解释搜索，而不是只生成无人消费的文件。

## 8. 远期：Ink、离线与客户端生态

能力范围：`MEM-007`、`MEM-009` 至 `MEM-011`、`CLIENT-*`

### 范围

- PDF 矢量 Ink/Pencil stroke
- 可靠 offline mutation queue
- 更完整冲突恢复和 Annotation history
- EPUB range highlight
- Content Revision anchor migration
- OPDS search、category、pagination 和真实客户端兼容
- iOS / Android 独立仓库客户端
- 支持扩展 API 的电子阅读器 Reading Memory bridge
- SDK / OpenAPI / compatibility suite

### 退出条件

- 手写数据不是截图，能在不同 viewport 重放。
- 完整离线不会破坏 Reading Memory 一致性。
- OPDS catalog、acquisition 和鉴权链路经过真实设备验证。
- 新客户端不需要读取 Web 源码猜平台语义。

## 9. 明确不采用的路线

- 不在当前仓库内直接编写原生 iOS 或 Android 客户端。
- 不一次性物理重命名所有 `libraries` 表、字段和 v1 endpoint。
- 不把 Shelf 继续做成跨馆藏的全局容器；全局“我的书架”只是聚合视图。
- 不把 `Bookmark.note` 冒充完整 Annotation。
- 不在 revision、幂等和 change cursor 缺失时宣称已支持可靠跨设备同步。
- 不在主路径和契约稳定前继续增加 one-off 页面。

## 10. 排序变更规则

只有满足以下任一条件时才修改本 Roadmap：

- 产品承诺或核心旅程改变。
- 已验证的依赖关系改变。
- 风险使当前阶段无法安全交付。

普通实现进度只更新 [Checklist](checklist.md)，不在这里追加“当前进度”段落。
