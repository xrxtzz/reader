---
status: normative
scope: target
owner: product
last_verified: "2026-07-10"
supersedes:
  - docs/core-design.md
  - docs/web-design.md
---

# 产品体验模型

## 1. 文档职责

本文档是目标信息架构、角色导航、页面家族和端到端用户旅程的唯一事实源。视觉语言由 `design/` 定义，当前完成状态由 [`delivery/checklist.md`](../delivery/checklist.md) 定义。

正式对象名称以 [`terminology.md`](terminology.md) 为准。本文统一使用馆藏（Collection）；`Library` 只在兼容实现中存在。

## 2. 体验主张

产品需要同时成为：

- 面向读者的安静阅读工作区
- 面向管理员的透明内容与系统工作台

两者共享身份、馆藏、内容和状态语义，但不应把后台噪音带进日常阅读。默认体验应让用户感到内容受自己控制、系统状态可理解、阅读上下文不会因设备切换而丢失。

## 3. 角色与可见范围

### 普通用户

可以访问被授权的馆藏，并使用自己的：

- Home 与 continue reading
- 馆藏浏览、搜索和内容详情
- Reader
- ReadingState、Bookmark 和 Annotation
- 馆藏内个人 Shelf 与 personal Tag
- 有权查看的 collection_shared Tag

普通用户不应看到物理来源路径、其他用户的私人阅读记忆或管理任务详情。

### 管理员

在普通用户能力之外，可以进入 Workbench，管理：

- 馆藏、来源和权限
- 扫描、上传、导入和处理
- 元数据策略与刷新
- Jobs、失败与隔离区
- 用户、运行时和系统健康

## 4. 主信息架构

内容主路径不是单一线性菜单，而是多个入口汇入同一套内容模型：

```text
Home / Collection Browse / Search / Shelf / Tag
                         ↓
                  ContentSummary
                         ↓
                   ContentDetail
                         ↓
                       Reader
```

Search、Shelf 和 Tag 结果可以直接进入 Detail，不要求先绕回馆藏列表。Reader 是主路径最后一层，不替代 Detail。

## 5. 导航模型

### 普通用户导航

```text
Home
Collections
Search
Organization
  ├─ Shelves
  └─ Tags
```

- Collections 展示用户有权访问的馆藏。
- Shelf / Tag 实体以及所有写操作始终处于单一 Collection context。
- Organization 可以提供跨馆藏的“我的书架 / 标签”只读聚合入口，但每项必须显示所属 Collection；创建、编辑、排序或加入内容前必须进入或明确选择该 Collection。
- 全局搜索可以跨用户有权访问的馆藏工作，结果必须标明所属馆藏。

### 管理员附加导航

```text
Workbench
  ├─ Overview
  ├─ Collections & Sources
  ├─ Intake
  ├─ Processing
  ├─ Metadata
  ├─ Quarantine
  ├─ Users
  └─ System
```

### Reader 导航

Reader 使用独立沉浸式 shell。它必须保留清楚的返回 Detail 路径，并稳定提供目录、进度、书签、批注和设置入口；管理型动作留在 Detail 或 Workbench。

## 6. 页面家族

正式页面模板仍是 `Dashboard / Browse / Detail / Reader / Workbench`。Home 使用 Dashboard 模板；Auth 是独立工具入口和 auth shell，不增加第六种产品页面模板。

### Auth

完成登录、会话恢复和必要的首次管理员初始化。它是工具性入口，不属于内容导航。

### Home（Dashboard 模板）

回答：

- 我现在最值得继续什么？
- 最近加入或打开了什么？
- 是否存在需要我处理的重要异常？

Continue Reading 是首要内容模块。系统状态只以低优先级摘要出现，详细问题进入 Workbench。

### Browse

统一承载馆藏、搜索、Shelf 和 Tag 的结果集合。稳定结构包括：

- 上下文与结果摘要
- 筛选、排序和可清除条件
- 内容列表、网格或表格
- 分页或连续加载
- loading / empty / error / partial 状态

内容表现按类型特化：书籍使用封面网格，漫画使用系列网格，论文使用高密度列表或表格。

### Detail

所有内容在进入 Reader 前都有 Detail。固定槽位为：

- hero / identity
- resume
- metadata
- organization
- access
- type-specific structures
- relevant activity

类型特化：Book 展示作者、格式和出版信息；Manga 展示系列和章节；Paper 展示摘要、作者、venue、标识和引用。

### Reader

Reader 让内容成为视觉中心，同时保存 ReadingMemory。不同格式可以使用不同渲染引擎，但共享：

- 标题与返回路径
- 目录或结构导航
- 阅读位置和进度
- Bookmark / Annotation 入口
- 主题与版式设置
- 键盘、触摸和面板行为

### Workbench

Workbench 回答：系统正在做什么、是否健康、哪里失败、如何恢复。它使用更高信息密度，但不能退化成无层级的表格墙。

## 7. 核心用户旅程

### 7.1 从部署到第一次阅读

1. 部署实例并创建管理员。
2. 配置 runtime 与允许的媒体根目录。
3. 创建 Collection 并选择类型、权限和策略。
4. 连接一个或多个 Source。
5. 触发或等待扫描，观察 Job。
6. 内容发布后进入 Browse 和 Detail。
7. 打开 Reader，并成功保存第一条 ReadingState。

任何失败都必须指出发生阶段、影响范围和下一步动作。

### 7.2 添加内容

1. 用户选择 watch、upload 或 manual import。
2. 系统创建 Job，展示 source、target Collection 和阶段。
3. 文件完成识别、元数据、派生和发布。
4. 重复或失败时，用户可以查看冲突依据并选择 retry、ignore、replace 或保留隔离项。
5. 发布后内容出现在对应馆藏，而不是停留在管理结果页。

### 7.3 找到并决定阅读

1. 用户从 Home、Collection、Search、Shelf 或 Tag 看到 ContentSummary。
2. Summary 提供足以判断相关性的标题、类型、关键元信息、进度和所属馆藏。
3. 用户进入 Detail 理解内容和状态。
4. 主动作根据状态显示 Start、Continue 或 Re-read。

### 7.4 跨设备继续阅读

1. 电脑或手机持续保存带 revision 和设备信息的 ReadingState。
2. 用户在另一台设备打开同一 ReadingUnit。
3. 客户端读取服务器上的最新有效位置，并显示更新时间和来源设备。
4. 如果本地存在更新或冲突位置，用户可以选择恢复哪一个，而不是被静默覆盖。
5. 继续阅读后，新状态成为服务器上的有效 resume target。

“最新有效位置”不等于最大 progress；回读、重看和主动跳转都是合法行为。

### 7.5 漫画跨设备延续

Manga CatalogItem 表示系列，ReadingState 必须附着在 Manga Chapter。Home 和 Detail 应直接恢复到上次章节与页位置，而不是只展示系列百分比。

### 7.6 论文标注与思考延续

1. 用户在电脑选中文字并高亮或写文本笔记。
2. iPad 打开同一 PDF 时加载相同 Annotation，并可以添加手写批注。
3. 手机可以查看高亮、笔记和手写结果，并添加轻量文本笔记。
4. 所有变更增量同步；删除使用 tombstone，文本冲突保留历史或冲突副本。
5. PDF 文件变化时，Annotation 依据 ContentRevision 判断是否可重映射；无法恢复的标注显示为 orphaned，不得错贴到新页面。

### 7.7 馆藏内组织

- 用户在当前 Collection 创建 Shelf，并只能加入该馆藏内容。
- personal Tag 只属于创建用户和当前 Collection。
- collection_shared Tag 由当前 Collection 权限控制。
- Detail、Browse 和 Search 应提供自然的组织入口，但批量或管理型操作可以进入 Organization surface。

### 7.8 元数据纠正

管理员从 Detail 查看来源和锁定状态，搜索 provider 候选，预览差异，选择应用字段并决定是否锁定本地修正。刷新不得静默覆盖已锁定结果。

### 7.9 失败恢复

用户从 Home 的异常摘要或 Workbench 进入具体 Source、Job 或 QuarantineEntry，看到原因、影响内容和可执行的 retry/cancel/resolve 动作。修复后结果回到同一上下文并可验证是否发布。

## 8. 阅读记忆体验规则

- ReadingState 自动保存，Bookmark 与 Annotation 由用户主动创建。
- 所有客户端显示的是同一用户、同一 ReadingUnit 的服务器状态。
- 同步写入必须幂等；客户端重试不得创建重复批注。
- 删除必须可同步，不能依靠“列表里暂时不显示”。
- Annotation 必须依附 typed ReadingLocator 和 ContentRevision。
- 设备能力必须明确：不支持批注同步的 OPDS 客户端不得被暗示为完整兼容。
- 冲突时优先保护用户数据；不得静默丢弃文本笔记或手写结果。
- 阅读活动用于恢复与个人历史，不应用于广告画像或无关监控。

## 9. 状态与反馈

所有主要页面必须一致表达：

- loading
- empty
- error
- success / completed
- processing
- partial failure
- offline / sync pending
- sync conflict

空态要说明为何为空、下一步是什么，以及这是首次使用、筛选结果还是异常。后台工作必须持续可见，不能在点击后消失。

## 10. 响应式与无障碍

- 信息架构在桌面、平板和手机保持一致，呈现方式自适应。
- 桌面使用 sidebar / pane；小屏使用抽屉和单列，不做两套产品。
- Reader 控件支持键盘、触摸和足够命中区域。
- 长文本控制行长、行高和对比度。
- 阅读主题与系统主题分离，至少允许 paper、sepia、night。
- 颜色不能成为状态的唯一表达方式。

## 11. 体验边界

- 不在 Home 堆放完整运维控制台。
- 不从内容列表直接绕过 Detail 进入 Reader，除非是明确的 Continue 动作。
- 不用大段说明文替代结构。
- 不用弹窗堆叠承载主要长流程。
- 不把物理路径、provider 细节或数据库字段暴露给普通读者。
- 不因为当前 Web 实现而限制未来客户端的导航和阅读方式。
